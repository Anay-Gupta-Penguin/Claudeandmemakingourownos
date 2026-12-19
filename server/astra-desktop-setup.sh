#!/usr/bin/env bash
# =====================================================================
#  Astra Desktop for an Ubuntu server
#  Full Ubuntu desktops (XFCE) that people open in a browser tab, via KasmVNC.
#  Every person gets their own account, files, desktop and password.
#
#  Commands (run on the server):
#    sudo bash astra-setup.sh                  install, and give YOU a desktop
#    sudo bash astra-setup.sh add NAME         give another person a desktop
#    sudo bash astra-setup.sh password NAME    change someone's password
#    sudo bash astra-setup.sh remove NAME      turn off someone's desktop
#    sudo bash astra-setup.sh list             show everyone and their addresses
#
#  Each desktop listens ONLY on 127.0.0.1 (ports 8444, 8445, ...), so the
#  only way in is through your Caddy (HTTPS) plus that person's password.
#  Safe to run again: it skips or refreshes what is already there.
# =====================================================================
set -euo pipefail

DOMAIN="${ASTRA_DOMAIN:-antgupta.duckdns.org}"
BASE_PORT=8444
BASE_DISPLAY=1
STATE_DIR=/etc/astra-desktop
WALLPAPER_URL="https://raw.githubusercontent.com/Anay-Gupta-Penguin/webvm/main/assets/astra_bg.png"
KASM_FALLBACK_VERSION="1.5.2"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWarning: %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this with sudo:  sudo bash $0 ${*:-}"

. /etc/os-release
CODENAME="${VERSION_CODENAME:-$(lsb_release -cs 2>/dev/null || true)}"
ARCH="$(dpkg --print-architecture)"

# ---------- helpers ----------
valid_name() { [[ "$1" =~ ^[a-z][a-z0-9_-]{1,30}$ ]]; }
home_of()    { getent passwd "$1" | cut -d: -f6; }
owner()      { cat "$STATE_DIR/owner" 2>/dev/null || echo "${SUDO_USER:-ubuntu}"; }
address_of() { if [ "$1" = "$(owner)" ]; then echo "desktop.${DOMAIN}"; else echo "desktop-$1.${DOMAIN}"; fi; }
port_of()    { sed -n 's/^PORT=//p' "$STATE_DIR/$1.env" 2>/dev/null; }
listening()  { grep -q "127.0.0.1:$1 " <<<"$(ss -ltn)"; }

ask_password() {
  local who="$1" p1 p2
  if [ -n "${ASTRA_PASSWORD:-}" ]; then NEW_PASS="$ASTRA_PASSWORD"; return; fi
  echo
  echo "Choose the password for ${who}'s desktop (at least 8 characters)."
  while true; do
    read -rsp "Password: " p1; echo
    read -rsp "Type it again: " p2; echo
    if [ "${#p1}" -lt 8 ]; then echo "Too short, try again."; continue; fi
    if [ "$p1" != "$p2" ]; then echo "They don't match, try again."; continue; fi
    break
  done
  NEW_PASS="$p1"
}

passwd_tool() { command -v kasmvncpasswd || command -v vncpasswd || die "KasmVNC isn't installed yet. Run:  sudo bash $0"; }

set_web_password() {
  local user="$1" pass="$2" tool
  tool="$(passwd_tool)"
  # if KasmVNC asks for the password again, type the same one
  printf '%s\n%s\n' "$pass" "$pass" | sudo -u "$user" -H "$tool" -u "$user" -w -r >/dev/null \
    || die "Couldn't set the desktop password. As ${user}, run:  $tool -u $user -w -r"
}

next_free_slot() {
  local n=0 port
  while :; do
    port=$((BASE_PORT + n))
    if ! grep -qs "^PORT=${port}$" "$STATE_DIR"/*.env && ! listening "$port"; then
      SLOT_PORT=$port
      SLOT_DISPLAY=$((BASE_DISPLAY + n))
      return
    fi
    n=$((n + 1))
    [ $n -lt 100 ] || die "No free ports left."
  done
}

# ---------- one-time system install ----------
install_system() {
  [ "${ID:-}" = "ubuntu" ] || warn "This script is made for Ubuntu; you're on ${PRETTY_NAME:-unknown}."
  say "Ubuntu ${VERSION_ID:-?} (${CODENAME}), ${ARCH}"
  export DEBIAN_FRONTEND=noninteractive

  say "Updating package lists"
  apt-get update -y

  say "Installing the desktop and apps (this takes 5-15 minutes)"
  apt-get install -y \
    xfce4 xfce4-goodies xfce4-terminal dbus-x11 xdg-utils \
    greybird-gtk-theme elementary-xfce-icon-theme \
    fonts-noto fonts-noto-color-emoji fonts-dejavu \
    libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-gtk3 \
    mousepad ristretto evince file-roller gnome-calculator \
    htop curl wget ca-certificates python3 git nano \
    ssl-cert

  # Screen lockers would lock people out of their own browser desktop.
  apt-get purge -y xfce4-screensaver light-locker >/dev/null 2>&1 || true

  # A display manager would try to start a screen on the server's console; it isn't needed.
  local dm
  for dm in lightdm gdm3 sddm; do
    if grep -q "^${dm}\.service" <<<"$(systemctl list-unit-files 2>/dev/null)"; then
      systemctl disable --now "$dm" >/dev/null 2>&1 || true
    fi
  done

  say "Installing Firefox"
  if command -v snap >/dev/null 2>&1; then
    snap list firefox >/dev/null 2>&1 || snap install firefox || warn "Firefox didn't install. Try later:  sudo snap install firefox"
  else
    apt-get install -y firefox || warn "Firefox isn't available from apt on this system."
  fi

  if ! dpkg -s kasmvncserver >/dev/null 2>&1; then
    say "Installing KasmVNC (the part that shows the desktop in a browser)"
    local deb_url tmp
    # KasmVNC names Ubuntu files like kasmvncserver_ubuntu_noble_1.5.2_arm64.deb
    deb_url="$(curl -fsSL https://api.github.com/repos/kasmtech/KasmVNC/releases/latest 2>/dev/null \
      | grep -oE "https://[^\"]*kasmvncserver_(ubuntu_)?${CODENAME}_[^\"]*_${ARCH}\.deb" | head -n1 || true)"
    [ -n "$deb_url" ] || deb_url="https://github.com/kasmtech/KasmVNC/releases/download/v${KASM_FALLBACK_VERSION}/kasmvncserver_ubuntu_${CODENAME}_${KASM_FALLBACK_VERSION}_${ARCH}.deb"
    echo "Downloading ${deb_url}"
    tmp="$(mktemp --suffix=.deb)"
    curl -fL --retry 3 -o "$tmp" "$deb_url" \
      || die "Couldn't download KasmVNC for ${CODENAME}/${ARCH}. Look at https://github.com/kasmtech/KasmVNC/releases for a .deb with '${CODENAME}' and '${ARCH}' in its name, and send Claude the exact file name."
    chmod 644 "$tmp"
    apt-get install -y "$tmp"
    rm -f "$tmp"
  else
    say "KasmVNC is already installed"
  fi

  mkdir -p /usr/share/backgrounds
  curl -fsSL --retry 2 -o /usr/share/backgrounds/astra.png "$WALLPAPER_URL" \
    || warn "Couldn't download the Astra wallpaper; desktops will use the default one."

  # one service file, used once per person: astra-desktop@NAME
  local vncserver
  vncserver="$(command -v kasmvncserver || command -v vncserver || true)"
  [ -n "$vncserver" ] || die "KasmVNC's server command wasn't found after installing."
  mkdir -p "$STATE_DIR"
  chmod 755 "$STATE_DIR"
  cat > /etc/systemd/system/astra-desktop@.service <<EOF
[Unit]
Description=Astra Desktop for %i
After=network-online.target
Wants=network-online.target

[Service]
Type=forking
User=%i
Group=%i
EnvironmentFile=${STATE_DIR}/%i.env
WorkingDirectory=~
ExecStartPre=-${vncserver} -kill :\${DISPLAY_NUM}
ExecStart=${vncserver} :\${DISPLAY_NUM}
ExecStop=${vncserver} -kill :\${DISPLAY_NUM}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
}

# ---------- one person's desktop ----------
setup_desktop() {
  local user="$1" make_account="$2" home port display
  valid_name "$user" || die "'$user' isn't a valid name. Use lowercase letters, numbers, - or _ (start with a letter)."
  dpkg -s kasmvncserver >/dev/null 2>&1 || die "Run the install first:  sudo bash $0"

  if ! id "$user" >/dev/null 2>&1; then
    [ "$make_account" = yes ] || die "User '$user' doesn't exist."
    say "Creating the account '$user'"
    adduser --disabled-password --gecos "" "$user" >/dev/null
  fi
  home="$(home_of "$user")"
  chmod 750 "$home"
  usermod -aG ssl-cert "$user"

  if [ -f "$STATE_DIR/$user.env" ]; then
    port="$(port_of "$user")"
    display="$(sed -n 's/^DISPLAY_NUM=//p' "$STATE_DIR/$user.env")"
    say "Refreshing ${user}'s desktop (port ${port})"
  else
    next_free_slot
    port=$SLOT_PORT
    display=$SLOT_DISPLAY
    printf 'DISPLAY_NUM=%s\nPORT=%s\n' "$display" "$port" > "$STATE_DIR/$user.env"
    say "Setting up ${user}'s desktop (port ${port}, display :${display})"
  fi

  ask_password "$user"
  # new accounts use the same password for anything that asks inside the desktop
  if [ "$make_account" = yes ] && [ "$user" != "$(owner)" ]; then
    echo "${user}:${NEW_PASS}" | chpasswd
  fi

  sudo -u "$user" -H mkdir -p "$home/.vnc" "$home/.config/autostart" "$home/.local/bin" \
    "$home/.config/xfce4/xfconf/xfce-perchannel-xml"

  cat > "$home/.vnc/kasmvnc.yaml" <<EOF
# Astra Desktop: only reachable from this computer; Caddy provides HTTPS.
network:
  protocol: http
  interface: 127.0.0.1
  websocket_port: ${port}
  ssl:
    require_ssl: false
desktop:
  resolution:
    width: 1600
    height: 900
  allow_resize: true
EOF

  cat > "$home/.vnc/xstartup" <<'EOF'
#!/bin/sh
unset SESSION_MANAGER
unset DBUS_SESSION_BUS_ADDRESS
export XDG_CURRENT_DESKTOP=XFCE
exec dbus-launch --exit-with-session startxfce4
EOF
  chmod 755 "$home/.vnc/xstartup"
  touch "$home/.vnc/.de-was-selected"      # don't ask which desktop to use

  set_web_password "$user" "$NEW_PASS"
  unset NEW_PASS

  # the normal XFCE panel instead of a question on first sign-in
  local panel="$home/.config/xfce4/xfconf/xfce-perchannel-xml/xfce4-panel.xml"
  if [ ! -f "$panel" ] && [ -f /etc/xdg/xfce4/panel/default.xml ]; then
    cp /etc/xdg/xfce4/panel/default.xml "$panel"
  fi

  # Astra look: wallpaper and dark theme, applied when the desktop starts
  cat > "$home/.local/bin/astra-look" <<'EOF'
#!/bin/sh
for i in $(seq 1 30); do
  xfconf-query -c xfce4-desktop -l >/dev/null 2>&1 && break
  sleep 1
done
if [ -f /usr/share/backgrounds/astra.png ]; then
  for p in $(xfconf-query -c xfce4-desktop -l 2>/dev/null | grep 'last-image$'); do
    xfconf-query -c xfce4-desktop -p "$p" -s /usr/share/backgrounds/astra.png
  done
  for p in $(xfconf-query -c xfce4-desktop -l 2>/dev/null | grep 'image-style$'); do
    xfconf-query -c xfce4-desktop -p "$p" -s 5
  done
fi
xfconf-query -c xsettings -p /Net/ThemeName -s Greybird-dark 2>/dev/null || true
xfconf-query -c xsettings -p /Net/IconThemeName -s elementary-Xfce-dark 2>/dev/null || true
xfconf-query -c xfwm4 -p /general/theme -s Greybird-dark 2>/dev/null || true
EOF
  chmod 755 "$home/.local/bin/astra-look"
  cat > "$home/.config/autostart/astra-look.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Astra look
Exec=${home}/.local/bin/astra-look
NoDisplay=true
EOF
  chown -R "$user:$user" "$home/.vnc" "$home/.config" "$home/.local"

  systemctl enable "astra-desktop@${user}" >/dev/null
  systemctl restart "astra-desktop@${user}"
  for _ in $(seq 1 20); do
    if listening "$port"; then break; fi
    sleep 1
  done
  if listening "$port"; then
    say "${user}'s desktop is running"
  else
    warn "${user}'s desktop didn't start yet. Check:  sudo journalctl -u astra-desktop@${user} -n 50"
  fi
  print_caddy "$user"
}

print_caddy() {
  local user="$1"
  cat <<EOF

Add this to your Caddyfile (usually /etc/caddy/Caddyfile), then run:  sudo systemctl reload caddy

    $(address_of "$user") {
        reverse_proxy 127.0.0.1:$(port_of "$user")
    }

${user} signs in at https://$(address_of "$user")
    username: ${user}
    password: the one just chosen
EOF
}

list_desktops() {
  shopt -s nullglob
  local any=no f user state
  printf '\n%-16s %-46s %-6s %s\n' "PERSON" "ADDRESS" "PORT" "STATUS"
  for f in "$STATE_DIR"/*.env; do
    any=yes
    user="$(basename "$f" .env)"
    state="$(systemctl is-active "astra-desktop@${user}" 2>/dev/null || true)"
    printf '%-16s %-46s %-6s %s\n' "$user" "https://$(address_of "$user")" "$(port_of "$user")" "$state"
  done
  [ "$any" = yes ] || echo "(nobody yet)"
  echo
}

remove_desktop() {
  local user="$1"
  [ -f "$STATE_DIR/$user.env" ] || die "$user doesn't have an Astra desktop."
  systemctl disable --now "astra-desktop@${user}" >/dev/null 2>&1 || true
  rm -f "$STATE_DIR/$user.env"
  say "${user}'s desktop is off."
  echo "Their files and Linux account are kept. Remove their block from the Caddyfile too."
  echo "To delete the account and all their files as well:  sudo deluser --remove-home $user"
}

# ---------- main ----------
cmd="${1:-install}"
case "$cmd" in
  install)
    me="${ASTRA_USER:-${SUDO_USER:-ubuntu}}"
    [ "$me" != "root" ] || die "Run it with sudo from your normal account (e.g. ubuntu), not as root directly."
    install_system
    [ -f "$STATE_DIR/owner" ] || echo "$me" > "$STATE_DIR/owner"
    setup_desktop "$me" no
    echo
    echo "To give someone else their own desktop:  sudo bash $0 add NAME"
    ;;
  add)
    [ -n "${2:-}" ] || die "Usage: sudo bash $0 add NAME"
    [ -f /etc/systemd/system/astra-desktop@.service ] || die "Run the install first:  sudo bash $0"
    setup_desktop "$2" yes
    ;;
  password)
    [ -n "${2:-}" ] || die "Usage: sudo bash $0 password NAME"
    [ -f "$STATE_DIR/$2.env" ] || die "$2 doesn't have an Astra desktop."
    ask_password "$2"
    set_web_password "$2" "$NEW_PASS"
    if [ "$2" != "$(owner)" ]; then echo "$2:${NEW_PASS}" | chpasswd; fi
    unset NEW_PASS
    say "Password changed for $2"
    ;;
  remove)
    [ -n "${2:-}" ] || die "Usage: sudo bash $0 remove NAME"
    remove_desktop "$2"
    ;;
  list)
    list_desktops
    ;;
  *)
    die "Unknown command '$cmd'. Use: install, add NAME, password NAME, remove NAME, list"
    ;;
esac
