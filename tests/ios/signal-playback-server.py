import re
import select
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


clip = Path(sys.argv[1]).read_bytes()
lane = threading.Lock()
seen = set()


class PlaybackHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        params = parse_qs(url.query)
        if url.path in ("/ordinary", "/shell"):
            page = b'<!doctype html><meta name="viewport" content="width=device-width"><body>'
            print(f"ORDINARY_HTTP {params.get('run', ['shell'])[0]} document {time.time() * 1000:.1f}", flush=True)
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(page)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(page)
            return
        if url.path == "/watch":
            page = """<!doctype html><meta name=viewport content="width=device-width">
                <video playsinline muted preload=auto width=320></video>
                <script>
                const v = document.querySelector('video')
                v.src = '/media' + location.search
                window.buffered = () => v.buffered.length ? v.buffered.end(0) : 0
                window.begin = () => {
                  v.requestVideoFrameCallback((now, frame) => {
                    window.frameEpochMs = performance.timeOrigin + frame.expectedDisplayTime
                  })
                  v.play().catch(() => {})
                }
                </script>""".encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(page)))
            self.end_headers()
            self.wfile.write(page)
            return
        if url.path != "/media":
            self.send_error(404)
            return
        name = params.get("run", [""])[0]
        print(f"ORDINARY_HTTP {name} media-request {time.time() * 1000:.1f}", flush=True)
        with lane:
            if name not in seen:
                seen.add(name)
                until = time.monotonic() + int(params.get("delay", ["0"])[0]) / 1000
                while time.monotonic() < until:
                    readable, _, _ = select.select([self.connection], [], [], 0.02)
                    try:
                        if readable and not self.connection.recv(1, socket.MSG_PEEK):
                            return
                    except ConnectionError:
                        return
            bounds = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            offset = int(bounds[1]) if bounds else 0
            end = min(int(bounds[2]), len(clip) - 1) if bounds and bounds[2] else len(clip) - 1
            if offset > end:
                self.send_error(416)
                return
            self.send_response(206 if bounds else 200)
            print(f"ORDINARY_HTTP {name} media-headers {time.time() * 1000:.1f}", flush=True)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Content-Length", str(end - offset + 1))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Accept-Ranges", "bytes")
            if bounds:
                self.send_header("Content-Range", f"bytes {offset}-{end}/{len(clip)}")
            self.end_headers()
            try:
                self.wfile.write(clip[offset:end + 1])
            except ConnectionError:
                pass


ThreadingHTTPServer(("127.0.0.1", 18357), PlaybackHandler).serve_forever()
