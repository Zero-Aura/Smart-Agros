#!/usr/bin/env python3
"""Serves the site and relays soil requests to NARC (so the browser is never blocked by CORS).
Run:  python3 server.py     then open http://localhost:8000"""
import json, math, os, urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        u = urlparse(self.path)
        if u.path != "/api/soil":
            return super().do_GET()
        try:
            q = parse_qs(u.query)
            lat, lon = float(q["lat"][0]), float(q["lon"][0])
            if not (math.isfinite(lat) and math.isfinite(lon) and 26 <= lat <= 31 and 80 <= lon <= 89):
                raise ValueError
        except (KeyError, ValueError):
            return self.send(400, b'{"error":"lat/lon must be inside Nepal"}')
        url = f"https://soil.narc.gov.np/soil/api/?lat={lat:.5f}&lon={lon:.5f}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "kheti-sathi/1.0", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=25) as r:
                body = r.read(1_000_000)
            json.loads(body)
        except Exception as e:
            print("NARC request failed:", e)
            return self.send(502, b'{"error":"NARC soil service unavailable"}')
        self.send(200, body)

    def send(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print(f"Open http://localhost:{port}")
    ThreadingHTTPServer(("", port), partial(Handler, directory=PUBLIC)).serve_forever()
