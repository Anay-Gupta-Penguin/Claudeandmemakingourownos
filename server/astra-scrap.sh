#!/usr/bin/env bash
# =====================================================================
#  Astra Desktop: back up to the WD My Cloud, then remove from the server
#
#  1. Backs up everything Astra made to /mnt/mycloud (your WD):
#     everyone's desktop home folders, your desktop settings, the sign-in
#     screen and its accounts, all settings files, and your Caddyfile.
#  2. Checks the backup on the WD is complete and readable.
#  3. Only then removes Astra: desktops, sign-in screen, Ubuntu's desktop
#     apps, KasmVNC, WARP, the extra accounts, and the Caddy block.
#
#  Your other apps, docker, Caddy itself, DuckDNS, SSH and your own files
#  are not touched.
#
#  Run:  sudo bash astra-scrap.sh
# =====================================================================
set -euo pipefail

WD="${ASTRA_WD:-/mnt/mycloud}"
STATE_DIR=/etc/astra-desktop
APP_DIR=/opt/astra
CADDYFILE="${ASTRA_CADDYFILE:-/etc/caddy/Caddyfile}"
DOMAIN="${ASTRA_DOMAIN:-antgupta.duckdns.org}"
STAMP="$(date +%m%d-%H%M)"

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWarning: %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this with sudo:  sudo bash $0"
[ -d "$STATE_DIR" ] || [ -d "$APP_DIR" ] || die "Astra doesn't look installed here (no $STATE_DIR or $APP_DIR)."

OWNER="$(cat "$STATE_DIR/owner" 2>/dev/null || echo "${SUDO_USER:-ubuntu}")"
OWNER_HOME="$(getent passwd "$OWNER" | cut -d: -f6)"
shopt -s nullglob
USERS=()
for f in "$STATE_DIR"/*.env; do USERS+=("$(basename "$f" .env)"); done
OTHERS=()
for u in "${USERS[@]}"; do [ "$u" = "$OWNER" ] || OTHERS+=("$u"); done

# ---------- 1. find the WD and the backup folder ----------
say "Checking your WD My Cloud at $WD"
ls "$WD" >/dev/null 2>&1 || die "Can't open $WD. Is the WD on and connected? (Your Immich backup uses the same drive.)"
probe="$WD/.astra-write-test-$$"
if ! echo ok > "$probe" 2>/dev/null; then die "Can't write to $WD."; fi
rm -f "$probe"

# Use an existing backups folder on the WD if there's exactly one; otherwise make one.
mapfile -t found < <(find "$WD" -mindepth 1 -maxdepth 1 -type d -iname '*backup*' 2>/dev/null | sort)
if [ "${#found[@]}" -eq 1 ]; then
  BACKUP_ROOT="${found[0]}"
else
  BACKUP_ROOT="$WD/server-backups"
fi
DEST="$BACKUP_ROOT/astra-removed-$STAMP"

# ---------- show the plan and ask ----------
echo
echo "This will:"
echo "  1. Back up Astra to:  $DEST"
echo "       - desktop files of: ${USERS[*]:-nobody}"
echo "       - the sign-in screen, its accounts, and all Astra settings"
echo "       - a copy of your Caddyfile"
echo "  2. Check the backup is complete."
echo "  3. Then remove from the server:"
echo "       - every Astra desktop and the sign-in screen"
if [ "${#OTHERS[@]}" -gt 0 ]; then
echo "       - these Linux accounts and their files (they're in the backup): ${OTHERS[*]}"
fi
echo "       - Ubuntu's desktop apps, KasmVNC, Firefox, App Center, WARP"
echo "       - the desktop.${DOMAIN} block in your Caddyfile"
echo "  Not touched: your other apps, docker, Caddy, DuckDNS, SSH, and your own files"
echo "  (only your .vnc folder and astra-setup.sh leave your home folder)."
echo
if [ "${ASTRA_YES:-}" != "1" ]; then
  read -rp "Type  scrap  to go ahead: " answer
  [ "$answer" = "scrap" ] || die "Stopped. Nothing was changed."
fi

# ---------- 2. back up ----------
mkdir -p "$DEST"
STAGE="$(mktemp -d /tmp/astra-scrap.XXXXXX)"
trap 'rm -rf "$STAGE"' EXIT

say "Collecting Astra's settings"
mkdir -p "$STAGE/system" "$STAGE/owner-$OWNER"
for p in "$STATE_DIR" "$APP_DIR" \
         /etc/systemd/system/astra-desktop@.service /etc/systemd/system/astra-portal.service \
         /usr/share/gnome-session/sessions/astra.session /usr/lib/systemd/user/gnome-session@astra.target.d \
         /usr/share/glib-2.0/schemas/90_astra.gschema.override /usr/share/glib-2.0/schemas/91_astra-proxy.gschema.override \
         /etc/polkit-1/rules.d/45-astra.rules /etc/firefox/policies /etc/apt/preferences.d/mozilla-firefox \
         /etc/chromium/policies/managed/astra-warp.json /etc/opt/chrome/policies/managed/astra-warp.json; do
  [ -e "$p" ] && cp -a --parents "$p" "$STAGE/system/"
done
[ -f "$CADDYFILE" ] && cp -a "$CADDYFILE" "$STAGE/Caddyfile.before-astra-removal-$STAMP"
for p in .vnc .kasmpasswd astra-setup.sh; do
  [ -e "$OWNER_HOME/$p" ] && cp -a "$OWNER_HOME/$p" "$STAGE/owner-$OWNER/"
done
dpkg-query -W -f='${Package}\t${Version}\n' > "$STAGE/installed-packages.txt" 2>/dev/null || true

cat > "$STAGE/RESTORE.txt" <<EOF
Astra Desktop backup, made $(date)
Server: $(hostname)    Owner account: $OWNER
People: ${USERS[*]:-none}

What's here
  astra-system.tar.gz      Astra's settings, sign-in accounts, config files
  homes/NAME.tar.gz        each extra person's whole home folder
  owner-$OWNER.tar.gz      your .vnc folder and astra-setup.sh
  Caddyfile.before-astra-removal-$STAMP   your Caddyfile before the desktop block was removed
  installed-packages.txt   everything installed on the server at backup time
  SHA256SUMS               checksums (check with:  sha256sum -c SHA256SUMS)

To bring Astra back
  1. curl -fsSL https://raw.githubusercontent.com/Anay-Gupta-Penguin/Claudeandmemakingourownos/main/server/astra-desktop-setup.sh -o astra-setup.sh
     sudo bash astra-setup.sh            (choose your PIN and invite code again)
  2. Put the desktop block back in your Caddyfile (see the saved copy) and reload Caddy.
  3. Each person:  sudo bash astra-setup.sh add NAME   (choose their PIN)
     then their files:  sudo tar -xzf homes/NAME.tar.gz -C /home && sudo chown -R NAME:NAME /home/NAME
     then:  sudo systemctl restart astra-desktop@NAME
  Don't copy astra-system.tar.gz back over a new install: it's only a record of
  the old settings, and its desktop passwords won't match the new desktops.
EOF

say "Packing it up"
tar -czf "$STAGE/astra-system.tar.gz" -C "$STAGE/system" .
tar -czf "$STAGE/owner-$OWNER.tar.gz" -C "$STAGE" "owner-$OWNER"
mkdir -p "$STAGE/homes"
for u in "${OTHERS[@]}"; do
  h="$(getent passwd "$u" | cut -d: -f6 || true)"
  if [ -n "$h" ] && [ -d "$h" ]; then
    echo "  - $u"
    tar -czf "$STAGE/homes/$u.tar.gz" --numeric-owner --exclude="$(basename "$h")/.cache" \
      -C "$(dirname "$h")" "$(basename "$h")"
  fi
done
rm -rf "$STAGE/system" "$STAGE/owner-$OWNER"
( cd "$STAGE" && find . -type f ! -name SHA256SUMS -printf '%P\n' | sort | xargs -d '\n' sha256sum > SHA256SUMS )

say "Copying to the WD"
cp -R "$STAGE"/. "$DEST"/
sync

say "Checking the backup on the WD"
( cd "$DEST" && sha256sum --quiet -c SHA256SUMS ) || die "The copy on the WD doesn't match. Nothing was removed. Check the WD and run this again."
for t in "$DEST"/*.tar.gz "$DEST"/homes/*.tar.gz; do
  tar -tzf "$t" >/dev/null || die "$(basename "$t") on the WD can't be read. Nothing was removed."
done
echo "Backup is complete and readable: $DEST"
du -sh "$DEST" 2>/dev/null | awk '{print "Size: " $1}'

# like Nova: a copy of the Caddyfile next to the other server backups
if [ -d "$OWNER_HOME/nova-backups" ] && [ -f "$CADDYFILE" ]; then
  cp -a "$CADDYFILE" "$OWNER_HOME/nova-backups/Caddyfile.before-astra-removal-$STAMP"
fi

# ---------- 3. remove ----------
say "Stopping the desktops and the sign-in screen"
for u in "${USERS[@]}"; do
  systemctl disable --now "astra-desktop@$u" >/dev/null 2>&1 || true
done
systemctl disable --now astra-portal >/dev/null 2>&1 || true
rm -f /etc/systemd/system/astra-desktop@.service /etc/systemd/system/astra-portal.service
systemctl daemon-reload 2>/dev/null || true
systemctl reset-failed 2>/dev/null || true

say "Taking the desktop out of Caddy"
if [ -f "$CADDYFILE" ] && grep -q "desktop\.${DOMAIN//./\\.}" "$CADDYFILE"; then
  python3 - "$CADDYFILE" "desktop.$DOMAIN" <<'PY'
import sys, re
path, host = sys.argv[1], sys.argv[2]
text = open(path).read()
m = re.search(r'(?m)^[ \t]*' + re.escape(host) + r'[^\n{]*\{', text)
if not m:
    sys.exit(0)
depth, i = 0, m.end() - 1
while i < len(text):
    if text[i] == '{': depth += 1
    elif text[i] == '}':
        depth -= 1
        if depth == 0: break
    i += 1
end = i + 1
while end < len(text) and text[end] in ' \t': end += 1
if end < len(text) and text[end] == '\n': end += 1
new = text[:m.start()] + text[end:]
new = re.sub(r'\n{3,}', '\n\n', new)
open(path, 'w').write(new)
PY
  if command -v caddy >/dev/null 2>&1 && ! caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1; then
    cp -a "$DEST/Caddyfile.before-astra-removal-$STAMP" "$CADDYFILE"
    warn "Caddy didn't accept the edited Caddyfile, so I put the original back."
    warn "Remove the desktop.${DOMAIN} block yourself, then: sudo systemctl reload caddy"
  else
    systemctl reload caddy 2>/dev/null || warn "Reload Caddy yourself:  sudo systemctl reload caddy"
    echo "Removed the desktop.${DOMAIN} block."
  fi
else
  echo "No desktop.${DOMAIN} block found (or Caddy runs in Docker). If it's there, remove it yourself."
fi

say "Turning WARP off"
if command -v warp-cli >/dev/null 2>&1; then warp-cli --accept-tos disconnect >/dev/null 2>&1 || true; fi
apt-get purge -y cloudflare-warp >/dev/null 2>&1 || true
rm -f /etc/apt/sources.list.d/cloudflare-client.list /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg
for d in /etc/chromium/policies/managed /etc/chromium-browser/policies/managed /etc/opt/chrome/policies/managed \
         /etc/brave/policies/managed /etc/opt/edge/policies/managed /etc/vivaldi/policies/managed; do
  rm -f "$d/astra-warp.json"
done
rm -rf /etc/firefox/policies

if [ "${#OTHERS[@]}" -gt 0 ]; then
  say "Removing the extra accounts (their files are in the backup)"
  for u in "${OTHERS[@]}"; do
    if id "$u" >/dev/null 2>&1; then
      loginctl disable-linger "$u" >/dev/null 2>&1 || true
      loginctl terminate-user "$u" >/dev/null 2>&1 || true
      pkill -KILL -u "$u" >/dev/null 2>&1 || true
      sleep 1
      deluser --remove-home "$u" >/dev/null 2>&1 || userdel -r "$u" >/dev/null 2>&1 || warn "Couldn't remove $u"
      echo "  - $u removed"
    fi
  done
fi

say "Removing Ubuntu's desktop apps, KasmVNC and Firefox (a few minutes)"
export DEBIAN_FRONTEND=noninteractive
if command -v snap >/dev/null 2>&1; then snap remove --purge snap-store >/dev/null 2>&1 || true; fi
for pkg in kasmvncserver firefox ubuntu-session gnome-shell gnome-session ubuntu-settings \
           yaru-theme-gtk yaru-theme-icon yaru-theme-gnome-shell yaru-theme-sound \
           gnome-shell-extension-ubuntu-dock gnome-shell-extension-desktop-icons-ng gnome-shell-extension-appindicator \
           ubuntu-wallpapers nautilus gnome-terminal gnome-control-center gnome-text-editor eog evince \
           gnome-calculator gnome-system-monitor file-roller gnome-keyring xdg-desktop-portal-gnome \
           xdg-user-dirs-gtk gnome-characters gnome-font-viewer gnome-logs baobab gnome-disk-utility yelp \
           ubuntu-docs fonts-ubuntu fonts-noto-color-emoji dbus-x11 libavcodec-extra gstreamer1.0-libav \
           gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly; do
  if dpkg -s "$pkg" >/dev/null 2>&1; then
    apt-get purge -y "$pkg" >/dev/null 2>&1 || warn "Couldn't remove $pkg"
  fi
done
apt-get autoremove -y --purge >/dev/null 2>&1 || true
add-apt-repository -y --remove ppa:mozillateam/ppa >/dev/null 2>&1 || true
rm -f /etc/apt/preferences.d/mozilla-firefox

say "Removing Astra's settings files"
rm -rf "$STATE_DIR" "$APP_DIR" \
       /usr/share/gnome-session/sessions/astra.session /usr/lib/systemd/user/gnome-session@astra.target.d \
       /usr/share/glib-2.0/schemas/90_astra.gschema.override /usr/share/glib-2.0/schemas/91_astra-proxy.gschema.override \
       /etc/polkit-1/rules.d/45-astra.rules
command -v glib-compile-schemas >/dev/null 2>&1 && glib-compile-schemas /usr/share/glib-2.0/schemas/ 2>/dev/null || true
rm -rf "${OWNER_HOME:?}/.vnc" "$OWNER_HOME/.kasmpasswd" "$OWNER_HOME/astra-setup.sh"

say "Done. Astra is off the server."
echo "Backup on your WD:  $DEST"
echo "How to bring it back is in RESTORE.txt in that folder."
