#!/usr/bin/env python3
"""DSA Tracker local server. Standard library only (Python 3.8+).

Serves the app on http://localhost:8765 and keeps your progress in ./data/dsa-progress.json.
Listens on this computer only (127.0.0.1). Never contacts the internet. Stop it with Ctrl+C.

  python3 server.py              # default port 8765
  python3 server.py --port 9000
"""
import argparse, json, os, shutil, sys, tempfile, threading, time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("DSA_DATA_DIR") or ROOT / "data")
DATA_FILE = DATA_DIR / "dsa-progress.json"
BACKUP_DIR = DATA_DIR / "backups"
KEEP_BACKUPS = 20
MAX_BODY = 5 * 1024 * 1024
STATIC = {  # whitelist: nothing else on disk can be requested
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/core.js": ("core.js", "application/javascript; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
    "/course.json": ("course.json", "application/json; charset=utf-8"),
}
for _c in ("strivers-a2z", "neetcode-150", "blind-75"):   # ready-made courses, also loaded as built-ins
    STATIC[f"/courses/{_c}.json"] = (f"courses/{_c}.json", "application/json; charset=utf-8")
for _i in ("youtube", "leetcode", "neetcode", "github", "geeksforgeeks", "codingninjas", "takeuforward"):   # site logos for link buttons
    STATIC[f"/icons/{_i}.png"] = (f"icons/{_i}.png", "image/png")
LOCK = threading.Lock()
PORT = 8765


def read_data():
    try:
        return json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None


def write_atomic(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)  # atomic: a crash never leaves a half-written file
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def backup(tag: str):
    if not DATA_FILE.exists():
        return None
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    dest = BACKUP_DIR / f"dsa-progress-{tag}.json"
    shutil.copy2(DATA_FILE, dest)
    files = sorted(BACKUP_DIR.glob("dsa-progress-*.json"), key=lambda p: p.stat().st_mtime)  # oldest first, whatever the tag
    for old in files[:-KEEP_BACKUPS]:
        old.unlink(missing_ok=True)
    return dest.name


class Handler(BaseHTTPRequestHandler):
    server_version = "DSATracker"

    def log_message(self, *a):  # keep the terminal quiet
        pass

    # ---- helpers
    def _host_ok(self):
        host = (self.headers.get("Host") or "").lower()
        return host in (f"localhost:{PORT}", f"127.0.0.1:{PORT}")

    def _origin_ok(self):
        o = self.headers.get("Origin")
        return o is None or o.lower() in (f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}")

    def _send(self, code, body=b"", ctype="application/json; charset=utf-8", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj).encode())

    # ---- routes
    def do_GET(self):
        if not self._host_ok():
            return self._json(403, {"error": "bad host"})
        path = self.path.split("?", 1)[0]
        if path in STATIC:
            name, ctype = STATIC[path]
            try:
                return self._send(200, (ROOT / name).read_bytes(), ctype)
            except FileNotFoundError:
                return self._json(404, {"error": f"{name} missing"})
        if path == "/api/data":
            with LOCK:
                try:
                    data = read_data()
                except (json.JSONDecodeError, OSError) as e:
                    return self._json(500, {"error": f"data file unreadable: {e}"})
            return self._json(200, {"empty": True}) if data is None else self._json(200, data)
        if path == "/api/info":
            backups = sorted(p.name for p in BACKUP_DIR.glob("dsa-progress-*.json")) if BACKUP_DIR.exists() else []
            return self._json(200, {"dataFile": str(DATA_FILE), "backupDir": str(BACKUP_DIR), "backups": backups[-5:]})
        return self._json(404, {"error": "not found"})

    do_HEAD = do_GET

    def do_PUT(self):
        if self.path.split("?", 1)[0] != "/api/data":
            return self._json(404, {"error": "not found"})
        if not self._host_ok() or not self._origin_ok():
            return self._json(403, {"error": "forbidden"})
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            return self._json(415, {"error": "json only"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self._json(400, {"error": "bad length"})
        if n <= 0 or n > MAX_BODY:
            return self._json(413, {"error": "body size not allowed"})
        try:
            incoming = json.loads(self.rfile.read(n))
        except ValueError:
            return self._json(400, {"error": "not valid JSON"})
        if not (isinstance(incoming, dict) and incoming.get("version") == 1
                and isinstance(incoming.get("sessions"), list) and isinstance(incoming.get("settings"), dict)):
            return self._json(400, {"error": "not a valid tracker file"})
        base = self.headers.get("X-Base-Rev")
        with LOCK:
            try:
                cur = read_data()
            except (json.JSONDecodeError, OSError):
                cur = None
                backup(datetime.now().strftime("corrupt-%Y-%m-%d_%H%M%S"))  # keep the unreadable file before replacing it
            try:
                cur_rev = int(cur.get("rev", 0)) if isinstance(cur, dict) else 0
            except (TypeError, ValueError):
                cur_rev = 0
            forced = self.headers.get("X-Force") == "1"  # "keep this tab's version" after a conflict
            if isinstance(cur, dict) and str(cur_rev) != str(base) and not forced:
                return self._json(409, {"error": "changed elsewhere", "rev": cur_rev})
            if forced and DATA_FILE.exists():
                backup(datetime.now().strftime("overwritten-%Y-%m-%d_%H%M%S"))  # the other tab's edits stay recoverable
            today = datetime.now().strftime("%Y-%m-%d")
            if DATA_FILE.exists() and not (BACKUP_DIR / f"dsa-progress-{today}.json").exists():
                backup(today)  # first save of each day keeps yesterday's state
            incoming["rev"] = cur_rev + 1
            write_atomic(DATA_FILE, json.dumps(incoming, ensure_ascii=False, indent=1))
        self._json(200, {"rev": incoming["rev"]})

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/api/backup":
            return self._json(404, {"error": "not found"})
        if not self._host_ok() or not self._origin_ok():
            return self._json(403, {"error": "forbidden"})
        with LOCK:
            name = backup(datetime.now().strftime("%Y-%m-%d_%H%M%S"))
        self._json(200 if name else 404, {"backup": name} if name else {"error": "nothing to back up yet"})


def main():
    global PORT
    ap = argparse.ArgumentParser(description="DSA Tracker local server")
    ap.add_argument("--port", type=int, default=PORT)
    PORT = ap.parse_args().port
    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError as e:
        sys.exit(f"Could not start on port {PORT}: {e}\nIs the tracker already running? Open http://localhost:{PORT}")
    print(f"DSA Tracker running at http://localhost:{PORT}   (Ctrl+C to stop)")
    print(f"Your data file: {DATA_FILE}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped. Your progress is saved.")


if __name__ == "__main__":
    main()
