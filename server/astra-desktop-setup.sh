#!/usr/bin/env bash
# =====================================================================
#  Astra Desktop for an Ubuntu server
#  Real Ubuntu desktops (GNOME) in a browser tab, behind an Astra sign-in
#  screen. Every person gets their own account, files, desktop and PIN.
#
#  Commands (run on the server):
#    sudo bash astra-setup.sh                  install / update everything
#    sudo bash astra-setup.sh add NAME         give another person a desktop
#    sudo bash astra-setup.sh password NAME    change someone's PIN or password
#    sudo bash astra-setup.sh rename OLD NEW   change someone's sign-in name
#    sudo bash astra-setup.sh remove NAME      turn off someone's desktop
#    sudo bash astra-setup.sh invite           set or turn off the invite code
#    sudo bash astra-setup.sh warp browsers    send every web browser through Cloudflare WARP
#    sudo bash astra-setup.sh warp youtube     send only YouTube through WARP
#    sudo bash astra-setup.sh warp off         turn WARP off and remove it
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

# ---------- real Ubuntu desktop (GNOME) ----------
install_ubuntu() {
  say "Installing Ubuntu's desktop (GNOME). This takes 10-20 minutes the first time."
  # --no-install-recommends keeps out things a cloud server shouldn't run
  # (like NetworkManager, which could take over the server's network).
  apt-get install -y --no-install-recommends \
    ubuntu-session gnome-shell gnome-session ubuntu-settings \
    yaru-theme-gtk yaru-theme-icon yaru-theme-gnome-shell gnome-shell-extension-ubuntu-dock \
    nautilus gnome-terminal gnome-control-center dbus-user-session dbus-x11 \
    libgl1-mesa-dri snapd xdg-utils fonts-ubuntu \
    || die "Ubuntu's desktop didn't install. Send Claude the lines above."

  local pkg
  for pkg in gnome-shell-extension-desktop-icons-ng gnome-shell-extension-appindicator ubuntu-wallpapers \
             yaru-theme-sound gnome-text-editor eog evince gnome-calculator gnome-system-monitor \
             file-roller gnome-keyring xdg-desktop-portal-gnome xdg-user-dirs-gtk gnome-characters \
             gnome-font-viewer gnome-logs baobab gnome-disk-utility yelp ubuntu-docs fonts-noto-color-emoji; do
    apt-get install -y --no-install-recommends "$pkg" >/dev/null 2>&1 || warn "Skipped $pkg."
  done

  say "Installing video codecs (helps YouTube and other video sites)"
  apt-get install -y libavcodec-extra gstreamer1.0-libav gstreamer1.0-plugins-good \
    gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly >/dev/null 2>&1 || warn "Some codecs didn't install."

  say "Removing the extra apps and the old XFCE desktop"
  local pat
  for pat in vlc gimp inkscape blender audacity parole xfburn mousepad ristretto \
             greybird-gtk-theme elementary-xfce-icon-theme \
             '?name(^xfce4)' '?name(^xfwm4)' '?name(^xfdesktop4)' '?name(^thunar)' '?name(^libreoffice)'; do
    apt-get purge -y "$pat" >/dev/null 2>&1 || true
  done
  if command -v flatpak >/dev/null 2>&1; then
    flatpak uninstall --system -y --noninteractive org.chromium.Chromium md.obsidian.Obsidian \
      org.onlyoffice.desktopeditors com.getpostman.Postman >/dev/null 2>&1 || true
    flatpak uninstall --system -y --noninteractive --unused >/dev/null 2>&1 || true
    apt-get purge -y flatpak >/dev/null 2>&1 || true
  fi
  apt-get autoremove -y --purge >/dev/null 2>&1 || true

  # A session exactly like Ubuntu's, except only GNOME Shell itself is required,
  # so a missing helper (there's no screen, sound card or printer) can't crash it.
  sed -e 's/^Name=.*/Name=Astra Ubuntu/' -e 's/^RequiredComponents=.*/RequiredComponents=org.gnome.Shell;/' \
    /usr/share/gnome-session/sessions/ubuntu.session > /usr/share/gnome-session/sessions/astra.session
  mkdir -p /usr/lib/systemd/user/gnome-session@astra.target.d
  cp /usr/lib/systemd/user/gnome-session@ubuntu.target.d/*.conf /usr/lib/systemd/user/gnome-session@astra.target.d/

  # Defaults for remote desktops: no lock screen (Astra's sign-in does that),
  # no sleeping, fewer animations (smoother over the internet), Ubuntu's dock apps.
  cat > /usr/share/glib-2.0/schemas/90_astra.gschema.override <<'EOF'
[org.gnome.desktop.screensaver]
lock-enabled=false
idle-activation-enabled=false

[org.gnome.desktop.lockdown]
disable-lock-screen=true

[org.gnome.desktop.session]
idle-delay=uint32 0

[org.gnome.settings-daemon.plugins.power]
sleep-inactive-ac-type='nothing'

[org.gnome.desktop.interface]
enable-animations=false

[org.gnome.shell:ubuntu]
always-show-log-out=true
favorite-apps=['firefox.desktop', 'org.gnome.Nautilus.desktop', 'snap-store_snap-store.desktop', 'org.gnome.Terminal.desktop', 'org.gnome.TextEditor.desktop', 'yelp.desktop']
EOF
  glib-compile-schemas /usr/share/glib-2.0/schemas/

  # No password popups for colour profiles; the owner can install apps from App Center.
  mkdir -p /etc/polkit-1/rules.d
  cat > /etc/polkit-1/rules.d/45-astra.rules <<EOF
polkit.addRule(function(action, subject) {
  if (action.id.indexOf("org.freedesktop.color-manager.") == 0) {
    return polkit.Result.YES;
  }
  if ((action.id.indexOf("io.snapcraft.snapd.") == 0 || action.id.indexOf("org.freedesktop.packagekit.") == 0) &&
      (subject.user == "$(owner)" || subject.isInGroup("sudo"))) {
    return polkit.Result.YES;
  }
});
EOF

  say "Installing App Center (Ubuntu's app store)"
  systemctl enable --now snapd.socket snapd.service >/dev/null 2>&1 || true
  snap wait system seed.loaded >/dev/null 2>&1 || true
  if ! snap list snap-store >/dev/null 2>&1; then
    snap install snap-store || warn "App Center didn't install. Try later:  sudo snap install snap-store"
  fi
}

# ---------- one-time system install ----------
install_system() {
  [ "${ID:-}" = "ubuntu" ] || warn "This script is made for Ubuntu; you're on ${PRETTY_NAME:-unknown}."
  say "Ubuntu ${VERSION_ID:-?} (${CODENAME}), ${ARCH}"
  export DEBIAN_FRONTEND=noninteractive

  say "Updating package lists"
  apt-get update -y

  say "Installing the basics"
  apt-get install -y \
    htop curl wget ca-certificates python3 python3-aiohttp git nano \
    ssl-cert software-properties-common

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

  install_ubuntu
  systemctl set-default multi-user.target >/dev/null 2>&1 || true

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

  mkdir -p "$APP_DIR" "$STATE_DIR"
  chmod 755 "$STATE_DIR"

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
Type=simple
User=%i
Group=%i
# A proper login session, so GNOME, snaps and App Center work like on a normal PC.
PAMName=login
Environment=XDG_SESSION_TYPE=x11
Environment=XDG_SESSION_CLASS=user
EnvironmentFile=${STATE_DIR}/%i.env
WorkingDirectory=~
ExecStartPre=-${vncserver} -kill :\${DISPLAY_NUM}
# -fg keeps this running for as long as the desktop is open (the login stays open too)
ExecStart=${vncserver} :\${DISPLAY_NUM} -fg
ExecStop=-${vncserver} -kill :\${DISPLAY_NUM}
# comes back by itself if it crashes or someone picks "Log Out"
Restart=always
RestartSec=3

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

  sudo -u "$user" -H mkdir -p "$home/.vnc" "$home/.config"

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
# Starts real Ubuntu (GNOME) inside this remote screen.
unset SESSION_MANAGER
export XDG_SESSION_TYPE=x11
export XDG_CURRENT_DESKTOP=ubuntu:GNOME
export XDG_SESSION_DESKTOP=ubuntu
export DESKTOP_SESSION=ubuntu
export GNOME_SHELL_SESSION_MODE=ubuntu
export XDG_CONFIG_DIRS=/etc/xdg/xdg-ubuntu:/etc/xdg
export XDG_DATA_DIRS=/usr/share/ubuntu:/usr/local/share:/usr/share:/var/lib/snapd/desktop
case ":$PATH:" in *:/snap/bin:*) ;; *) export PATH="$PATH:/snap/bin" ;; esac
# Snap apps (App Center, snap Firefox...) can only open the screen if they're told
# where its key is; KasmVNC keeps it here but doesn't say so.
export XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}"

[ -n "$XDG_RUNTIME_DIR" ] || export XDG_RUNTIME_DIR="/run/user/$(id -u)"
if [ -S "$XDG_RUNTIME_DIR/bus" ]; then
  export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
  # clear anything left over from the last time this desktop ran
  systemctl --user stop gnome-session.target graphical-session.target >/dev/null 2>&1
  systemctl --user reset-failed >/dev/null 2>&1
  exec gnome-session --session=astra
fi

# fallback without a systemd user session
unset DBUS_SESSION_BUS_ADDRESS
if [ ! -d "$XDG_RUNTIME_DIR" ] || [ ! -w "$XDG_RUNTIME_DIR" ]; then
  export XDG_RUNTIME_DIR="/tmp/runtime-$(id -u)"
  mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
fi
exec dbus-run-session -- gnome-session --session=astra
EOF
  chmod 755 "$home/.vnc/xstartup"
  touch "$home/.vnc/.de-was-selected"

  set_desktop_secret "$user"

  # leftovers from the XFCE version
  rm -f "$home/.config/autostart/astra-look.desktop" "$home/.local/bin/astra-look" "$home/.config/xfce4/helpers.rc"
  rm -f "$home/.config/astra-look-v2"
  local old
  for old in firefox org.chromium.Chromium org.onlyoffice.desktopeditors libreoffice-writer \
             md.obsidian.Obsidian vlc gimp org.inkscape.Inkscape inkscape blender audacity \
             com.getpostman.Postman xfce4-terminal thunar org.gnome.Calculator; do
    rm -f "$home/Desktop/$old.desktop"
  done
  sudo -u "$user" -H xdg-user-dirs-update >/dev/null 2>&1 || true
  # Astra's sign-in screen is the lock screen, so skip GNOME's "Screen Lock disabled" notice
  sudo -u "$user" -H mkdir -p "$home/.local/share/gnome-shell"
  sudo -u "$user" -H touch "$home/.local/share/gnome-shell/lock-warning-shown"
  chown -R "$user:$user" "$home/.vnc" "$home/.config"

  # keep this person's background services running between sessions
  loginctl enable-linger "$user" >/dev/null 2>&1 || true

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

# ---------- Cloudflare WARP for the desktops' browsers ----------
# Modes:  youtube  = only YouTube goes through WARP
#         browsers = everything in every web browser goes through WARP
#         off      = nothing goes through WARP (WARP is removed)
# The server itself (Caddy, SSH, your apps, DuckDNS, the Terminal) never uses WARP.
WARP_PORT=40000
FF_POLICY_DIR=/etc/firefox/policies
PAC_FILE="$STATE_DIR/youtube.pac"
GNOME_PROXY_OVERRIDE=/usr/share/glib-2.0/schemas/91_astra-proxy.gschema.override
CHROMIUM_POLICY_DIRS="/etc/chromium/policies/managed /etc/chromium-browser/policies/managed /etc/opt/chrome/policies/managed /etc/brave/policies/managed /etc/opt/edge/policies/managed /etc/vivaldi/policies/managed"

firefox_proxy_policy() {   # pac | socks | off
  mkdir -p "$FF_POLICY_DIR"
  python3 - "$1" "$FF_POLICY_DIR/policies.json" "$PAC_FILE" "$WARP_PORT" <<'PY'
import json, sys, os
mode, path, pac, port = sys.argv[1:]
try:
    data = json.load(open(path))
except (FileNotFoundError, json.JSONDecodeError):
    data = {}
pol = data.setdefault("policies", {})
if mode == "pac":
    pol["Proxy"] = {"Mode": "autoConfig", "AutoConfigURL": "file://" + pac, "Locked": False}
elif mode == "socks":
    pol["Proxy"] = {"Mode": "manual", "SOCKSProxy": "127.0.0.1:" + port, "SOCKSVersion": 5,
                    "UseProxyForDNS": True, "Passthrough": "localhost, 127.0.0.1, ::1", "Locked": True}
else:
    pol.pop("Proxy", None)
if pol:
    json.dump(data, open(path, "w"), indent=2)
elif os.path.exists(path):
    os.remove(path)
PY
}

# Chrome, Chromium, Brave, Edge, Vivaldi (installed now or later) read these files
chromium_proxy_policy() {   # socks | off
  local d
  for d in $CHROMIUM_POLICY_DIRS; do
    if [ "$1" = socks ]; then
      mkdir -p "$d"
      cat > "$d/astra-warp.json" <<EOF
{
  "ProxyMode": "fixed_servers",
  "ProxyServer": "socks5://127.0.0.1:${WARP_PORT}",
  "ProxyBypassList": "localhost;127.0.0.1;[::1]"
}
EOF
      chmod 644 "$d/astra-warp.json"
    else
      rm -f "$d/astra-warp.json"
    fi
  done
}

# Ubuntu's own proxy setting: browsers from App Center (snaps) and Flathub follow it
gnome_proxy_default() {   # socks | off
  if [ "$1" = socks ]; then
    cat > "$GNOME_PROXY_OVERRIDE" <<EOF
[org.gnome.system.proxy]
mode='manual'
ignore-hosts=['localhost', '127.0.0.0/8', '::1']

[org.gnome.system.proxy.socks]
host='127.0.0.1'
port=${WARP_PORT}
EOF
  else
    rm -f "$GNOME_PROXY_OVERRIDE"
  fi
  glib-compile-schemas /usr/share/glib-2.0/schemas/
}

warp_connect() {
  say "Installing Cloudflare WARP"
  if ! dpkg -s cloudflare-warp >/dev/null 2>&1; then
    curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg \
      | gpg --yes --dearmor --output /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg \
      || die "Couldn't download Cloudflare's key."
    echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] https://pkg.cloudflareclient.com/ ${CODENAME} main" \
      > /etc/apt/sources.list.d/cloudflare-client.list
    apt-get update -y
    apt-get install -y cloudflare-warp || die "WARP didn't install. Send Claude the lines above."
  fi
  # no WARP icon popping up on everyone's desktop
  rm -f /etc/xdg/autostart/com.cloudflare.WarpTaskbar.desktop
  systemctl enable --now warp-svc >/dev/null 2>&1 || true
  sleep 3

  say "Connecting WARP in proxy mode (the server's own traffic is NOT affected)"
  warp-cli --accept-tos registration new >/dev/null 2>&1 || true
  warp-cli --accept-tos mode proxy || die "Couldn't switch WARP to proxy mode."
  warp-cli --accept-tos proxy port "$WARP_PORT" >/dev/null
  warp-cli --accept-tos connect >/dev/null
  local ok=no
  for _ in $(seq 1 20); do
    if grep -q '^warp=on' <<<"$(curl -fsS -m 8 -x "socks5h://127.0.0.1:${WARP_PORT}" https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null || true)"; then
      ok=yes; break
    fi
    sleep 2
  done
  [ "$ok" = yes ] || die "WARP didn't connect. Run:  warp-cli --accept-tos status   and send Claude the result."
}

warp_youtube() {
  warp_connect
  cat > "$PAC_FILE" <<EOF
// Astra: send only YouTube through Cloudflare WARP; everything else goes direct.
function FindProxyForURL(url, host) {
  var yt = ["youtube.com", "youtu.be", "googlevideo.com", "ytimg.com", "ggpht.com",
            "youtube-nocookie.com", "youtubei.googleapis.com", "yt3.googleusercontent.com"];
  for (var i = 0; i < yt.length; i++) {
    if (host == yt[i] || dnsDomainIs(host, "." + yt[i])) {
      return "SOCKS5 127.0.0.1:${WARP_PORT}; DIRECT";
    }
  }
  return "DIRECT";
}
EOF
  chmod 644 "$PAC_FILE"
  firefox_proxy_policy pac
  chromium_proxy_policy off
  gnome_proxy_default off
  say "Only YouTube goes through Cloudflare WARP (in Firefox)"
  echo "Close Firefox completely on the desktop and open it again."
}

warp_browsers() {
  warp_connect
  rm -f "$PAC_FILE"
  firefox_proxy_policy socks
  chromium_proxy_policy socks
  gnome_proxy_default socks
  say "Every web browser on the desktops now goes through Cloudflare WARP"
  echo "That includes browsers installed later (from App Center or anywhere else)."
  echo "Close any open browsers on the desktops and open them again."
  echo "The server itself, its Terminal, Caddy, SSH and your apps are NOT affected."
}

warp_off() {
  firefox_proxy_policy off
  chromium_proxy_policy off
  gnome_proxy_default off
  rm -f "$PAC_FILE"
  if command -v warp-cli >/dev/null 2>&1; then
    warp-cli --accept-tos disconnect >/dev/null 2>&1 || true
  fi
  apt-get purge -y cloudflare-warp >/dev/null 2>&1 || true
  rm -f /etc/apt/sources.list.d/cloudflare-client.list /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg
  say "WARP is off and removed. Browsers go direct again."
  echo "Close any open browsers on the desktops and open them again."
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
  warp)
    case "${2:-}" in
      youtube)  warp_youtube ;;
      browsers) warp_browsers ;;
      off)      warp_off ;;
      *)        die "Usage: sudo bash $0 warp browsers   (or: warp youtube, warp off)" ;;
    esac
    ;;
  youtube)   # older names, still work
    case "${2:-}" in
      on)  warp_youtube ;;
      off) warp_off ;;
      *)   die "Usage: sudo bash $0 warp browsers   (or: warp youtube, warp off)" ;;
    esac
    ;;
  list)
    list_desktops
    ;;
  *)
    die "Unknown command '$cmd'. Use: install, add NAME, password NAME, rename OLD NEW, remove NAME, invite, warp browsers|youtube|off, list"
    ;;
esac
