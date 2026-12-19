#!/usr/bin/env python3
"""Local server for the Valmiki Nagar demonstration site. Needs only Python 3.8 or newer.

    python3 server.py            start on http://localhost:8000
    python3 server.py --port 8123
    python3 server.py --reset    start again from the sample data
"""
import argparse
import copy
import json
import mimetypes
import os
import re
import sys
import threading
import webbrowser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from vn import api, seed

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
CONTENT = ROOT / "vn" / "content.json"
LOCK = threading.RLock()
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("image/svg+xml", ".svg")


class Store:
    """The whole sample database, kept in one readable JSON file."""

    def __init__(self, path, reset=False):
        self.path = Path(path)
        self.db = None
        if not reset and self.path.exists():
            self.db = json.loads(self.path.read_text(encoding="utf-8"))
            if self.db.get("version") != seed.VERSION:
                print("The saved sample data is from an earlier version, so it is being rebuilt.", flush=True)
                self.db = None
        if self.db is None:
            self.db = seed.build()
            self.save()

    def save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temp = self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(self.db, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(str(temp), str(self.path))


def content():
    return json.loads(CONTENT.read_text(encoding="utf-8"))


def demo_people(db):
    out = []
    for p in db["people"].values():
        if not p.get("persona"):
            continue
        if p["status"] != "active":
            label = "Waiting for approval" if p["status"] == "pending" else "Added by a volunteer, not yet agreed"
        elif p["admin"]:
            label = "Admin"
        elif p["street_vol"]:
            label = "Street volunteer"
        elif p["group_vol"]:
            label = "Group volunteer"
        else:
            label = "Resident"
        out.append({"id": p["id"], "name": p["name"], "label": label, "phone": p["phone"]})
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = "ValmikiNagarDemo/1.0"
    store = None

    def log_message(self, fmt, *args):
        if os.environ.get("VN_LOG"):
            super().log_message(fmt, *args)

    def reply(self, status, body, kind="application/json; charset=utf-8", cookie=None):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode("utf-8")
        try:
            self.write_reply(status, data, kind, cookie)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the browser moved on before the answer arrived

    def write_reply(self, status, data, kind, cookie):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'")
        if cookie:
            self.send_header("Set-Cookie", "vn=%s; Path=/; HttpOnly; SameSite=Strict" % cookie)
        self.end_headers()
        self.wfile.write(data)

    def local_request(self):
        """Refuse requests addressed to any name other than this computer."""
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        return host in ("localhost", "127.0.0.1", "[::1]")

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def handle_any(self, method):
        if not self.local_request():
            return self.reply(403, {"error": "This demonstration answers only on this computer."})
        path = unquote(urlsplit(self.path).path)
        if path.startswith("/api/"):
            return self.handle_api(method, path[4:])
        if method != "GET":
            return self.reply(405, {"error": "Not allowed."})
        return self.handle_static(path)

    def handle_static(self, path):
        if path in ("/", "/index.html"):
            target = STATIC / "index.html"
        elif path.startswith("/static/"):
            target = (STATIC / path[len("/static/"):]).resolve()
            if STATIC.resolve() not in target.parents:
                return self.reply(404, {"error": "Not found."})
        else:
            return self.reply(404, {"error": "Not found."})
        if not target.is_file():
            return self.reply(404, {"error": "Not found."})
        kind = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if kind.startswith("text/") or kind == "image/svg+xml":
            kind += "; charset=utf-8"
        return self.reply(200, target.read_bytes(), kind)

    def read_body(self):
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            raise api.ApiError("Send JSON.", 415)
        length = int(self.headers.get("Content-Length") or 0)
        if length > 100000:
            raise api.ApiError("That is too large.", 413)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            raise api.ApiError("That request could not be read.")
        if not isinstance(body, dict):
            raise api.ApiError("That request could not be read.")
        return body

    def handle_api(self, method, path):
        try:
            body = self.read_body() if method == "POST" else {}
            with LOCK:
                return self.run_api(method, path, body)
        except api.ApiError as error:
            return self.reply(error.status, {"error": error.message})
        except Exception:  # keep the demonstration running and show the cause in the terminal
            sys.excepthook(*sys.exc_info())
            return self.reply(500, {"error": "Something went wrong on the server."})

    def run_api(self, method, path, body):
        store = self.store
        jar = SimpleCookie(self.headers.get("Cookie") or "")
        token = jar["vn"].value if "vn" in jar else ""
        fresh = None
        if token not in store.db["sessions"]:
            token = fresh = api.new_token()
        session = dict(store.db["sessions"].get(token, {}))

        if path == "/content" and method == "GET":
            return self.reply(200, content())
        if path == "/demo" and method == "GET":
            return self.reply(200, {"people": demo_people(store.db)})
        if path == "/demo/switch" and method == "POST":
            person = store.db["people"].get(body.get("id") or "")
            store.db["sessions"][token] = {"person": person["id"], "phone": person["phone"]} if person else {}
            store.save()
            return self.reply(200, {}, cookie=token)
        if path == "/demo/reset" and method == "POST":
            sessions = store.db["sessions"]
            store.db = seed.build()
            store.db["sessions"] = {k: v for k, v in sessions.items() if v.get("person") in store.db["people"]}
            store.save()
            return self.reply(200, {}, cookie=token)

        for verb, pattern, function in api.ROUTES:
            match = re.fullmatch(pattern, path)
            if verb == method and match:
                break
        else:
            return self.reply(404, {"error": "Not found."})

        # work on a copy so that a refused or failed action changes nothing
        working = copy.deepcopy(store.db)
        working_session = dict(session)
        working["sessions"][token] = working_session
        api.tick(working)
        context = api.Context(working, working_session, body)
        context.content_categories = [row["id"] for row in content()["categories"]]
        result = function(context, *match.groups())
        if not working_session:  # nothing to remember about this visitor
            working["sessions"].pop(token, None)
            fresh = None
        changed = method == "POST" or working["issues"] != store.db["issues"]
        if changed:
            store.db = working
            store.save()
        return self.reply(200, result, cookie=fresh if method == "POST" else None)


def make_server(port, data_path, reset=False):
    handler = type("BoundHandler", (Handler,), {"store": Store(data_path, reset)})
    return ThreadingHTTPServer(("127.0.0.1", port), handler)


def main():
    parser = argparse.ArgumentParser(description="Valmiki Nagar demonstration server")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--data", default=str(ROOT / "data" / "db.json"))
    parser.add_argument("--reset", action="store_true", help="start again from the sample data")
    parser.add_argument("--no-browser", action="store_true", help="do not open the web browser")
    args = parser.parse_args()
    try:
        server = make_server(args.port, args.data, args.reset)
    except OSError as error:
        sys.exit("Could not start on port %d (%s). Try: python3 server.py --port 8123" % (args.port, error.strerror))
    url = "http://localhost:%d/" % args.port
    print("Valmiki Nagar demonstration is running at %s\nPress Ctrl+C to stop." % url, flush=True)
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
