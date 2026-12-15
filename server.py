"""Loopback-only host metrics dashboard."""
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import psutil


def sample():
    def network():
        n = psutil.net_io_counters()
        return n.bytes_recv + n.bytes_sent if n else 0

    start, before = time.monotonic(), network()
    cpu = psutil.cpu_percent(interval=0.25)
    rate = max(0, network() - before) / (time.monotonic() - start)
    return dict(cpu=cpu, memory=psutil.virtual_memory().percent,
                disk=psutil.disk_usage('/').percent, network=round(rate / 1024, 1))


class Dashboard(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/metrics':
            data, mime = json.dumps(sample()).encode(), 'application/json'
        elif self.path == '/':
            data = Path(__file__).with_name('index.html').read_bytes()
            mime = 'text/html; charset=utf-8'
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 8765), Dashboard) as server:
        server.serve_forever()
