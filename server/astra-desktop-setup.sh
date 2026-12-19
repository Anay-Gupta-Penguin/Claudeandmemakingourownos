#!/usr/bin/env bash
# =====================================================================
#  Astra Desktop for an Ubuntu server
#  Full Ubuntu desktops (XFCE) in a browser tab, behind an Astra sign-in
#  screen. Every person gets their own account, files, desktop and PIN.
#
#  Commands (run on the server):
#    sudo bash astra-setup.sh                  install / update everything
#    sudo bash astra-setup.sh add NAME         give another person a desktop
#    sudo bash astra-setup.sh password NAME    change someone's PIN or password
#    sudo bash astra-setup.sh rename OLD NEW   change someone's sign-in name
#    sudo bash astra-setup.sh remove NAME      turn off someone's desktop
#    sudo bash astra-setup.sh invite           set or turn off the invite code
#    sudo bash astra-setup.sh list             show everyone
#
#  Caddy sends desktop.<your domain> to the sign-in portal on 127.0.0.1:8440.
#  Desktops listen only on 127.0.0.1 (8444, 8445, ...); the portal adds each
#  desktop's private password itself after someone signs in.
# =====================================================================
set -euo pipefail

DOMAIN="${ASTRA_DOMAIN:-antgupta.duckdns.org}"
PORTAL_PORT=8440
BASE_PORT=8444
BASE_DISPLAY=1
STATE_DIR=/etc/astra-desktop
APP_DIR=/opt/astra
REPO_RAW="https://raw.githubusercontent.com/Anay-Gupta-Penguin/Claudeandmemakingourownos/main/server"
WALLPAPER_URL="https://raw.githubusercontent.com/Anay-Gupta-Penguin/webvm/main/assets/astra_bg.png"
KASM_FALLBACK_VERSION="1.5.2"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWarning: %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this with sudo:  sudo bash $0 ${*:-}"

. /etc/os-release
CODENAME="${VERSION_CODENAME:-$(lsb_release -cs 2>/dev/null || true)}"
ARCH="$(dpkg --print-architecture)"
INTERACTIVE=yes
[ "${ASTRA_NONINTERACTIVE:-}" = "1" ] && INTERACTIVE=no

# ---------- helpers ----------
valid_name() { [[ "$1" =~ ^[a-z][a-z0-9_-]{1,30}$ ]]; }
home_of()    { getent passwd "$1" | cut -d: -f6; }
owner()      { cat "$STATE_DIR/owner" 2>/dev/null || echo "${SUDO_USER:-ubuntu}"; }
port_of()    { sed -n 's/^PORT=//p' "$STATE_DIR/$1.env" 2>/dev/null; }
listening()  { grep -q "127.0.0.1:$1 " <<<"$(ss -ltn)"; }
portal()     { python3 "$APP_DIR/portal.py" "$@"; }

ask_pin() {
  local who="$1" p1 p2
  if [ -n "${ASTRA_PIN:-}" ]; then NEW_PIN="$ASTRA_PIN"; return; fi
  [ "$INTERACTIVE" = yes ] || die "No PIN given."
  echo
  echo "Choose the PIN or password ${who} will use on the sign-in screen (at least 4 characters)."
  while true; do
    read -rsp "PIN or password: " p1; echo
    read -rsp "Type it again: " p2; echo
    if [ "${#p1}" -lt 4 ]; then echo "Too short, try again."; continue; fi
    if [ "$p1" != "$p2" ]; then echo "They don't match, try again."; continue; fi
    break
  done
  NEW_PIN="$p1"
}

ask_display_name() {
  local user="$1" d=""
  if [ -n "${ASTRA_DISPLAY_NAME:-}" ]; then DISPLAY_NAME="$ASTRA_DISPLAY_NAME"; return; fi
  if [ "$INTERACTIVE" = yes ]; then read -rp "Name shown on the sign-in screen for ${user} [${user}]: " d; fi
  DISPLAY_NAME="${d:-$user}"
}

# Each desktop has a long random password only the portal knows.
set_desktop_secret() {
  local user="$1" tool secret
  tool="$(command -v kasmvncpasswd || command -v vncpasswd || die "KasmVNC isn't installed.")"
  mkdir -p "$STATE_DIR/secrets"
  chmod 700 "$STATE_DIR/secrets"
  if [ -s "$STATE_DIR/secrets/$user" ]; then
    secret="$(cat "$STATE_DIR/secrets/$user")"
  else
    secret="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)"
    ( umask 077; printf '%s' "$secret" > "$STATE_DIR/secrets/$user" )
  fi
  printf '%s\n%s\n' "$secret" "$secret" | setsid sudo -u "$user" -H "$tool" -u "$user" -w -r >/dev/null \
    || die "Couldn't set ${user}'s desktop password."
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

# ---------- apps, codecs and the Ubuntu look ----------
install_apps() {
  say "Installing video codecs (helps YouTube and other video sites)"
  apt-get install -y libavcodec-extra ffmpeg gstreamer1.0-libav gstreamer1.0-plugins-good \
    gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly || warn "Some codecs didn't install."

  say "Installing the Ubuntu look"
  local pkg
  for pkg in yaru-theme-gtk yaru-theme-icon fonts-ubuntu; do
    apt-get install -y "$pkg" >/dev/null 2>&1 || warn "Skipped $pkg (not available)."
  done

  say "Installing apps (Blender and GIMP are big, so this takes a while)"
  for pkg in vlc gimp inkscape blender audacity flatpak; do
    echo "  - $pkg"
    apt-get install -y "$pkg" >/dev/null 2>&1 || warn "Skipped $pkg (not available for ${ARCH})."
  done

  # Flatpak gives regular (non-snap) versions of apps Ubuntu only ships as snaps.
  if command -v flatpak >/dev/null 2>&1; then
    flatpak remote-add --system --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo \
      || warn "Couldn't add Flathub."
    local app
    for app in org.chromium.Chromium md.obsidian.Obsidian org.onlyoffice.desktopeditors com.getpostman.Postman; do
      echo "  - $app"
      flatpak install --system -y --noninteractive flathub "$app" >/dev/null 2>&1 \
        || warn "Skipped $app (no version for ${ARCH}, or Flathub was busy)."
    done
  fi
}

# ---------- one-time system install ----------
install_system() {
  [ "${ID:-}" = "ubuntu" ] || warn "This script is made for Ubuntu; you're on ${PRETTY_NAME:-unknown}."
  say "Ubuntu ${VERSION_ID:-?} (${CODENAME}), ${ARCH}"
  export DEBIAN_FRONTEND=noninteractive

  say "Updating package lists"
  apt-get update -y

  say "Installing the desktop and apps (this takes 5-15 minutes the first time)"
  apt-get install -y \
    xfce4 xfce4-goodies xfce4-terminal dbus-x11 xdg-utils x11-xserver-utils \
    greybird-gtk-theme elementary-xfce-icon-theme \
    fonts-noto fonts-noto-color-emoji fonts-dejavu \
    libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-gtk3 \
    mousepad ristretto evince file-roller gnome-calculator \
    htop curl wget ca-certificates python3 python3-aiohttp git nano \
    ssl-cert software-properties-common

  # Screen lockers would lock people out of their own browser desktop.
  apt-get purge -y xfce4-screensaver light-locker >/dev/null 2>&1 || true

  local dm
  for dm in lightdm gdm3 sddm; do
    if grep -q "^${dm}\.service" <<<"$(systemctl list-unit-files 2>/dev/null)"; then
      systemctl disable --now "$dm" >/dev/null 2>&1 || true
    fi
  done

  # Firefox: Ubuntu's version is a "snap", which can't start inside these
  # remote desktops. Use the regular package from Mozilla's team instead.
  say "Installing Firefox (regular version)"
  if command -v snap >/dev/null 2>&1 && snap list firefox >/dev/null 2>&1; then
    snap remove --purge firefox >/dev/null 2>&1 || snap remove firefox || true
  fi
  add-apt-repository -y ppa:mozillateam/ppa >/dev/null
  cat > /etc/apt/preferences.d/mozilla-firefox <<'EOF'
Package: *
Pin: release o=LP-PPA-mozillateam
Pin-Priority: 1001

Package: firefox
Pin: version 1:1snap*
Pin-Priority: -1
EOF
  apt-get update -y
  apt-get install -y --allow-downgrades firefox || warn "Firefox didn't install. Send Claude the lines above."

  install_apps

  if ! dpkg -s kasmvncserver >/dev/null 2>&1; then
    say "Installing KasmVNC (shows the desktops in a browser)"
    local deb_url tmp
    deb_url="$(curl -fsSL https://api.github.com/repos/kasmtech/KasmVNC/releases/latest 2>/dev/null \
      | grep -oE "https://[^\"]*kasmvncserver_(ubuntu_)?${CODENAME}_[^\"]*_${ARCH}\.deb" | head -n1 || true)"
    [ -n "$deb_url" ] || deb_url="https://github.com/kasmtech/KasmVNC/releases/download/v${KASM_FALLBACK_VERSION}/kasmvncserver_ubuntu_${CODENAME}_${KASM_FALLBACK_VERSION}_${ARCH}.deb"
    echo "Downloading ${deb_url}"
    tmp="$(mktemp --suffix=.deb)"
    curl -fL --retry 3 -o "$tmp" "$deb_url" \
      || die "Couldn't download KasmVNC for ${CODENAME}/${ARCH}. Send Claude this message."
    chmod 644 "$tmp"
    apt-get install -y "$tmp"
    rm -f "$tmp"
  fi

  mkdir -p /usr/share/backgrounds "$APP_DIR" "$STATE_DIR"
  chmod 755 "$STATE_DIR"
  curl -fsSL --retry 2 -o /usr/share/backgrounds/astra.png "$WALLPAPER_URL" \
    || warn "Couldn't download the Astra wallpaper."

  say "Installing the Astra sign-in screen"
  curl -fsSL --retry 2 -o "$APP_DIR/portal.py.new" "$REPO_RAW/portal.py" || die "Couldn't download the sign-in portal."
  python3 -m py_compile "$APP_DIR/portal.py.new" || die "The downloaded sign-in portal is damaged. Try again."
  mv "$APP_DIR/portal.py.new" "$APP_DIR/portal.py"
  if [ "$(readlink -f "$0")" != "$APP_DIR/astra-desktop-setup.sh" ]; then
    cp "$0" "$APP_DIR/astra-desktop-setup.sh"
  fi
  chmod 700 "$APP_DIR/astra-desktop-setup.sh"
  chmod 644 "$APP_DIR/portal.py"

  local vncserver
  vncserver="$(command -v kasmvncserver || command -v vncserver || true)"
  [ -n "$vncserver" ] || die "KasmVNC's server command wasn't found after installing."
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

  cat > /etc/systemd/system/astra-portal.service <<EOF
[Unit]
Description=Astra sign-in screen
After=network-online.target

[Service]
Environment=ASTRA_SETUP=${APP_DIR}/astra-desktop-setup.sh
Environment=ASTRA_PORTAL_PORT=${PORTAL_PORT}
ExecStart=/usr/bin/python3 ${APP_DIR}/portal.py serve
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable astra-portal >/dev/null
  systemctl restart astra-portal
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
    say "Refreshing ${user}'s desktop"
  else
    next_free_slot
    port=$SLOT_PORT
    display=$SLOT_DISPLAY
    printf 'DISPLAY_NUM=%s\nPORT=%s\n' "$display" "$port" > "$STATE_DIR/$user.env"
    say "Setting up ${user}'s desktop"
  fi

  # sign-in screen PIN (skip if they already have one and none was given)
  if [ -n "${ASTRA_PIN:-}" ] || ! portal has "$user"; then
    ask_display_name "$user"
    ask_pin "$user"
    ASTRA_PIN="$NEW_PIN" portal set-pin "$user" "$DISPLAY_NAME"
    # new accounts use the same PIN for anything that asks inside the desktop
    if [ "$make_account" = yes ] && [ "$user" != "$(owner)" ]; then
      echo "${user}:${NEW_PIN}" | chpasswd
    fi
    unset NEW_PIN
  fi

  sudo -u "$user" -H mkdir -p "$home/.vnc" "$home/.config/autostart" "$home/.local/bin" \
    "$home/.config/xfce4/xfconf/xfce-perchannel-xml"

  cat > "$home/.vnc/kasmvnc.yaml" <<EOF
# Astra Desktop: only reachable from this computer, through the sign-in portal.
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
export XDG_RUNTIME_DIR="/tmp/runtime-$(id -u)"
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
export XDG_DATA_DIRS="$HOME/.local/share/flatpak/exports/share:/var/lib/flatpak/exports/share:/usr/local/share:/usr/share"
exec dbus-launch --exit-with-session startxfce4
EOF
  chmod 755 "$home/.vnc/xstartup"
  touch "$home/.vnc/.de-was-selected"

  set_desktop_secret "$user"

  local panel="$home/.config/xfce4/xfconf/xfce-perchannel-xml/xfce4-panel.xml"
  if [ ! -f "$panel" ] && [ -f /etc/xdg/xfce4/panel/default.xml ]; then
    cp /etc/xdg/xfce4/panel/default.xml "$panel"
  fi

  # Firefox as the web browser
  cat > "$home/.config/xfce4/helpers.rc" <<'EOF'
WebBrowser=firefox
EOF

  # Astra look: wallpaper and dark theme, applied once the desktop is up
  cat > "$home/.local/bin/astra-look" <<'EOF'
#!/bin/sh
sleep 4
for i in $(seq 1 30); do
  xfconf-query -c xfce4-desktop -l >/dev/null 2>&1 && break
  sleep 1
done
if [ -f /usr/share/backgrounds/astra.png ]; then
  monitors="$(xrandr --listmonitors 2>/dev/null | awk 'NR>1 {print $NF}')"
  for m in $monitors VNC-0 monitorVNC-0 screen 0; do
    for w in 0 1 2 3; do
      base="/backdrop/screen0/monitor${m#monitor}/workspace${w}"
      xfconf-query -c xfce4-desktop -p "$base/last-image" -n -t string -s /usr/share/backgrounds/astra.png 2>/dev/null
      xfconf-query -c xfce4-desktop -p "$base/image-style" -n -t int -s 5 2>/dev/null
    done
  done
  for p in $(xfconf-query -c xfce4-desktop -l 2>/dev/null | grep 'last-image$'); do
    xfconf-query -c xfce4-desktop -p "$p" -s /usr/share/backgrounds/astra.png
  done
  xfdesktop --reload 2>/dev/null &
fi

# Ubuntu look, applied once (later changes in Settings are kept)
if [ ! -f "$HOME/.config/astra-look-v2" ]; then
  if [ -d /usr/share/themes/Yaru-dark ]; then
    xfconf-query -c xsettings -p /Net/ThemeName -n -t string -s Yaru-dark
  else
    xfconf-query -c xsettings -p /Net/ThemeName -n -t string -s Greybird-dark
  fi
  if [ -d /usr/share/icons/Yaru ]; then
    xfconf-query -c xsettings -p /Net/IconThemeName -n -t string -s Yaru
  else
    xfconf-query -c xsettings -p /Net/IconThemeName -n -t string -s elementary-Xfce-dark
  fi
  xfconf-query -c xfwm4 -p /general/theme -n -t string -s Greybird-dark
  if fc-list | grep -qi "Ubuntu"; then
    xfconf-query -c xsettings -p /Gtk/FontName -n -t string -s "Ubuntu 10"
    xfconf-query -c xfwm4 -p /general/title_font -n -t string -s "Ubuntu Bold 10"
  fi
  xfconf-query -c xfce4-desktop -p /desktop-icons/file-icons/show-filesystem -n -t bool -s false
  xfconf-query -c xfce4-desktop -p /desktop-icons/icon-size -n -t uint -s 56

  # App icons on the desktop, like the Kasm demo
  desk="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
  mkdir -p "$desk"
  for app in firefox org.chromium.Chromium org.onlyoffice.desktopeditors libreoffice-writer \
             md.obsidian.Obsidian vlc gimp org.inkscape.Inkscape inkscape blender audacity \
             com.getpostman.Postman xfce4-terminal thunar org.gnome.Calculator; do
    for dir in /var/lib/flatpak/exports/share/applications /usr/share/applications; do
      if [ -f "$dir/$app.desktop" ] && [ ! -e "$desk/$app.desktop" ]; then
        cp "$dir/$app.desktop" "$desk/$app.desktop"
        chmod +x "$desk/$app.desktop"
        gio set -t string "$desk/$app.desktop" metadata::xfce-exe-checksum \
          "$(sha256sum "$desk/$app.desktop" | cut -d' ' -f1)" 2>/dev/null
        break
      fi
    done
  done
  touch "$HOME/.config/astra-look-v2"
fi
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
  for _ in $(seq 1 25); do
    if listening "$port"; then break; fi
    sleep 1
  done
  if listening "$port"; then
    say "${user}'s desktop is ready"
  else
    warn "${user}'s desktop didn't start yet. Check:  sudo journalctl -u astra-desktop@${user} -n 50"
    [ "$INTERACTIVE" = yes ] || exit 1
  fi
}

set_invite() {
  local code=""
  if [ -n "${ASTRA_INVITE+x}" ]; then
    code="$ASTRA_INVITE"
  else
    echo
    echo "An invite code lets people make their own account on the sign-in screen."
    echo "Share it only with people you trust. Leave it empty to turn account creation off."
    read -rp "Invite code: " code
  fi
  ASTRA_INVITE="$code" portal set-invite
  if [ -n "$code" ]; then say "Account creation is ON (invite code set)"; else say "Account creation is OFF"; fi
}

print_caddy() {
  cat <<EOF

In your Caddyfile (usually /etc/caddy/Caddyfile), use this block for the desktop
(replace the old desktop.${DOMAIN} block if you added one), then run:
    sudo systemctl reload caddy

    desktop.${DOMAIN} {
        reverse_proxy 127.0.0.1:${PORTAL_PORT}
    }

Everyone signs in at  https://desktop.${DOMAIN}
EOF
}

list_desktops() {
  shopt -s nullglob
  local any=no f user state
  local signin
  printf '\n%-16s %-16s %-6s %s\n' "SIGN-IN NAME" "LINUX ACCOUNT" "PORT" "DESKTOP"
  for f in "$STATE_DIR"/*.env; do
    any=yes
    user="$(basename "$f" .env)"
    signin="$(portal info | awk -F'\t' -v a="$user" '$2==a {print $1; exit}')"
    state="$(systemctl is-active "astra-desktop@${user}" 2>/dev/null || true)"
    printf '%-16s %-16s %-6s %s\n' "${signin:-(none)}" "$user" "$(port_of "$user")" "$state"
  done
  [ "$any" = yes ] || echo "(nobody yet)"
  echo
  echo "Sign-in screen: $(systemctl is-active astra-portal 2>/dev/null || true)   https://desktop.${DOMAIN}"
  if grep -q '"code"' "$STATE_DIR/invite.json" 2>/dev/null; then echo "Account creation: ON"; else echo "Account creation: OFF"; fi
  echo
}

remove_desktop() {
  local user
  user="$(portal account-of "$1" 2>/dev/null || echo "$1")"
  [ -f "$STATE_DIR/$user.env" ] || die "$user doesn't have an Astra desktop."
  systemctl disable --now "astra-desktop@${user}" >/dev/null 2>&1 || true
  rm -f "$STATE_DIR/$user.env" "$STATE_DIR/secrets/$user"
  portal remove "$user"
  say "${user}'s desktop is off and they can't sign in."
  echo "Their files and Linux account are kept."
  echo "To delete the account and all their files too:  sudo deluser --remove-home $user"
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
    shopt -s nullglob
    for f in "$STATE_DIR"/*.env; do
      other="$(basename "$f" .env)"
      [ "$other" = "$me" ] || setup_desktop "$other" no
    done
    shopt -u nullglob
    [ -f "$STATE_DIR/invite.json" ] || set_invite
    print_caddy
    echo
    echo "More commands:  sudo bash $APP_DIR/astra-desktop-setup.sh add NAME | password NAME | rename OLD NEW | remove NAME | invite | list"
    ;;
  add)
    [ -n "${2:-}" ] || die "Usage: sudo bash $0 add NAME"
    [ -f /etc/systemd/system/astra-portal.service ] || die "Run the install first:  sudo bash $0"
    if [ -f "$STATE_DIR/$2.env" ] && [ "$INTERACTIVE" = no ]; then die "That username is taken."; fi
    setup_desktop "$2" yes
    ;;
  password)
    [ -n "${2:-}" ] || die "Usage: sudo bash $0 password NAME"
    acct="$(portal account-of "$2" 2>/dev/null || echo "$2")"
    [ -f "$STATE_DIR/$acct.env" ] || die "$2 doesn't have an Astra desktop."
    ask_pin "$2"
    ASTRA_PIN="$NEW_PIN" portal set-pin "$acct"
    if [ "$acct" != "$(owner)" ]; then echo "${acct}:${NEW_PIN}" | chpasswd; fi
    unset NEW_PIN
    say "PIN changed for $2"
    ;;
  rename)
    [ -n "${2:-}" ] && [ -n "${3:-}" ] || die "Usage: sudo bash $0 rename OLD-NAME NEW-NAME"
    portal has "$2" || die "'$2' isn't on the sign-in screen. See everyone with:  sudo bash $0 list"
    newdisplay=""
    if [ "$INTERACTIVE" = yes ]; then read -rp "Name shown on the sign-in screen (Enter to keep it): " newdisplay; fi
    portal rename "$2" "$3" "$newdisplay" || exit 1
    say "'$2' now signs in as '$3'"
    echo "Their files, apps and desktop stay the same. Only the sign-in name changed."
    ;;
  remove)
    [ -n "${2:-}" ] || die "Usage: sudo bash $0 remove NAME"
    remove_desktop "$2"
    ;;
  invite)
    set_invite
    ;;
  list)
    list_desktops
    ;;
  *)
    die "Unknown command '$cmd'. Use: install, add NAME, password NAME, rename OLD NEW, remove NAME, invite, list"
    ;;
esac
