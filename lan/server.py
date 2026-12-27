#!/usr/bin/env python3
"""Arabic Dub home-network sharing (standard library only).

One small process per PC:
  * 127.0.0.1:8900  control + relay API, used only by the local extension.
  * 0.0.0.0:8901    peer API, open ONLY while this PC hosts or has joined a network,
                    and only for addresses on the same home subnet.
  * UDP 8902        discovery, only while hosting.

The translation logic stays in the extension. This process only relays a fixed set of
model/voice requests to the chosen PC. No shell, file, or arbitrary URL access.
"""
from __future__ import annotations

import hashlib
import hmac
import http.client
import http.server
import ipaddress
import json
import os
import re
import secrets
import select
import socket
import sys
import threading
import time
import uuid
from pathlib import Path

LOCAL_PORT, PEER_PORT, DISCOVERY_PORT = 8900, 8901, 8902
UPSTREAMS = {"ollama": 11434, "llama": 8080, "lms": 1234, "voice": 8890}
ROUTES = {
    "ollama": {("POST", "api/chat")},
    "llama": {("POST", "v1/chat/completions")},
    "lms": {("POST", "v1/chat/completions")},
    "voice": {("GET", "health"), ("GET", "v1/audio/voices"), ("POST", "v1/audio/speech")},
}
SKIP_MODELS = re.compile(r"embed|bge-|minilm|rerank|whisper|[:-]cloud", re.I)
MAGIC = b"ARABICDUB?1"
MAX_BODY = 1024 * 1024
MAX_MEMBERS = 12
BEAT_SECONDS = 4
MEMBER_TTL = 20
GPU_WAIT = 180
UPSTREAM_TIMEOUT = 600
KDF_ROUNDS = 200_000


class ApiError(Exception):
    def __init__(self, status: int, message: str, code: str = ""):
        super().__init__(message)
        self.status, self.code = status, code


def clean_name(value, fallback: str) -> str:
    if not isinstance(value, str):
        return fallback
    return "".join(c for c in value.strip() if c.isprintable())[:40] or fallback


def local_ips() -> list[str]:
    """Private IPv4 addresses of this PC (home adapters)."""
    found = set()
    try:
        found.update(info[4][0] for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET))
    except OSError:
        pass
    # The route lookup sends no packet; it only reveals which adapter would be used.
    for probe in ("192.168.255.254", "10.255.255.254", "172.31.255.254"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((probe, 9))
                found.add(s.getsockname()[0])
        except OSError:
            pass
    return sorted(ip for ip in found if is_home_address(ip) and not ip.startswith("127."))


def is_home_address(ip: str) -> bool:
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if address.version != 4:
        return False
    return any(address in ipaddress.ip_network(net) for net in
               ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "127.0.0.0/8"))


def same_home_network(ip: str, own: list[str]) -> bool:
    """Private address on the same /24 as one of this PC's adapters (normal home router)."""
    if not is_home_address(ip):
        return False
    return ip.startswith("127.") or ip.rsplit(".", 1)[0] in {x.rsplit(".", 1)[0] for x in own}


def derive(password: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, KDF_ROUNDS)


def mac(key: bytes, *parts) -> bytes:
    return hmac.new(key, b"|".join(p if isinstance(p, bytes) else str(p).encode() for p in parts), hashlib.sha256).digest()


def xor(a: bytes, b: bytes) -> bytes:
    return bytes(x ^ y for x, y in zip(a, b))


def request_json(host: str, port: int, method: str, path: str, body=None, key: str = "", timeout: float = 5) -> dict:
    conn = http.client.HTTPConnection(host, port, timeout=timeout)
    try:
        headers = {"Content-Type": "application/json"}
        if key:
            headers["Authorization"] = "Bearer " + key
        conn.request(method, path, None if body is None else json.dumps(body).encode("utf-8"), headers)
        response = conn.getresponse()
        data = json.loads(response.read(MAX_BODY).decode("utf-8") or "{}")
        if not isinstance(data, dict):
            raise ApiError(502, "رد غير صالح من الجهاز الآخر")
        if response.status >= 400:
            raise ApiError(response.status, str(data.get("error") or response.status)[:200], str(data.get("code") or ""))
        return data
    finally:
        conn.close()


class Node:
    def __init__(self, state_dir: Path, local_port=LOCAL_PORT, peer_port=PEER_PORT, discovery_port=DISCOVERY_PORT,
                 upstreams=None, peer_bind="0.0.0.0", discovery_targets=None):
        self.local_port, self.peer_port, self.discovery_port = local_port, peer_port, discovery_port
        self.peer_bind, self.discovery_targets = peer_bind, discovery_targets
        self.upstreams = dict(upstreams or UPSTREAMS)
        self.lock = threading.RLock()
        self.gpu = threading.BoundedSemaphore(1)
        self.device_id = self._load_device_id(state_dir)
        self.device_name = clean_name(socket.gethostname(), "PC")
        self.caps = {"llama": [], "ollama": [], "lms": [], "voice": False}
        self.peer_server = None
        self.discovery_socket = None
        self.local_server = None
        self.generation = 0
        self._reset()

    @staticmethod
    def _load_device_id(state_dir: Path) -> str:
        """Stable ID, so a model picked from another PC stays selected after restarts."""
        path = state_dir / "device-id"
        try:
            value = path.read_text(encoding="utf-8").strip()
            if re.fullmatch(r"[0-9a-f]{12}", value):
                return value
        except OSError:
            pass
        value = uuid.uuid4().hex[:12]
        state_dir.mkdir(parents=True, exist_ok=True)
        path.write_text(value, encoding="utf-8")
        return value

    def _reset(self, notice: str = ""):
        self.generation += 1
        self.role = None
        self.net_name = ""
        self.key = ""
        self.share = True
        self.password = None  # (salt, derived) on the host only
        self.members: dict[str, dict] = {}
        self.host_addr = None
        self.host_online = True
        self.nonces: dict[str, float] = {}
        self.departed: set[str] = set()  # said goodbye: a late heartbeat must not bring them back
        self.attempts: dict[str, list[float]] = {}
        self.notice = notice

    # ── capabilities ──
    def discover_caps(self) -> dict:
        found = {}

        def get(kind, path):
            try:
                found[kind] = request_json("127.0.0.1", self.upstreams[kind], "GET", path, timeout=2)
            except (OSError, ValueError, ApiError, http.client.HTTPException):
                pass

        # In parallel: on Windows a closed port takes about two seconds to refuse.
        threads = [threading.Thread(target=get, args=probe, daemon=True) for probe in
                   (("ollama", "/api/tags"), ("llama", "/v1/models"), ("lms", "/v1/models"), ("voice", "/health"))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(3)
        caps = {"llama": [], "ollama": [], "lms": [], "voice": bool(found.get("voice", {}).get("ok"))}
        caps["ollama"] = [m.get("name") for m in found.get("ollama", {}).get("models", [])
                          if isinstance(m, dict) and not m.get("remote_host")]
        for kind in ("llama", "lms"):
            data = found.get(kind, {})
            caps[kind] = [m.get("id") for m in (data.get("data") or data.get("models") or []) if isinstance(m, dict)]
        return self.clean_caps(caps)

    @staticmethod
    def clean_caps(value) -> dict:
        value = value if isinstance(value, dict) else {}
        out = {}
        for kind in ("llama", "ollama", "lms"):
            names = value.get(kind) if isinstance(value.get(kind), list) else []
            out[kind] = [n for n in names if isinstance(n, str) and 0 < len(n) <= 300 and not SKIP_MODELS.search(n)][:40]
        out["voice"] = value.get("voice") is True
        return out

    def shared_caps(self) -> dict:
        return self.caps if self.share else self.clean_caps({})

    # ── host / join / leave ──
    def host(self, name, device, password, share=True):
        with self.lock:
            if self.role:
                raise ApiError(409, "اقفل أو اخرج من الشبكة الحالية الأول")
            record = self._password_record(password)
            self.device_name = clean_name(device, self.device_name)
            self._reset()
            self.role, self.share, self.password = "host", share is not False, record
            self.net_name = clean_name(name, self.device_name)
            self.key = secrets.token_hex(32)
        try:
            self.caps = self.discover_caps()
            self._open_peer_server()
            self._open_discovery()
        except OSError:
            self.leave()
            raise ApiError(500, "تعذر فتح منافذ الشبكة (8901/8902). اقفل أي نسخة تانية من البرنامج")
        self._start_loop()

    @staticmethod
    def _password_record(password):
        if password is None:
            return None
        if not isinstance(password, str) or not 4 <= len(password) <= 64:
            raise ApiError(400, "كلمة السر من 4 إلى 64 حرف")
        salt = secrets.token_bytes(16)
        return salt, derive(password, salt)

    def set_password(self, password):
        with self.lock:
            if self.role != "host":
                raise ApiError(409, "صاحب الهوست بس يقدر يغير كلمة السر")
            self.password = self._password_record(password)

    def join(self, ip, port, password, device, share=True):
        if self.role:
            raise ApiError(409, "اقفل أو اخرج من الشبكة الحالية الأول")
        if not isinstance(ip, str) or not same_home_network(ip, local_ips()):
            raise ApiError(403, "الهوست لازم يكون على نفس شبكة البيت")
        if not isinstance(port, int) or not 1 <= port <= 65535:
            raise ApiError(400, "منفذ غير صالح")
        self.device_name = clean_name(device, self.device_name)
        try:
            hello = request_json(ip, port, "GET", "/hello")
            proof, wrap_key = "", None
            if hello.get("locked"):
                if not isinstance(password, str) or not password:
                    raise ApiError(403, "الهوست ده محتاج كلمة سر", "password")
                derived = derive(password, bytes.fromhex(hello["salt"]))
                proof = mac(derived, "join", hello["nonce"], self.device_id).hex()
                wrap_key = mac(derived, "key", hello["nonce"])
            self.share = share is not False
            self.caps = self.discover_caps()
            self._open_peer_server()  # before joining, so other members can reach us at once
            reply = request_json(ip, port, "POST", "/join", {"id": self.device_id, "name": self.device_name,
                "port": self.peer_port, "nonce": hello.get("nonce", ""), "proof": proof, "caps": self.shared_caps()}, timeout=10)
            key = bytes.fromhex(reply["key"])
            with self.lock:
                self.key = (xor(key, wrap_key) if wrap_key else key).hex()
                self.role, self.net_name, self.host_addr = "member", clean_name(reply.get("name"), "Host"), (ip, port)
                self.host_online, self.notice = True, ""
                self._take_roster(reply.get("members"))
        except ApiError:
            self._close_peer_server()
            raise
        except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException):
            self._close_peer_server()
            raise ApiError(502, "مقدرناش نوصل للهوست. اتأكد إن الجهازين على نفس الشبكة وإن Windows Firewall سامح للبرنامج")
        self._start_loop()

    def leave(self, notice: str = ""):
        with self.lock:
            if self.role == "member":
                try:
                    request_json(*self.host_addr, "POST", "/bye", {"id": self.device_id}, self.key, timeout=2)
                except (OSError, ValueError, ApiError, http.client.HTTPException):
                    pass
        self._close_discovery()
        self._close_peer_server()
        with self.lock:
            self._reset(notice)

    # ── roster ──
    def roster(self) -> list[dict]:
        with self.lock:
            me = {"id": self.device_id, "name": self.device_name, "ip": "", "port": self.peer_port,
                  "host": True, "caps": self.shared_caps()}
            return [me] + [{"id": k, "name": v["name"], "ip": v["ip"], "port": v["port"], "host": False, "caps": v["caps"]}
                           for k, v in self.members.items()]

    def _take_roster(self, rows):
        members = {}
        for row in rows if isinstance(rows, list) else []:
            if not isinstance(row, dict) or row.get("id") == self.device_id or not re.fullmatch(r"[0-9a-f]{12}", str(row.get("id"))):
                continue
            ip = self.host_addr[0] if row.get("host") else str(row.get("ip"))
            port = row.get("port")
            if not is_home_address(ip) or not isinstance(port, int):
                continue
            members[row["id"]] = {"name": clean_name(row.get("name"), "PC"), "ip": ip, "port": port,
                                  "host": row.get("host") is True, "caps": self.clean_caps(row.get("caps"))}
        self.members = members

    def _start_loop(self):
        generation = self.generation

        def loop():
            while generation == self.generation:
                try:
                    self.tick()
                except Exception as exc:  # the heartbeat must survive any single failure
                    print("[lan] retry:", type(exc).__name__, flush=True)
                time.sleep(BEAT_SECONDS)
        threading.Thread(target=loop, daemon=True).start()

    def tick(self):
        self.caps = self.discover_caps()
        with self.lock:
            role, generation = self.role, self.generation
            if role == "host":
                cutoff = time.time() - MEMBER_TTL
                self.members = {k: v for k, v in self.members.items() if v["seen"] >= cutoff}
                return
        if role != "member":
            return
        try:
            reply = request_json(*self.host_addr, "POST", "/beat",
                {"id": self.device_id, "name": self.device_name, "port": self.peer_port, "caps": self.shared_caps()}, self.key)
        except ApiError as exc:
            if exc.status == 401 and generation == self.generation:
                self.leave("الهوست اتقفل واتعمل من جديد — ادخل تاني")
            return
        except (OSError, ValueError, http.client.HTTPException):
            self.host_online = False
            return
        with self.lock:
            if generation == self.generation:
                self.host_online = True
                self._take_roster(reply.get("members"))

    # ── host side of join/beat ──
    def hello(self) -> dict:
        with self.lock:
            if self.role != "host":
                raise ApiError(404, "مفيش هوست هنا")
            now = time.time()
            self.nonces = {k: v for k, v in self.nonces.items() if now - v < 60}
            if len(self.nonces) >= 64:
                raise ApiError(429, "محاولات كتير، استنى دقيقة")
            nonce = secrets.token_hex(16)
            self.nonces[nonce] = now
            return {"name": self.net_name, "locked": bool(self.password), "nonce": nonce,
                    "salt": self.password[0].hex() if self.password else ""}

    def accept(self, body: dict, ip: str) -> dict:
        with self.lock:
            if self.role != "host":
                raise ApiError(404, "مفيش هوست هنا")
            now = time.time()
            recent = [t for t in self.attempts.get(ip, []) if now - t < 60]
            self.attempts[ip] = recent + [now]
            if len(recent) >= 8:
                raise ApiError(429, "محاولات كتير، استنى دقيقة")
            member_id, port = str(body.get("id")), body.get("port")
            if not re.fullmatch(r"[0-9a-f]{12}", member_id) or member_id == self.device_id or not isinstance(port, int):
                raise ApiError(400, "بيانات جهاز غير صالحة")
            nonce = str(body.get("nonce"))
            fresh = self.nonces.pop(nonce, None)
            key = bytes.fromhex(self.key)
            if self.password:
                derived = self.password[1]
                if fresh is None or not hmac.compare_digest(str(body.get("proof")), mac(derived, "join", nonce, member_id).hex()):
                    raise ApiError(403, "كلمة السر غلط", "password")
                key = xor(key, mac(derived, "key", nonce))
            if member_id not in self.members and len(self.members) >= MAX_MEMBERS:
                raise ApiError(403, "الهوست مليان")
            self.members[member_id] = {"name": clean_name(body.get("name"), "PC"), "ip": ip, "port": port,
                                       "caps": self.clean_caps(body.get("caps")), "seen": now}
            self.departed.discard(member_id)
            return {"key": key.hex(), "name": self.net_name, "members": self.roster()}

    def beat(self, body: dict, ip: str) -> dict:
        with self.lock:
            if str(body.get("id")) in self.departed:
                raise ApiError(403, "الجهاز خرج من الشبكة")
            member = self.members.get(str(body.get("id")))
            if not member:
                # Still holds the network key (e.g. the host PC slept), so take it back.
                member_id = str(body.get("id"))
                if not re.fullmatch(r"[0-9a-f]{12}", member_id) or len(self.members) >= MAX_MEMBERS:
                    raise ApiError(401, "غير مسموح")
                member = self.members[member_id] = {"name": "PC"}
            member.update(ip=ip, seen=time.time(), caps=self.clean_caps(body.get("caps")),
                          port=body.get("port") if isinstance(body.get("port"), int) else PEER_PORT,
                          name=clean_name(body.get("name"), member["name"]))
            return {"members": self.roster()}

    # ── status for the popup ──
    def status(self) -> dict:
        with self.lock:
            rows = [{"id": self.device_id, "name": self.device_name, "self": True, "host": self.role == "host",
                     "models": self.shared_caps(), "voice": self.caps["voice"]}]
            rows += [{"id": k, "name": v["name"], "self": False, "host": bool(v.get("host")),
                      "models": v["caps"], "voice": v["caps"]["voice"]} for k, v in self.members.items()]
            return {"app": "ArabicDubLan", "role": self.role, "name": self.net_name, "device": self.device_name,
                    "share": self.share, "locked": bool(self.password), "host_online": self.host_online,
                    "address": [f"{ip}:{self.peer_port}" for ip in local_ips()] if self.role == "host" else [],
                    "members": rows if self.role else [], "notice": self.notice}

    def find(self) -> list[dict]:
        targets = self.discovery_targets or ["255.255.255.255"] + [ip.rsplit(".", 1)[0] + ".255" for ip in local_ips()]
        found = {}
        own = local_ips()
        sockets = []
        try:
            for source in ([""] if self.discovery_targets else own or [""]):
                sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                sockets.append(sock)
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                try:
                    sock.bind((source, 0))
                except OSError:
                    continue
                for target in targets:
                    try:
                        sock.sendto(MAGIC, (target, self.discovery_port))
                    except OSError:
                        pass
            deadline = time.monotonic() + 1.5
            while time.monotonic() < deadline:
                ready, _, _ = select.select(sockets, [], [], 0.2)
                for sock in ready:
                    try:
                        raw, (ip, _) = sock.recvfrom(2048)
                        data = json.loads(raw.decode("utf-8"))
                    except (OSError, ValueError):
                        continue
                    if (isinstance(data, dict) and data.get("app") == "ArabicDubLan" and isinstance(data.get("port"), int)
                            and data.get("id") != self.device_id and same_home_network(ip, own)):
                        found[data.get("id")] = {"ip": ip, "port": data["port"], "locked": data.get("locked") is True,
                                                 "name": clean_name(data.get("name"), "Host")}
        finally:
            for sock in sockets:
                sock.close()
        return list(found.values())

    # ── sockets ──
    def _open_peer_server(self):
        if self.peer_server:
            return
        server = Server((self.peer_bind, self.peer_port), PeerHandler, self)
        self.peer_port = server.server_address[1]
        self.peer_server = server
        threading.Thread(target=server.serve_forever, args=(0.2,), daemon=True).start()

    def _close_peer_server(self):
        server, self.peer_server = self.peer_server, None
        if server:
            server.shutdown()
            server.server_close()

    def _open_discovery(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.bind((self.peer_bind, self.discovery_port))
        sock.settimeout(0.3)
        self.discovery_port = sock.getsockname()[1]
        self.discovery_socket = sock

        def answer():
            while self.discovery_socket is sock:
                try:
                    data, (ip, port) = sock.recvfrom(64)
                    if self.discovery_socket is sock and data == MAGIC and same_home_network(ip, local_ips()):
                        sock.sendto(json.dumps({"app": "ArabicDubLan", "id": self.device_id, "name": self.net_name,
                            "port": self.peer_port, "locked": bool(self.password)}).encode("utf-8"), (ip, port))
                except socket.timeout:
                    continue
                except OSError:
                    continue
            sock.close()
        self.discovery_thread = threading.Thread(target=answer, daemon=True)
        self.discovery_thread.start()

    def _close_discovery(self):
        sock, self.discovery_socket = self.discovery_socket, None
        if sock:
            self.discovery_thread.join(timeout=2)  # free the port before a new host opens it

    def start_local(self):
        server = Server(("127.0.0.1", self.local_port), LocalHandler, self)
        self.local_port = server.server_address[1]
        self.local_server = server
        threading.Thread(target=server.serve_forever, args=(0.2,), daemon=True).start()

    def close(self):
        self.leave()
        if self.local_server:
            self.local_server.shutdown()
            self.local_server.server_close()

    # ── relay targets ──
    def voice_device(self, wanted: str) -> str:
        with self.lock:
            if wanted != "auto" and (wanted == self.device_id or wanted in self.members):
                return wanted
            if self.caps["voice"]:
                return self.device_id
            return next((k for k, v in self.members.items() if v["caps"]["voice"]), self.device_id)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32
    allow_reuse_address = os.name != "nt"

    def __init__(self, address, handler, node: Node):
        self.node = node
        self.slots = threading.BoundedSemaphore(48)
        super().__init__(address, handler)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        pass  # a caller that hangs up (cancelled translation) is normal


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # chunked relay: a cut-off reply is an error, never a short answer

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    @property
    def node(self) -> Node:
        return self.server.node  # type: ignore[attr-defined]

    def log_message(self, fmt, *args):
        pass  # never log captions, passwords, or keys

    def send_json(self, status: int, data, headers=()):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.close_connection = True
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(raw)

    def body(self) -> bytes:
        if not (self.headers.get("Content-Type") or "").lower().startswith("application/json"):
            raise ApiError(400, "Content-Type must be application/json")
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = -1
        if not 0 < size <= MAX_BODY:
            raise ApiError(400, "حجم الطلب غير مسموح")
        return self.rfile.read(size)

    def json_body(self) -> dict:
        data = json.loads(self.body().decode("utf-8"))
        if not isinstance(data, dict):
            raise ApiError(400, "طلب غير صالح")
        return data

    def handle_api(self):
        try:
            self.route()
        except ApiError as exc:
            self.send_json(exc.status, {"error": str(exc), "code": exc.code},
                           [("Retry-After", "5")] if exc.status == 429 else [])
        except (BrokenPipeError, ConnectionError):
            self.close_connection = True
        except (ValueError, KeyError, TypeError):
            self.send_json(400, {"error": "طلب غير صالح"})

    do_GET = do_POST = handle_api

    def watch_caller(self, conn: http.client.HTTPConnection, done: threading.Event):
        """When the caller hangs up (cancel), cut the upstream call so the model stops."""
        def watch():
            while not done.wait(0.2):
                try:
                    if select.select([self.connection], [], [], 0)[0] and not self.connection.recv(1, socket.MSG_PEEK):
                        break
                except OSError:
                    break
            if not done.is_set() and conn.sock:
                try:
                    conn.sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
        threading.Thread(target=watch, daemon=True).start()

    def pipe(self, host: str, port: int, path: str, body: bytes | None, key: str, offline: str):
        conn = http.client.HTTPConnection(host, port, timeout=UPSTREAM_TIMEOUT)
        done = threading.Event()
        started = False
        try:
            headers = {"Content-Type": "application/json"} if body is not None else {}
            if key:
                headers["Authorization"] = "Bearer " + key
            conn.timeout = 4
            conn.connect()
            conn.sock.settimeout(UPSTREAM_TIMEOUT)
            self.watch_caller(conn, done)
            conn.request(self.command, path, body, headers)
            response = conn.getresponse()
            self.close_connection = True
            self.send_response(response.status)
            for name in ("Content-Type", "Retry-After"):
                if response.getheader(name):
                    self.send_header(name, response.getheader(name))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Connection", "close")
            self.end_headers()
            started = True
            while True:
                chunk = response.read1(65536)
                if not chunk:
                    break
                self.wfile.write(b"%X\r\n%s\r\n" % (len(chunk), chunk))
                self.wfile.flush()
            if response.length:  # Content-Length reply that ended early
                return
            self.wfile.write(b"0\r\n\r\n")
        except (OSError, http.client.HTTPException):
            self.close_connection = True
            if not started:
                raise ApiError(503, offline)
        finally:
            done.set()
            conn.close()

    def serve_upstream(self, kind: str, path: str):
        """Call a model/voice service that runs on THIS PC."""
        if (self.command, path) not in ROUTES.get(kind, set()):
            raise ApiError(404, "Not found")
        body = None
        if self.command == "POST":
            body = self.body()
            data = json.loads(body.decode("utf-8"))
            if not isinstance(data, dict):
                raise ApiError(400, "طلب غير صالح")
            if kind != "voice" and data.get("model") not in self.node.caps[kind]:
                self.node.caps = self.node.discover_caps()  # the model may have just been started
                if data.get("model") not in self.node.caps[kind]:
                    raise ApiError(404, "الموديل ده مش متاح على الجهاز المختار")
        gated = self.command == "POST"
        if gated and not self.node.gpu.acquire(timeout=GPU_WAIT):
            raise ApiError(429, "الجهاز مشغول بطلبات تانية")
        try:
            self.pipe("127.0.0.1", self.node.upstreams[kind], "/" + path, body, "",
                      "سيرفر الصوت مش شغال على الجهاز المختار" if kind == "voice" else "برنامج الموديل مش شغال على الجهاز المختار")
        finally:
            if gated:
                self.node.gpu.release()


class PeerHandler(Handler):
    """Faces the home network."""

    def route(self):
        node, ip = self.node, self.client_address[0]
        if not same_home_network(ip, local_ips()):
            raise ApiError(403, "شبكة البيت بس")
        if self.headers.get("Origin"):
            raise ApiError(403, "Forbidden")  # browsers and web pages never talk to this port
        if self.command == "GET" and self.path == "/hello":
            return self.send_json(200, node.hello())
        if self.command == "POST" and self.path == "/join":
            return self.send_json(200, node.accept(self.json_body(), ip))
        key = (self.headers.get("Authorization") or "")[len("Bearer "):]
        if not node.key:
            raise ApiError(503, "الجهاز ده مش داخل شبكة دلوقتي")  # not 401: 401 means a new network replaced yours
        if not hmac.compare_digest(key.encode(), node.key.encode()):
            raise ApiError(401, "غير مسموح")
        if self.command == "POST" and self.path in ("/beat", "/bye") and node.role == "host":
            body = self.json_body()
            if self.path == "/beat":
                return self.send_json(200, node.beat(body, ip))
            with node.lock:
                node.departed.add(str(body.get("id")))
                node.members.pop(str(body.get("id")), None)
            return self.send_json(200, {"ok": True})
        match = re.fullmatch(r"/relay/(ollama|llama|lms|voice)/([a-z0-9/]+)", self.path)
        if not match:
            raise ApiError(404, "Not found")
        if not node.share:
            raise ApiError(403, "صاحب الجهاز موقف مشاركة موديلاته")
        self.serve_upstream(*match.groups())


class LocalHandler(Handler):
    """Faces only the extension on this PC."""

    def route(self):
        node = self.node
        origin = self.headers.get("Origin") or ""
        # The custom header cannot be sent by a web page without a CORS preflight, which is never granted.
        if (self.headers.get("Host") not in (f"127.0.0.1:{node.local_port}", f"localhost:{node.local_port}")
                or self.headers.get("X-Arabic-Dub") != "1"
                or (origin and not origin.startswith("chrome-extension://"))):
            raise ApiError(403, "Forbidden")
        if self.command == "POST" and self.path == "/update/install":
            sys.path.insert(0, str(Path(__file__).resolve().parent))
            import update
            self.body()  # nothing the caller sends is used
            try:
                return self.send_json(200, update.install(Path(__file__).resolve().parent.parent))
            except update.UpdateError as exc:
                raise ApiError(409, str(exc))
            except Exception:
                raise ApiError(500, "التحديث فشل، وما اتغيرش إصدارك")
        if self.command == "GET" and self.path == "/lan/status":
            return self.send_json(200, node.status())
        if self.command == "POST" and self.path.startswith("/lan/"):
            body = self.json_body()
            if self.path == "/lan/host":
                node.host(body.get("name"), body.get("device"), body.get("password"), body.get("share", True))
            elif self.path == "/lan/password":
                node.set_password(body.get("password"))
            elif self.path == "/lan/join":
                node.join(body.get("ip"), body.get("port"), body.get("password"), body.get("device"), body.get("share", True))
            elif self.path == "/lan/leave":
                node.leave()
            elif self.path == "/lan/find":
                return self.send_json(200, {"hosts": node.find()})
            else:
                raise ApiError(404, "Not found")
            return self.send_json(200, node.status())
        match = re.fullmatch(r"/peer/([0-9a-f]{12})/(ollama|llama|lms)/([a-z0-9/]+)", self.path)
        if match:
            device, kind, path = match.groups()
        else:
            voice = re.fullmatch(r"/voice/(auto|[0-9a-f]{12})/([a-z0-9/]+)", self.path)
            if not voice:
                raise ApiError(404, "Not found")
            device, kind, path = node.voice_device(voice[1]), "voice", voice[2]
        if not node.role:
            raise ApiError(503, "انت مش داخل شبكة البيت. اختار موديل من جهازك")
        if device == node.device_id:
            return self.serve_upstream(kind, path)
        with node.lock:
            member = node.members.get(device)
        if not member:
            raise ApiError(503, "الجهاز المختار مش متصل دلوقتي")
        if (self.command, path) not in ROUTES[kind]:
            raise ApiError(404, "Not found")
        self.pipe(member["ip"], member["port"], f"/relay/{kind}/{path}",
                  self.body() if self.command == "POST" else None, node.key, "الجهاز المختار مش متصل دلوقتي")


def main():
    if os.name == "nt":
        import ctypes
        if ctypes.windll.shell32.IsUserAnAdmin():
            sys.exit("شغّل البرنامج من غير Run as administrator.")
    base = os.environ.get("LOCALAPPDATA")
    node = Node(Path(base) / "ArabicDubLan" if base else Path.home() / ".config" / "arabic-dub-lan")
    try:
        node.start_local()
    except OSError:
        sys.exit("البرنامج شغال بالفعل (المنفذ 8900 مشغول).")
    print("Arabic Dub home network is ready. Keep this window open.", flush=True)
    print("افتح الإضافة > شبكة البيت. سيب النافذة دي مفتوحة.", flush=True)
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        node.close()


if __name__ == "__main__":
    main()
