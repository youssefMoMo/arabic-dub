"""Voice server HTTP behaviour with a fake engine (no model, no GPU)."""
import http.client, importlib.util, json, threading, unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

# Loaded by path: lan/ has a server.py too.
spec = importlib.util.spec_from_file_location("voice_server", Path(__file__).resolve().parent.parent / "voice-server" / "server.py")
voice = importlib.util.module_from_spec(spec)
spec.loader.exec_module(voice)


class FakeEngine:
    tts, device = object(), "cpu"

    def vram(self):
        return None

    def voices(self):
        return ["mohamed"]

    def speak(self, text, speaker):
        raise RuntimeError("CUDA out of memory") if text == "oom" else voice.BadRequest("Unknown voice")


class VoiceTest(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), voice.make_handler(FakeEngine()))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_address[1], timeout=5)
        conn.request(method, path, body, headers or {"Content-Type": "application/json"})
        response = conn.getresponse()
        return response.status, response.read()

    def test_health_errors_and_foreign_host(self):
        self.assertEqual(self.request("GET", "/health")[0], 200)
        self.assertEqual(self.request("GET", "/health", headers={"Host": "evil.example"})[0], 403)
        for text, status in (("oom", 500), ("hi", 400)):
            body = json.dumps({"model": voice.MODEL_ID, "input": text})
            self.assertEqual(self.request("POST", "/v1/audio/speech", body)[0], status)
        self.assertEqual(self.request("GET", "/health")[0], 200)


if __name__ == "__main__":
    unittest.main()
