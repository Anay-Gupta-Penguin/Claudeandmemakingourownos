#!/usr/bin/env python3
"""
Astra sign-in portal.

A Windows-style sign-in screen in front of everyone's KasmVNC desktop.
After someone signs in, this portal forwards their browser to their own
desktop (HTTP and WebSocket), adding that desktop's private password itself,
so nobody ever sees a browser password popup.

Runs on 127.0.0.1:8440 behind Caddy. Managed by astra-desktop-setup.sh.

Command line (used by the setup script):
    portal.py serve
    portal.py set-pin NAME DISPLAY_NAME      (PIN read from env ASTRA_PIN)
    portal.py remove NAME
    portal.py set-invite                      (code read from env ASTRA_INVITE; empty = off)
"""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import time
from pathlib import Path

STATE = Path(os.environ.get("ASTRA_STATE", "/etc/astra-desktop"))
USERS_FILE = STATE / "portal-users.json"
INVITE_FILE = STATE / "invite.json"
SECRETS = STATE / "secrets"
SETUP_SCRIPT = Path(os.environ.get("ASTRA_SETUP", "/opt/astra/astra-desktop-setup.sh"))
LISTEN_PORT = int(os.environ.get("ASTRA_PORTAL_PORT", "8440"))
COOKIE = "astra_session"
SESSION_HOURS = 12
NAME_RE = re.compile(r"^[a-z][a-z0-9_-]{1,30}$")
COLORS = ["#19b3a6", "#5b6cf0", "#e8456b", "#f59e0b", "#8b5cf6", "#0ea5e9", "#22a06b", "#e5484d"]


# ---------------------------------------------------------------- storage
def _load(path, default):
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _save(path, data):
    STATE.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2))
    os.chmod(tmp, 0o600)
    tmp.replace(path)


def load_users():
    return _load(USERS_FILE, {})


def hash_secret(secret, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(secret.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1, dklen=32).hex()
    return f"scrypt${salt}${digest}"


def check_secret(secret, stored):
    try:
        _, salt, digest = stored.split("$")
    except ValueError:
        return False
    return hmac.compare_digest(hash_secret(secret, salt).split("$")[2], digest)


def find_user(users, name):
    """Sign-in name for a sign-in name or a Linux account name."""
    if name in users:
        return name
    for key, u in users.items():
        if u.get("account") == name:
            return key
    return None


def account_of(users, key):
    return users.get(key, {}).get("account", key)


def desktop_port(name):
    env = STATE / f"{name}.env"
    try:
        for line in env.read_text().splitlines():
            if line.startswith("PORT="):
                return int(line.split("=", 1)[1])
    except FileNotFoundError:
        pass
    return None


def desktop_auth(name):
    try:
        pw = (SECRETS / name).read_text().strip()
    except FileNotFoundError:
        return None
    return "Basic " + base64.b64encode(f"{name}:{pw}".encode()).decode()


# ---------------------------------------------------------------- CLI
def cli():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "serve"
    if cmd == "serve":
        serve()
    elif cmd == "set-pin":
        # set-pin ACCOUNT [DISPLAY_NAME]   (an empty or missing name keeps the current one)
        account = sys.argv[2]
        display = sys.argv[3] if len(sys.argv) > 3 else ""
        pin = os.environ.get("ASTRA_PIN", "")
        if not NAME_RE.match(account) or len(pin) < 4:
            sys.exit("set-pin: bad name or PIN shorter than 4 characters")
        users = load_users()
        key = find_user(users, account) or account
        u = users.get(key, {"color": COLORS[len(users) % len(COLORS)], "created": int(time.time())})
        u["display"] = (display or u.get("display") or key)[:40]
        u["pin"] = hash_secret(pin)
        if key != account:
            u["account"] = account
        users[key] = u
        _save(USERS_FILE, users)
    elif cmd == "has":
        sys.exit(0 if find_user(load_users(), sys.argv[2]) else 1)
    elif cmd == "account-of":
        users = load_users()
        key = find_user(users, sys.argv[2])
        if not key:
            sys.exit(1)
        print(account_of(users, key))
    elif cmd == "info":
        users = load_users()
        for key, u in users.items():
            print(f"{key}\t{account_of(users, key)}\t{u.get('display', key)}")
    elif cmd == "rename":
        # rename OLD NEW [DISPLAY_NAME]: changes the sign-in name only
        old, new = sys.argv[2], sys.argv[3].strip().lower()
        display = sys.argv[4] if len(sys.argv) > 4 else ""
        users = load_users()
        key = find_user(users, old)
        if not key:
            sys.exit(f"'{old}' isn't on the sign-in screen.")
        if not NAME_RE.match(new):
            sys.exit("New names use 2-31 lowercase letters, numbers, - or _, starting with a letter.")
        other = find_user(users, new)
        if other and other != key:
            sys.exit(f"'{new}' is already taken.")
        try:
            import pwd
            pwd.getpwnam(new)
            if new != account_of(users, key):
                sys.exit(f"'{new}' is already taken by another account on this server.")
        except KeyError:
            pass
        u = users.pop(key)
        u["account"] = account_of({key: u}, key)
        if u["account"] == new:
            u.pop("account")
        if display:
            u["display"] = display[:40]
        elif u.get("display") in (key, None):
            u["display"] = new
        users[new] = u
        _save(USERS_FILE, users)
    elif cmd == "remove":
        users = load_users()
        key = find_user(users, sys.argv[2])
        if key:
            users.pop(key)
            _save(USERS_FILE, users)
    elif cmd == "set-invite":
        code = os.environ.get("ASTRA_INVITE", "").strip()
        _save(INVITE_FILE, {"code": hash_secret(code)} if code else {})
    else:
        sys.exit(f"unknown command {cmd}")


# ---------------------------------------------------------------- web server
def serve():
    from aiohttp import web, ClientSession, ClientTimeout, WSMsgType, ClientConnectionError

    sessions = {}          # token -> (name, expires)
    failures = {}          # key -> [count, until]
    creating = {}          # name -> "running" | "done" | "error: ..."

    def session_user(request):
        tok = request.cookies.get(COOKIE)
        if not tok or tok not in sessions:
            return None
        name, exp = sessions[tok]
        if exp < time.time() or name not in load_users():
            sessions.pop(tok, None)
            return None
        return name

    def limited(key):
        c = failures.get(key)
        return bool(c and c[0] >= 5 and c[1] > time.time())

    def failed(key):
        c = failures.setdefault(key, [0, 0])
        c[0] += 1
        if c[0] >= 5:
            c[1] = time.time() + 300

    def start_session(resp, name):
        tok = secrets.token_urlsafe(32)
        sessions[tok] = (name, time.time() + SESSION_HOURS * 3600)
        resp.set_cookie(COOKIE, tok, max_age=SESSION_HOURS * 3600, httponly=True, secure=True, samesite="Lax", path="/")

    # ---------- pages ----------
    async def login_page(request):
        invites = bool(_load(INVITE_FILE, {}).get("code"))
        html = LOGIN_HTML.replace("__INVITES__", "true" if invites else "false")
        return web.Response(text=html, content_type="text/html", headers={"Cache-Control": "no-store"})

    async def api_login(request):
        data = await request.json()
        name = str(data.get("user", "")).strip().lower()
        pin = str(data.get("pin", ""))
        ip = request.headers.get("X-Forwarded-For", request.remote or "").split(",")[0].strip()
        if limited(name) or limited(ip):
            return web.json_response({"ok": False, "error": "Too many tries. Wait 5 minutes and try again."}, status=429)
        users = load_users()
        name = find_user(users, name) or name
        u = users.get(name)
        if not u or not check_secret(pin, u.get("pin", "")):
            failed(name)
            failed(ip)
            await asyncio.sleep(0.6)
            return web.json_response({"ok": False, "error": "That PIN or password isn't right."}, status=401)
        failures.pop(name, None)
        if not desktop_port(account_of(users, name)):
            return web.json_response({"ok": False, "error": "This account's desktop isn't set up. Ask the owner to run: astra-setup.sh password " + name}, status=500)
        resp = web.json_response({"ok": True, "user": name, "display": u.get("display", name), "color": u.get("color")})
        start_session(resp, name)
        return resp

    async def api_create(request):
        data = await request.json()
        name = str(data.get("user", "")).strip().lower()
        display = str(data.get("display", "")).strip()[:40] or name
        pin = str(data.get("pin", ""))
        code = str(data.get("invite", ""))
        ip = request.headers.get("X-Forwarded-For", request.remote or "").split(",")[0].strip()
        inv = _load(INVITE_FILE, {}).get("code")
        if not inv:
            return web.json_response({"ok": False, "error": "Creating accounts is turned off on this computer."}, status=403)
        if limited("invite:" + ip):
            return web.json_response({"ok": False, "error": "Too many tries. Wait 5 minutes and try again."}, status=429)
        if not check_secret(code, inv):
            failed("invite:" + ip)
            await asyncio.sleep(0.6)
            return web.json_response({"ok": False, "error": "That invite code isn't right."}, status=403)
        if not NAME_RE.match(name):
            return web.json_response({"ok": False, "error": "Usernames use 2-31 lowercase letters, numbers, - or _, starting with a letter."}, status=400)
        if len(pin) < 4:
            return web.json_response({"ok": False, "error": "Use a PIN or password with at least 4 characters."}, status=400)
        if find_user(load_users(), name) or name in creating:
            return web.json_response({"ok": False, "error": "That username is taken."}, status=409)
        try:
            import pwd
            pwd.getpwnam(name)
            return web.json_response({"ok": False, "error": "That username is taken."}, status=409)
        except KeyError:
            pass
        creating[name] = "running"

        async def run():
            env = dict(os.environ, ASTRA_PIN=pin, ASTRA_DISPLAY_NAME=display, ASTRA_NONINTERACTIVE="1")
            proc = await asyncio.create_subprocess_exec(
                "bash", str(SETUP_SCRIPT), "add", name,
                env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
            out, _ = await proc.communicate()
            if proc.returncode == 0 and name in load_users():
                creating[name] = "done"
            else:
                tail = out.decode(errors="replace").strip().splitlines()[-3:]
                creating[name] = "error: " + " ".join(tail)[-300:]
        asyncio.create_task(run())
        return web.json_response({"ok": True})

    async def api_create_status(request):
        name = request.query.get("user", "")
        state = creating.get(name)
        if state is None:
            return web.json_response({"state": "unknown"})
        if state.startswith("error"):
            creating.pop(name, None)
            return web.json_response({"state": "error", "error": state[7:] or "Setting up the account failed."})
        return web.json_response({"state": state})

    async def logout(request):
        tok = request.cookies.get(COOKIE)
        sessions.pop(tok, None)
        resp = web.HTTPFound("/astra/login")
        resp.del_cookie(COOKIE, path="/")
        raise resp

    # ---------- forwarding to the signed-in person's desktop ----------
    HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers",
           "transfer-encoding", "upgrade", "host", "authorization", "cookie", "content-length", "accept-encoding"}
    client = None

    async def get_client():
        nonlocal client
        if client is None:
            client = ClientSession(timeout=ClientTimeout(total=None, sock_connect=10), auto_decompress=False)
        return client

    async def forward(request):
        name = session_user(request)
        if not name:
            if request.path in ("/", "/index.html", "/vnc.html"):
                raise web.HTTPFound("/astra/login")
            raise web.HTTPUnauthorized(text="Sign in at /astra/login")
        account = account_of(load_users(), name)
        port, auth = desktop_port(account), desktop_auth(account)
        if not port or not auth:
            raise web.HTTPServiceUnavailable(text="This desktop isn't set up yet.")
        upstream = f"http://127.0.0.1:{port}{request.rel_url}"
        headers = {k: v for k, v in request.headers.items() if k.lower() not in HOP}
        headers["Authorization"] = auth

        if request.headers.get("Upgrade", "").lower() == "websocket":
            protocols = [p.strip() for p in request.headers.get("Sec-WebSocket-Protocol", "").split(",") if p.strip()]
            ws_out = web.WebSocketResponse(protocols=protocols, max_msg_size=0, autoping=True)
            await ws_out.prepare(request)
            sess = await get_client()
            # KasmVNC refuses WebSockets without an Origin header.
            origin = f"http://127.0.0.1:{port}"
            ws_headers = {"Authorization": auth, "Sec-WebSocket-Origin": origin}
            if request.headers.get("User-Agent"):
                ws_headers["User-Agent"] = request.headers["User-Agent"]
            try:
                async with sess.ws_connect(f"ws://127.0.0.1:{port}{request.rel_url}", headers=ws_headers,
                                           protocols=protocols, max_msg_size=0, autoping=True,
                                           compress=0, origin=origin) as ws_in:
                    async def pump(src, dst):
                        async for msg in src:
                            if msg.type == WSMsgType.BINARY:
                                await dst.send_bytes(msg.data)
                            elif msg.type == WSMsgType.TEXT:
                                await dst.send_str(msg.data)
                            elif msg.type in (WSMsgType.CLOSE, WSMsgType.CLOSING, WSMsgType.CLOSED, WSMsgType.ERROR):
                                break
                    t1 = asyncio.create_task(pump(ws_out, ws_in))
                    t2 = asyncio.create_task(pump(ws_in, ws_out))
                    await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)
                    for t in (t1, t2):
                        t.cancel()
            except ClientConnectionError:
                pass
            await ws_out.close()
            return ws_out

        sess = await get_client()
        body = await request.read()
        try:
            async with sess.request(request.method, upstream, headers=headers, data=body or None,
                                    allow_redirects=False) as up:
                out_headers = {k: v for k, v in up.headers.items()
                               if k.lower() not in HOP and k.lower() != "content-encoding" and k.lower() != "www-authenticate"}
                data = await up.read()
                if "content-encoding" in {k.lower() for k in up.headers}:
                    out_headers["Content-Encoding"] = up.headers["Content-Encoding"]
                elif up.headers.get("Content-Type", "").startswith("text/html") and request.path in ("/", "/index.html", "/vnc.html"):
                    data = data.replace(b"</body>", (SIGNOUT_SNIPPET + TOUCH_SNIPPET).encode() + b"</body>", 1)
                    data = re.sub(rb"<head[^>]*>", lambda m: m.group(0) + STORAGE_SHIM.encode(), data, count=1)
                return web.Response(body=data, status=up.status, headers=out_headers)
        except ClientConnectionError:
            raise web.HTTPServiceUnavailable(text="Your desktop is starting up. Reload in a few seconds.")

    async def root(request):
        if not session_user(request):
            raise web.HTTPFound("/astra/login")
        return await forward(request)

    app = web.Application(client_max_size=64 * 1024 * 1024)
    app.router.add_get("/astra/login", login_page)
    app.router.add_post("/astra/api/login", api_login)
    app.router.add_post("/astra/api/create", api_create)
    app.router.add_get("/astra/api/create-status", api_create_status)
    app.router.add_get("/astra/logout", logout)
    app.router.add_route("*", "/", root)
    app.router.add_route("*", "/{tail:.*}", forward)

    async def cleanup(_app):
        if client:
            await client.close()
    app.on_cleanup.append(cleanup)
    web.run_app(app, host="127.0.0.1", port=LISTEN_PORT, access_log=None)


# ---------------------------------------------------------------- page snippets
# Some browsers (in-app viewers, Safari with all website data blocked) have no
# localStorage at all, and KasmVNC can't start without it. Give it a stand-in
# that lives in memory, so the desktop still opens (settings just aren't remembered).
STORAGE_SHIM = """<script>
(function () {
  function works(name) {
    try { var s = window[name]; if (!s) return false; s.setItem("__t", "1"); s.removeItem("__t"); return true; }
    catch (e) { return false; }
  }
  function memory() {
    var d = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },
      setItem: function (k, v) { d[k] = String(v); },
      removeItem: function (k) { delete d[k]; },
      clear: function () { d = {}; },
      key: function (i) { return Object.keys(d)[i] || null; },
      get length() { return Object.keys(d).length; }
    };
  }
  ["localStorage", "sessionStorage"].forEach(function (name) {
    if (works(name)) return;
    window.__astraNoStorage = true;
    try { Object.defineProperty(window, name, { value: memory(), configurable: true }); } catch (e) {}
  });
  // In-app viewers (like MIT App Inventor's WebViewer) can't go fullscreen and crash
  // KasmVNC when asked to. Without these, KasmVNC simply hides its Fullscreen button.
  var wv = /; wv\\)/.test(navigator.userAgent) || window.__astraNoStorage || /[?&]helper=1/.test(location.search);
  window.__astraWebView = wv;
  if (wv) {
    ["requestFullscreen", "webkitRequestFullscreen", "mozRequestFullScreen", "msRequestFullscreen"].forEach(function (k) {
      try { Object.defineProperty(Element.prototype, k, { value: undefined, configurable: true, writable: true }); } catch (e) {}
    });
  }
})();
</script>"""

# In in-app viewers (MIT App Inventor's WebViewer), touchscreens and touchpads
# arrive as a single dragging finger, which KasmVNC treats as "hold the mouse
# button down". This makes them behave like a phone instead:
#   swipe = scroll, tap = click, hold = right-click, hold then move = drag.
# Two or more fingers are left to KasmVNC (pinch to zoom, etc.).
TOUCH_SNIPPET = """
<script>
(function () {
  if (!window.__astraWebView) return;
  var MOVE = 8, HOLD = 450, s = null, timer = null;
  // The desktop picture is the biggest canvas. KasmVNC also slips an invisible
  // typing box under the finger, so check the touch is inside the desktop's area
  // and not on a menu, rather than asking what's directly under it.
  function canvasAt(t, target) {
    if (target && target.closest && target.closest("#noVNC_control_bar_anchor, #noVNC_control_bar, .noVNC_panel, #astra-bar, button, a, select")) return null;
    var list = document.querySelectorAll("canvas"), best = null, area = 0;
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect();
      if (r.width * r.height > area) { area = r.width * r.height; best = list[i]; }
    }
    if (!best) return null;
    var b = best.getBoundingClientRect();
    return t.clientX >= b.left && t.clientX <= b.right && t.clientY >= b.top && t.clientY <= b.bottom ? best : null;
  }
  function mouse(c, type, x, y, button) {
    var down = type === "mousedown" || (type === "mousemove" && s && s.pressed);
    c.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, screenX: x, screenY: y, button: button || 0,
      buttons: down ? (button === 2 ? 2 : 1) : 0, bubbles: true, cancelable: true, view: window }));
  }
  function wheel(c, x, y, dx, dy) {
    c.dispatchEvent(new WheelEvent("wheel", { clientX: x, clientY: y, screenX: x, screenY: y,
      deltaX: dx, deltaY: dy, deltaMode: 0, bubbles: true, cancelable: true }));
  }
  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }

  window.addEventListener("touchstart", function (e) {
    if (e.touches.length !== 1) { if (s) { clearTimeout(timer); if (s.pressed) mouse(s.c, "mouseup", s.x, s.y, 0); s = null; } return; }
    var t = e.touches[0], c = canvasAt(t, e.target); if (!c) return;
    stop(e);
    if (c.focus) c.focus({ preventScroll: true });
    s = { c: c, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, mode: "tap", pressed: false };
    mouse(c, "mousemove", t.clientX, t.clientY, 0);
    clearTimeout(timer);
    timer = setTimeout(function () { if (s && s.mode === "tap") s.mode = "held"; }, HOLD);
  }, { capture: true, passive: false });

  window.addEventListener("touchmove", function (e) {
    if (!s || e.touches.length !== 1) return;
    stop(e);
    var t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    var far = Math.abs(t.clientX - s.x0) > MOVE || Math.abs(t.clientY - s.y0) > MOVE;
    if (s.mode === "tap" && far) { clearTimeout(timer); s.mode = "scroll"; }
    if (s.mode === "held" && far) { s.mode = "drag"; s.pressed = true; mouse(s.c, "mousedown", s.x, s.y, 0); }
    if (s.mode === "scroll") wheel(s.c, s.x0, s.y0, -dx * 2, -dy * 2);
    else if (s.mode === "drag") mouse(s.c, "mousemove", t.clientX, t.clientY, 0);
    s.x = t.clientX; s.y = t.clientY;
  }, { capture: true, passive: false });

  function end(e) {
    if (!s) return;
    stop(e); clearTimeout(timer);
    var c = s.c, x = s.x, y = s.y;
    if (s.mode === "tap") { mouse(c, "mousedown", x, y, 0); s.pressed = false; mouse(c, "mouseup", x, y, 0); }
    else if (s.mode === "held") { mouse(c, "mousedown", x, y, 2); mouse(c, "mouseup", x, y, 2); }
    else if (s.mode === "drag") { s.pressed = false; mouse(c, "mouseup", x, y, 0); }
    s = null;
  }
  window.addEventListener("touchend", end, { capture: true, passive: false });
  window.addEventListener("touchcancel", end, { capture: true, passive: false });
})();
</script>
"""

SIGNOUT_SNIPPET = """
<div id="astra-bar" style="position:fixed;right:12px;bottom:12px;z-index:99999;display:flex;gap:6px;
  font:600 12px system-ui,sans-serif;opacity:.35;transition:opacity .2s" onmouseenter="this.style.opacity=1" onmouseleave="this.style.opacity=.35">
  <a href="/astra/logout" style="color:#fff;background:rgba(20,24,38,.85);padding:7px 12px;border-radius:8px;text-decoration:none;border:1px solid rgba(255,255,255,.15)">Switch user</a>
  <a href="/astra/logout" style="color:#fff;background:#19b3a6;padding:7px 12px;border-radius:8px;text-decoration:none">Sign out</a>
</div>
"""

LOGIN_HTML = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Astra — Sign in</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cpath d='M32 4 L38 26 L60 32 L38 38 L32 60 L26 38 L4 32 L26 26 Z' fill='%2319B3A6'/%3E%3C/svg%3E">
<style>
  :root { --accent:#19b3a6; }
  * { box-sizing:border-box; }
  html,body { margin:0; height:100%; overflow:hidden; background:#0b0e1a; color:#fff;
    font-family:"Manrope",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; -webkit-font-smoothing:antialiased; }
  .sky { position:fixed; inset:-20%;
    background: radial-gradient(40% 30% at 30% 40%, rgba(25,179,166,.55), transparent 70%),
                radial-gradient(35% 28% at 70% 30%, rgba(98,88,220,.55), transparent 70%),
                radial-gradient(50% 40% at 50% 80%, rgba(244,194,103,.18), transparent 70%),
                linear-gradient(180deg,#0c1020 0%,#151a33 60%,#1e2140 100%);
    animation:drift 40s ease-in-out infinite alternate; }
  @keyframes drift { from{transform:translate3d(-3%,-2%,0) scale(1)} to{transform:translate3d(3%,2%,0) scale(1.08)} }
  @media (prefers-reduced-motion:reduce){ .sky{animation:none} }
  canvas#stars { position:fixed; inset:0; }
  .veil { position:fixed; inset:0; transition:backdrop-filter .4s, background .4s; }
  body.open .veil { backdrop-filter:blur(18px); background:rgba(8,10,20,.3); }
  .clock { position:fixed; left:0; right:0; top:14vh; text-align:center; transition:transform .45s, opacity .45s; }
  .clock .t { font-size:clamp(70px,14vw,150px); font-weight:300; letter-spacing:-.04em; line-height:1; font-variant-numeric:tabular-nums; }
  .clock .d { margin-top:10px; font-size:19px; font-weight:500; opacity:.85; }
  .hint { position:fixed; left:0; right:0; bottom:9vh; text-align:center; opacity:.6; font-size:14px; transition:opacity .3s; }
  body.open .clock { transform:translateY(-40px); opacity:0; pointer-events:none; }
  body.open .hint { opacity:0; }
  .panel { position:fixed; left:50%; top:50%; transform:translate(-50%,-44%); width:min(360px,92vw);
    display:flex; flex-direction:column; align-items:center; gap:14px; opacity:0; pointer-events:none; transition:opacity .35s, transform .35s; }
  body.open .panel { opacity:1; pointer-events:auto; transform:translate(-50%,-50%); }
  .avatar { width:104px; height:104px; border-radius:50%; display:flex; align-items:center; justify-content:center;
    font-size:40px; font-weight:600; box-shadow:0 0 0 3px rgba(255,255,255,.22); background:#3b4257; }
  .avatar svg { width:52px; height:52px; opacity:.85; }
  .who { font-size:22px; font-weight:600; }
  .field { width:100%; height:42px; padding:0 14px; border-radius:9px; border:1px solid rgba(255,255,255,.2);
    background:rgba(255,255,255,.12); color:#fff; font:inherit; font-size:15px; outline:none; }
  .field::placeholder { color:rgba(255,255,255,.55); }
  .field:focus { border-color:var(--accent); box-shadow:0 0 0 3px rgba(25,179,166,.3); }
  .pin { position:relative; width:100%; }
  .pin .field { padding-right:50px; }
  .go { position:absolute; right:5px; top:5px; width:32px; height:32px; border:0; border-radius:7px; background:var(--accent);
    color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; }
  .go svg { width:16px; height:16px; }
  .err { min-height:20px; color:#ffb4b4; font-size:14px; text-align:center; }
  .link { background:none; border:0; color:rgba(255,255,255,.8); font:inherit; font-size:14px; cursor:pointer; padding:4px; }
  .link:hover { color:#fff; text-decoration:underline; }
  .card { width:100%; padding:20px; border-radius:16px; background:rgba(20,24,38,.5); backdrop-filter:blur(20px);
    border:1px solid rgba(255,255,255,.12); display:flex; flex-direction:column; gap:10px; }
  .card h2 { margin:0 0 2px; font-size:19px; font-weight:600; }
  .card p { margin:0 0 4px; font-size:13px; opacity:.75; line-height:1.45; }
  .btn { height:40px; border-radius:9px; border:0; background:var(--accent); color:#fff; font:inherit; font-weight:600; font-size:15px; cursor:pointer; }
  .btn:disabled { opacity:.5; cursor:default; }
  .btn.ghost { background:rgba(255,255,255,.12); border:1px solid rgba(255,255,255,.16); }
  .row { display:flex; gap:8px; }
  .row .btn { flex:1; }
  .users { position:fixed; left:22px; bottom:22px; display:flex; flex-direction:column; gap:4px; opacity:0; pointer-events:none; transition:opacity .35s; }
  body.open .users { opacity:1; pointer-events:auto; }
  .u { display:flex; align-items:center; gap:12px; padding:8px 14px 8px 8px; border-radius:10px; border:0; background:transparent;
    color:#fff; font:inherit; font-size:15px; font-weight:500; cursor:pointer; text-align:left; min-width:200px; }
  .u:hover, .u.on { background:rgba(255,255,255,.14); }
  .u .mini { width:38px; height:38px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-weight:600; font-size:15px; background:#3b4257; }
  .u .mini svg { width:20px; height:20px; }
  .spin { width:38px; height:38px; border-radius:50%; border:3px solid rgba(255,255,255,.2); border-top-color:var(--accent); animation:sp 1s linear infinite; }
  @keyframes sp { to { transform:rotate(360deg) } }
  .shake { animation:shake .35s; }
  @keyframes shake { 20%,60%{transform:translateX(-8px)} 40%,80%{transform:translateX(8px)} }
  .corner { position:fixed; right:22px; bottom:22px; font-size:13px; opacity:.55; }
</style>
</head>
<body>
<div class="sky"></div><canvas id="stars"></canvas><div class="veil"></div>
<div class="clock"><div class="t" id="t"></div><div class="d" id="d"></div></div>
<div class="hint">Click or press any key to sign in</div>
<div class="panel" id="panel"></div>
<div class="users" id="users"></div>
<div class="corner">Astra</div>

<script>
const INVITES = __INVITES__;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const personIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 5l7 7-7 7"/></svg>';

// stars
(function stars(){
  const c = $('#stars'), x = c.getContext('2d');
  function draw(){ c.width = innerWidth; c.height = innerHeight; let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 170; i++) { x.fillStyle = `rgba(255,255,255,${.35 + r() * .6})`; const big = r() < .08;
      x.beginPath(); x.arc(r() * c.width, r() * c.height, big ? 1.3 : .7, 0, 7); x.fill(); } }
  draw(); addEventListener('resize', draw);
})();

// clock
function tick(){ const d = new Date();
  $('#t').textContent = d.toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}).replace(/\s?[AP]M$/i, '');
  $('#d').textContent = d.toLocaleDateString([], {weekday:'long', month:'long', day:'numeric'}); }
tick(); setInterval(tick, 1000);

// people who signed in on this browser (nothing about accounts is public)
function known(){ try { return JSON.parse(localStorage.getItem('astra-known') || '[]'); } catch(e){ return []; } }
function remember(u){ try { const k = known().filter(x => x.user !== u.user); k.unshift(u); localStorage.setItem('astra-known', JSON.stringify(k.slice(0, 8))); } catch(e){} }
function forget(name){ try { localStorage.setItem('astra-known', JSON.stringify(known().filter(x => x.user !== name))); } catch(e){} }
const initials = (n) => n.split(/\s+/).map(s => s[0]).join('').slice(0,2).toUpperCase();

let current = null;

function open(){ if (!document.body.classList.contains('open')) { document.body.classList.add('open'); const k = known(); k.length ? pick(k[0]) : pick(null); } }
addEventListener('keydown', (e) => { if (!document.body.classList.contains('open')) { open(); } else if (e.key === 'Escape' && !e.target.closest('.card')) document.body.classList.remove('open'); });
addEventListener('pointerdown', (e) => { if (!document.body.classList.contains('open')) open(); });

function renderUsers(){
  const box = $('#users'); box.innerHTML = '';
  for (const u of known()) {
    const b = document.createElement('button'); b.className = 'u' + (current && current.user === u.user ? ' on' : '');
    b.innerHTML = `<span class="mini" style="background:${esc(u.color || '#3b4257')}">${esc(initials(u.display || u.user))}</span>${esc(u.display || u.user)}`;
    b.onclick = () => pick(u);
    box.appendChild(b);
  }
  const o = document.createElement('button'); o.className = 'u' + (current === null ? ' on' : '');
  o.innerHTML = `<span class="mini">${personIcon}</span>Other user`; o.onclick = () => pick(null); box.appendChild(o);
  if (INVITES) { const c = document.createElement('button'); c.className = 'u'; c.innerHTML = `<span class="mini" style="font-size:20px">+</span>Create account`; c.onclick = createForm; box.appendChild(c); }
}

function pick(u){
  current = u; renderUsers();
  const p = $('#panel');
  p.innerHTML = `
    <div class="avatar" style="background:${u ? esc(u.color || '#3b4257') : '#3b4257'}">${u ? esc(initials(u.display || u.user)) : personIcon}</div>
    <div class="who">${u ? esc(u.display || u.user) : 'Other user'}</div>
    ${u ? '' : '<input class="field" id="name" placeholder="Username" autocomplete="username" autocapitalize="none" spellcheck="false">'}
    <div class="pin" id="pinwrap"><input class="field" id="pin" type="password" placeholder="PIN or password" autocomplete="current-password"><button class="go" id="go" aria-label="Sign in">${arrow}</button></div>
    <div class="err" id="err"></div>
    ${u ? `<button class="link" id="forget">Not ${esc((u.display || u.user).split(' ')[0])}? Remove from this list</button>` : ''}`;
  const go = async () => {
    const user = u ? u.user : ($('#name').value || '').trim().toLowerCase();
    const pin = $('#pin').value;
    if (!user) { $('#name').focus(); return; }
    if (!pin) { $('#pin').focus(); return; }
    $('#go').disabled = true; $('#err').textContent = '';
    try {
      const r = await fetch('/astra/api/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ user, pin }) });
      const j = await r.json();
      if (j.ok) { remember({ user: j.user, display: j.display, color: j.color }); welcome(j); return; }
      $('#err').textContent = j.error || 'Couldn\'t sign in.';
      const w = $('#pinwrap'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake');
      $('#pin').select();
    } catch (e) { $('#err').textContent = 'Couldn\'t reach the server. Check your connection.'; }
    $('#go').disabled = false;
  };
  $('#go').onclick = go;
  $('#pin').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  if ($('#name')) { $('#name').onkeydown = (e) => { if (e.key === 'Enter') $('#pin').focus(); }; setTimeout(() => $('#name').focus(), 60); }
  else setTimeout(() => $('#pin').focus(), 60);
  if ($('#forget')) $('#forget').onclick = () => { forget(u.user); const k = known(); pick(k[0] || null); };
}

function welcome(j){
  $('#users').style.opacity = 0;
  $('#panel').innerHTML = `<div class="avatar" style="background:${esc(j.color || '#3b4257')}">${esc(initials(j.display || j.user))}</div>
    <div class="who">Welcome</div><div class="spin"></div>`;
  setTimeout(() => { location.href = '/'; }, 700);
}

function createForm(){
  current = 'create'; renderUsers();
  const p = $('#panel');
  p.innerHTML = `<div class="card">
    <h2>Create an account</h2>
    <p>You'll get your own desktop, files and settings. Ask the owner of this computer for an invite code.</p>
    <input class="field" id="cdisplay" placeholder="Your name" autocomplete="name">
    <input class="field" id="cuser" placeholder="Username (lowercase)" autocomplete="username" autocapitalize="none" spellcheck="false">
    <input class="field" id="cpin" type="password" placeholder="PIN or password (at least 4)" autocomplete="new-password">
    <input class="field" id="cpin2" type="password" placeholder="Type it again" autocomplete="new-password">
    <input class="field" id="cinvite" placeholder="Invite code" autocomplete="off" spellcheck="false">
    <div class="err" id="cerr"></div>
    <div class="row"><button class="btn ghost" id="cback">Back</button><button class="btn" id="cgo">Create account</button></div>
  </div>`;
  let touched = false;
  $('#cuser').oninput = () => { touched = true; };
  $('#cdisplay').oninput = () => { if (!touched) $('#cuser').value = $('#cdisplay').value.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24); };
  $('#cback').onclick = () => { const k = known(); pick(k[0] || null); };
  $('#cgo').onclick = async () => {
    const body = { display: $('#cdisplay').value.trim(), user: $('#cuser').value.trim().toLowerCase(), pin: $('#cpin').value, invite: $('#cinvite').value.trim() };
    const err = $('#cerr');
    if (!body.display) return (err.textContent = 'Enter your name.');
    if (!/^[a-z][a-z0-9_-]{1,30}$/.test(body.user)) return (err.textContent = 'Usernames use lowercase letters and numbers, starting with a letter.');
    if (body.pin.length < 4) return (err.textContent = 'Use a PIN or password with at least 4 characters.');
    if (body.pin !== $('#cpin2').value) return (err.textContent = 'The two PINs don\'t match.');
    if (!body.invite) return (err.textContent = 'Enter the invite code.');
    $('#cgo').disabled = true; err.textContent = '';
    try {
      const r = await fetch('/astra/api/create', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
      const j = await r.json();
      if (!j.ok) { err.textContent = j.error || 'Couldn\'t create the account.'; $('#cgo').disabled = false; return; }
      p.innerHTML = `<div class="spin"></div><div class="who" style="font-size:18px">Setting up your desktop…</div><div style="opacity:.7;font-size:14px">This takes about a minute.</div>`;
      const poll = async () => {
        const s = await (await fetch('/astra/api/create-status?user=' + encodeURIComponent(body.user))).json();
        if (s.state === 'done') {
          const l = await (await fetch('/astra/api/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ user: body.user, pin: body.pin }) })).json();
          if (l.ok) { remember({ user: l.user, display: l.display, color: l.color }); welcome(l); } else pick({ user: body.user, display: body.display });
        } else if (s.state === 'error') {
          p.innerHTML = `<div class="card"><h2>Setup didn't finish</h2><p>${esc(s.error)}</p><button class="btn" id="again">Back</button></div>`;
          $('#again').onclick = createForm;
        } else setTimeout(poll, 2500);
      };
      setTimeout(poll, 3000);
    } catch (e) { err.textContent = 'Couldn\'t reach the server.'; $('#cgo').disabled = false; }
  };
  setTimeout(() => $('#cdisplay').focus(), 60);
}
</script>
</body>
</html>
"""

if __name__ == "__main__":
    cli()
