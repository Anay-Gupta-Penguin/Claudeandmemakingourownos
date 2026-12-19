#!/usr/bin/env bash
# =====================================================================
#  Astra Desktop for an Ubuntu server
#  A full Ubuntu desktop (XFCE) you open in a browser tab, via KasmVNC.
#
#  Run on the server:   sudo bash astra-desktop-setup.sh
#
#  - Installs the XFCE desktop, Firefox, LibreOffice and everyday apps
#  - Installs KasmVNC and runs it as a service, listening ONLY on
#    127.0.0.1:8444, so it is reachable only through your Caddy (HTTPS)
#  - Protects it with a username and password
#  - Sets the Astra wallpaper
#
#  Safe to run again: it skips or refreshes what is already there.
# =====================================================================
set -euo pipefail

PORT="${ASTRA_PORT:-8444}"
DISPLAY_NUM="${ASTRA_DISPLAY:-1}"
WALLPAPER_URL="https://raw.githubusercontent.com/Anay-Gupta-Penguin/webvm/main/assets/astra_bg.png"
KASM_FALLBACK_VERSION="1.5.2"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWarning: %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this with sudo:  sudo bash $0"

# ---------- which user gets the desktop ----------
DESK_USER="${ASTRA_USER:-${SUDO_USER:-ubuntu}}"
[ "$DESK_USER" != "root" ] || die "Run it with sudo from your normal account (e.g. ubuntu), not as root directly."
id "$DESK_USER" >/dev/null 2>&1 || die "User '$DESK_USER' doesn't exist."
DESK_HOME="$(getent passwd "$DESK_USER" | cut -d: -f6)"

# ---------- system checks ----------
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || warn "This script is made for Ubuntu; you're on ${PRETTY_NAME:-unknown}."
CODENAME="${VERSION_CODENAME:-$(lsb_release -cs 2>/dev/null || true)}"
ARCH="$(dpkg --print-architecture)"
say "Ubuntu ${VERSION_ID:-?} (${CODENAME}), ${ARCH}. Desktop user: ${DESK_USER}"

if grep -q "127.0.0.1:${PORT} \|0.0.0.0:${PORT} \|\*:${PORT} " <<<"$(ss -ltn 2>/dev/null)"; then
  if ! systemctl is-active --quiet astra-desktop 2>/dev/null; then
    die "Something else is already using port ${PORT}. Run again with a free port, e.g.:  sudo ASTRA_PORT=8445 bash $0"
  fi
fi

# ---------- password ----------
if [ -n "${ASTRA_PASSWORD:-}" ]; then
  PASS="$ASTRA_PASSWORD"
else
  echo
  echo "Choose the password for the desktop web page (at least 8 characters)."
  echo "You'll sign in with username '${DESK_USER}' and this password."
  while true; do
    read -rsp "Password: " PASS; echo
    read -rsp "Type it again: " PASS2; echo
    if [ "${#PASS}" -lt 8 ]; then echo "Too short, try again."; continue; fi
    if [ "$PASS" != "$PASS2" ]; then echo "They don't match, try again."; continue; fi
    break
  done
fi

# ---------- packages ----------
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

# A display manager would try to start a screen on the server's console; it isn't needed.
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

# ---------- KasmVNC ----------
if ! command -v kasmvncpasswd >/dev/null 2>&1 && ! dpkg -s kasmvncserver >/dev/null 2>&1; then
  say "Installing KasmVNC (the part that shows the desktop in a browser)"
  DEB_URL="$(curl -fsSL https://api.github.com/repos/kasmtech/KasmVNC/releases/latest 2>/dev/null \
    | grep -o "https://[^\"]*kasmvncserver_${CODENAME}_[^\"]*_${ARCH}\.deb" | head -n1 || true)"
  if [ -z "$DEB_URL" ]; then
    DEB_URL="https://github.com/kasmtech/KasmVNC/releases/download/v${KASM_FALLBACK_VERSION}/kasmvncserver_${CODENAME}_${KASM_FALLBACK_VERSION}_${ARCH}.deb"
  fi
  echo "Downloading ${DEB_URL}"
  TMP_DEB="$(mktemp --suffix=.deb)"
  curl -fL --retry 3 -o "$TMP_DEB" "$DEB_URL" || die "Couldn't download KasmVNC for ${CODENAME}/${ARCH}. Check https://github.com/kasmtech/KasmVNC/releases for a file named kasmvncserver_${CODENAME}_..._${ARCH}.deb"
  chmod 644 "$TMP_DEB"
  apt-get install -y "$TMP_DEB"
  rm -f "$TMP_DEB"
else
  say "KasmVNC is already installed"
fi
usermod -aG ssl-cert "$DESK_USER"

PASSWD_TOOL="$(command -v kasmvncpasswd || command -v vncpasswd || true)"
[ -n "$PASSWD_TOOL" ] || die "KasmVNC's password tool wasn't found after installing."
VNCSERVER="$(command -v kasmvncserver || command -v vncserver || true)"
[ -n "$VNCSERVER" ] || die "KasmVNC's server command wasn't found after installing."

# ---------- desktop user's settings ----------
say "Configuring the desktop for ${DESK_USER}"
as_user() { sudo -u "$DESK_USER" -H "$@"; }
as_user mkdir -p "$DESK_HOME/.vnc" "$DESK_HOME/.config/autostart" "$DESK_HOME/.local/bin"

cat > "$DESK_HOME/.vnc/kasmvnc.yaml" <<EOF
# Astra Desktop: KasmVNC only listens on this computer; Caddy provides HTTPS.
network:
  protocol: http
  interface: 127.0.0.1
  websocket_port: ${PORT}
  ssl:
    require_ssl: false
desktop:
  resolution:
    width: 1600
    height: 900
  allow_resize: true
EOF

cat > "$DESK_HOME/.vnc/xstartup" <<'EOF'
#!/bin/sh
unset SESSION_MANAGER
unset DBUS_SESSION_BUS_ADDRESS
export XDG_CURRENT_DESKTOP=XFCE
exec dbus-launch --exit-with-session startxfce4
EOF
chmod 755 "$DESK_HOME/.vnc/xstartup"
# tells KasmVNC not to ask which desktop to use
touch "$DESK_HOME/.vnc/.de-was-selected"

# sign-in for the web page (if KasmVNC asks for the password again, type the same one)
printf '%s\n%s\n' "$PASS" "$PASS" | as_user "$PASSWD_TOOL" -u "$DESK_USER" -w -r >/dev/null \
  || die "Couldn't set the desktop password. Run this as ${DESK_USER} to set it by hand:  ${PASSWD_TOOL} -u ${DESK_USER} -w -r"
unset PASS PASS2

# start with the normal XFCE panel instead of asking on first sign-in
PANEL_CFG="$DESK_HOME/.config/xfce4/xfconf/xfce-perchannel-xml/xfce4-panel.xml"
if [ ! -f "$PANEL_CFG" ] && [ -f /etc/xdg/xfce4/panel/default.xml ]; then
  as_user mkdir -p "$(dirname "$PANEL_CFG")"
  cp /etc/xdg/xfce4/panel/default.xml "$PANEL_CFG"
fi

# ---------- Astra look ----------
mkdir -p /usr/share/backgrounds
if curl -fsSL --retry 2 -o /usr/share/backgrounds/astra.png "$WALLPAPER_URL"; then
  cat > "$DESK_HOME/.local/bin/astra-look" <<'EOF'
#!/bin/sh
# Applies the Astra wallpaper and theme once the desktop is up.
for i in $(seq 1 30); do
  xfconf-query -c xfce4-desktop -l >/dev/null 2>&1 && break
  sleep 1
done
for p in $(xfconf-query -c xfce4-desktop -l 2>/dev/null | grep 'last-image$'); do
  xfconf-query -c xfce4-desktop -p "$p" -s /usr/share/backgrounds/astra.png
done
for p in $(xfconf-query -c xfce4-desktop -l 2>/dev/null | grep 'image-style$'); do
  xfconf-query -c xfce4-desktop -p "$p" -s 5
done
xfconf-query -c xsettings -p /Net/ThemeName -s Greybird-dark 2>/dev/null || true
xfconf-query -c xsettings -p /Net/IconThemeName -s elementary-Xfce-dark 2>/dev/null || true
xfconf-query -c xfwm4 -p /general/theme -s Greybird-dark 2>/dev/null || true
EOF
  chmod 755 "$DESK_HOME/.local/bin/astra-look"
  cat > "$DESK_HOME/.config/autostart/astra-look.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Astra look
Exec=${DESK_HOME}/.local/bin/astra-look
X-GNOME-Autostart-enabled=true
NoDisplay=true
EOF
else
  warn "Couldn't download the Astra wallpaper; the desktop will use the default one."
fi
chown -R "$DESK_USER:$DESK_USER" "$DESK_HOME/.vnc" "$DESK_HOME/.config" "$DESK_HOME/.local"

# ---------- run it as a service ----------
say "Starting the desktop service"
cat > /etc/systemd/system/astra-desktop.service <<EOF
[Unit]
Description=Astra Desktop (KasmVNC on display :${DISPLAY_NUM})
After=network-online.target
Wants=network-online.target

[Service]
Type=forking
User=${DESK_USER}
Group=${DESK_USER}
WorkingDirectory=${DESK_HOME}
Environment=HOME=${DESK_HOME}
ExecStartPre=-${VNCSERVER} -kill :${DISPLAY_NUM}
ExecStart=${VNCSERVER} :${DISPLAY_NUM}
ExecStop=${VNCSERVER} -kill :${DISPLAY_NUM}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable astra-desktop >/dev/null
systemctl restart astra-desktop

listening() { grep -q "127.0.0.1:${PORT} " <<<"$(ss -ltn)"; }
for _ in $(seq 1 20); do
  if listening; then break; fi
  sleep 1
done
if listening; then
  say "Done! The desktop is running on 127.0.0.1:${PORT}"
else
  warn "The desktop service didn't start listening yet. See what happened with:"
  echo "    sudo systemctl status astra-desktop"
  echo "    sudo journalctl -u astra-desktop -n 50"
  echo "    cat ${DESK_HOME}/.vnc/*.log"
fi

cat <<EOF

Next: add this to your Caddyfile (usually /etc/caddy/Caddyfile), then run
    sudo systemctl reload caddy

    desktop.antgupta.duckdns.org {
        reverse_proxy 127.0.0.1:${PORT}
    }

Then open https://desktop.antgupta.duckdns.org and sign in with:
    username: ${DESK_USER}
    password: the one you just chose

Useful commands:
    sudo systemctl restart astra-desktop    restart the desktop
    sudo systemctl status astra-desktop     check it's running
    ${PASSWD_TOOL} -u ${DESK_USER} -w -r     change the web password (run as ${DESK_USER})
EOF
