"""Stands in for Ollama, llama.cpp and VoiceTut on their real ports. argv[1] = VoiceTut version."""
import json, sys, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

REPLIES = {
    11434: {"models": [{"name": "jais3:latest"}]},
    8080: {"data": [{"id": "jais"}]},
    8890: {"ok": True, "model": "arabic-dub-tts", "version": sys.argv[1], "device": "cpu", "voices": 1},
}


def handler(body):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            raw = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, *args):
            pass
    return Handler


servers = [ThreadingHTTPServer(("127.0.0.1", port), handler(body)) for port, body in REPLIES.items()]
for server in servers[1:]:
    threading.Thread(target=server.serve_forever, daemon=True).start()
servers[0].serve_forever()
