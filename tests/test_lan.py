"""Two or three real nodes on this machine, talking TLS over loopback."""
import http.client, json, os, socket, ssl, sys, tempfile, threading, time, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lan"))
import server as lan  # noqa: E402

PASSWORD = "correct horse battery"
lan.KDF_ROUNDS = 1000  # the real value only makes the tests slow


class FakeModel(BaseHTTPRequestHandler):
    cancelled = threading.Event()

    def reply(self, data):
        raw = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/v1/models":
            return self.reply({"data": [{"id": "jais"}]})
        self.reply({"ok": True, "models": [], "voices": ["a"]})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if body.get("slow"):
            self.connection.settimeout(8)
            try:
                if not self.connection.recv(1):
                    FakeModel.cancelled.set()
            except socket.timeout:
                pass
            return
        self.reply({"echo": body.get("text")})

    def log_message(self, *args):
        pass


class LanTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.model = ThreadingHTTPServer(("127.0.0.1", 0), FakeModel)
        threading.Thread(target=self.model.serve_forever, daemon=True).start()
        port = self.model.server_address[1]
        self.nodes = []
        patcher = mock.patch.object(lan, "local_networks", lambda fresh=False: lan.usable_interfaces(["192.168.1.10/24"]))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.upstreams = {"llama": port, "ollama": port, "lms": port, "voice": port}
        self.host = self.node("host")
        self.member = self.node("member")

    def node(self, name):
        node = lan.Node(Path(self.tmp.name) / name, local_port=0, peer_port=0, discovery_port=0,
                        upstreams=self.upstreams, peer_bind="127.0.0.1", discovery_targets=["127.0.0.1"])
        node.start_local()
        self.nodes.append(node)
        return node

    def tearDown(self):
        for node in reversed(self.nodes):
            node.close()
        self.model.shutdown()
        self.model.server_close()
        self.tmp.cleanup()

    def connect(self, password=PASSWORD):
        self.host.host("home", "h", PASSWORD, share=True)
        self.member.join("127.0.0.1", self.host.peer_port, password, "m", share=True)

    def relay(self, payload, device=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.member.local_port, timeout=10)
        conn.request("POST", f"/peer/{device or self.host.device_id}/llama/v1/chat/completions",
                     json.dumps({"model": "jais", **payload}), {"Content-Type": "application/json", "X-Arabic-Dub": "1"})
        return conn

    def test_join_and_relay_in_both_directions(self):
        self.connect()
        self.assertEqual(self.member.key, self.host.key)
        response = self.relay({"text": "مرحبا"}).getresponse()
        self.assertEqual(json.loads(response.read())["echo"], "مرحبا")
        member = self.host.members[self.member.device_id]
        reply, _ = lan.peer_request((member["ip"], member["port"]), member["fp"], "POST",
                                    "/relay/llama/v1/chat/completions", {"model": "jais", "text": "x"},
                                    self.host.key, self.member.device_id)
        self.assertEqual(reply["echo"], "x")
        self.member.tick()
        self.assertTrue(self.member.host_online)

    def test_cancel_reaches_the_model_through_tls(self):
        self.connect()
        FakeModel.cancelled.clear()
        conn = self.relay({"slow": True})
        time.sleep(0.8)
        conn.close()
        self.assertTrue(FakeModel.cancelled.wait(5))

    def test_plain_http_is_refused(self):
        self.connect()
        conn = http.client.HTTPConnection("127.0.0.1", self.host.peer_port, timeout=5)
        with self.assertRaises((OSError, http.client.HTTPException)):
            conn.request("GET", "/hello")
            conn.getresponse()

    def test_wrong_password_and_weak_passwords(self):
        with self.assertRaises(lan.ApiError) as caught:
            self.connect("wrong password here")
        self.assertEqual(caught.exception.code, "password")
        self.host.leave()
        for weak in ("short", "aaaaaaaaaaaaaaa", "123456789012345"):
            with self.assertRaises(lan.ApiError):
                self.host.host("home", "h", weak)

    def test_wrong_certificate_is_rejected_before_sending(self):
        self.connect()
        with self.assertRaises(lan.PinMismatch):
            lan.peer_request(("127.0.0.1", self.host.peer_port), "0" * 64, "GET", "/hello")

    def test_replay_tamper_wrong_target_and_old_clock(self):
        self.connect()
        path, body = "/relay/llama/v1/chat/completions", b'{"model":"jais","text":"a"}'

        def send(headers, raw=body):
            conn = lan.PinnedConnection("127.0.0.1", self.host.peer_port, self.host.fingerprint, 5)
            conn.request("POST", path, raw, {"Content-Type": "application/json", **headers})
            status = conn.getresponse().status
            conn.close()
            return status

        good = lan.signed_headers(self.host.key, "POST", path, self.host.device_id, body)
        self.assertEqual(send(good), 200)
        self.assertEqual(send(good), 403)
        fresh = lan.signed_headers(self.host.key, "POST", path, self.host.device_id, body)
        self.assertEqual(send(fresh, body.replace(b'"a"', b'"b"')), 401)
        self.assertEqual(send(lan.signed_headers(self.host.key, "POST", path, self.member.device_id, body)), 401)
        self.assertEqual(send({}), 401)
        old = str(int(time.time()) - 3600)
        sig = lan.signature(self.host.key, "POST", path, self.host.device_id, old, "a" * 32, body)
        self.assertEqual(send({"X-AD-Time": old, "X-AD-Nonce": "a" * 32, "X-AD-Sig": sig}), 403)

    def test_password_change_removes_members(self):
        self.connect()
        old = self.host.key
        self.host.set_password("another long passphrase")
        self.assertNotEqual(old, self.host.key)
        self.assertEqual(self.host.members, {})
        self.member.tick()
        self.assertIsNone(self.member.role)

    def test_fake_host_without_the_password_is_refused(self):
        self.host.host("home", "h", PASSWORD, share=True)
        real = self.host.accept

        def lying(body, ip):
            self.host.password = None
            return real(body, ip)

        hello = self.host.hello
        saved = self.host.password
        self.host.accept = lying

        def locked_hello():
            self.host.password = saved
            return hello()

        self.host.hello = locked_hello
        with self.assertRaises(lan.ApiError):
            self.member.join("127.0.0.1", self.host.peer_port, PASSWORD, "m")
        self.assertIsNone(self.member.role)

    def test_certificate_survives_restart(self):
        self.host.host("home", "h", None)
        first = self.host.fingerprint
        self.host.leave()
        again = lan.certificate(self.host.state_dir)[1]
        self.assertEqual(first, again)


class SubnetTest(unittest.TestCase):
    def allowed(self, own, other):
        return lan.same_home_network(other, lan.usable_interfaces(own))

    def test_real_prefix_decides_not_the_third_octet(self):
        self.assertTrue(self.allowed(["192.168.1.10/24"], "192.168.1.200"))
        self.assertFalse(self.allowed(["192.168.1.10/24"], "192.168.2.10"))
        self.assertTrue(self.allowed(["192.168.0.10/23"], "192.168.1.200"))
        self.assertFalse(self.allowed(["192.168.0.10/23"], "192.168.2.1"))
        self.assertTrue(self.allowed(["192.168.1.130/25"], "192.168.1.200"))
        self.assertFalse(self.allowed(["192.168.1.130/25"], "192.168.1.20"))

    def test_private_alone_is_not_enough_with_several_adapters(self):
        own = ["192.168.1.10/24", "10.5.0.2/16"]
        self.assertTrue(self.allowed(own, "10.5.200.9"))
        self.assertFalse(self.allowed(own, "10.6.0.1"))
        self.assertFalse(self.allowed(own, "172.16.0.1"))
        self.assertFalse(self.allowed(own, "8.8.8.8"))
        self.assertFalse(self.allowed([], "192.168.1.5"))

    def test_unusable_entries_are_dropped(self):
        self.assertEqual(lan.usable_interfaces(["10.0.0.2/32", "100.64.0.1/24", "8.8.8.8/24", "192.168.1.5/8", "junk"]), [])

    def test_broadcast_follows_each_prefix(self):
        for own, broadcast in (("192.168.0.10/23", "192.168.1.255"), ("192.168.1.10/24", "192.168.1.255"),
                               ("192.168.1.10/25", "192.168.1.127"), ("172.16.4.4/20", "172.16.15.255")):
            self.assertEqual(lan.discovery_plan(lan.usable_interfaces([own])),
                             [(own.split("/")[0], ["255.255.255.255", broadcast])])

    def test_failed_query_keeps_the_last_good_answer(self):
        good = lan.usable_interfaces(["192.168.1.10/23"])
        with mock.patch.object(lan, "_networks", None), mock.patch.object(lan, "query_networks", side_effect=[good, None]):
            self.assertEqual(lan.local_networks(fresh=True), good)
            self.assertEqual(lan.local_networks(fresh=True), good)

    def test_windows_output_is_parsed(self):
        output = mock.Mock(stdout="192.168.0.10/23\r\n10.0.0.2/32\r\n")
        with mock.patch.object(lan, "os", mock.Mock()) as fake_os, mock.patch.object(lan.subprocess, "run", return_value=output), \
                mock.patch.object(lan.subprocess, "CREATE_NO_WINDOW", 0, create=True):
            fake_os.name = "nt"
            self.assertEqual(lan.query_networks(), lan.usable_interfaces(["192.168.0.10/23"]))

    @unittest.skipUnless(os.name == "nt", "Windows only")
    def test_windows_adapter_query_runs(self):
        self.assertIsNotNone(lan.query_networks())


if __name__ == "__main__":
    unittest.main()
