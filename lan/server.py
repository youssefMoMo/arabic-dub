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
import shutil
import socket
import ssl
import subprocess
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
CLOCK_SKEW = 300  # a signed request is valid for this many seconds, and only once
MAX_NONCES = 20_000


class ApiError(Exception):
    def __init__(self, status: int, message: str, code: str = ""):
        super().__init__(message)
        self.status, self.code = status, code


def clean_name(value, fallback: str) -> str:
    if not isinstance(value, str):
        return fallback
    return "".join(c for c in value.strip() if c.isprintable())[:40] or fallback


# ── local networks ──
# Real adapters only, each with its own prefix length. VPN, tunnel, container and other
# virtual adapters are left out so that sharing never reaches a network that is not at home.
WINDOWS_QUERY = (
    "$up = Get-NetAdapter -IncludeHidden | Where-Object { $_.Status -eq 'Up' -and "
    "$_.Name -notmatch 'Default Switch|WSL' -and ($_.HardwareInterface -or "
    "$_.InterfaceDescription -match 'Hyper-V Virtual Ethernet|Wi-Fi Direct|Multiplexor|Network Bridge') }; "
    "Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred | "
    "Where-Object { @($up.ifIndex) -contains $_.InterfaceIndex } | "
    "ForEach-Object { '{0}/{1}' -f $_.IPAddress, $_.PrefixLength }"
)
NETWORK_TTL = 30
PRIVATE_BLOCKS = tuple(ipaddress.ip_network(net) for net in
                       ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16"))
_networks: list[ipaddress.IPv4Interface] | None = None
_networks_at = 0.0
_networks_lock = threading.Lock()


def usable_interfaces(values) -> list[ipaddress.IPv4Interface]:
    """Keep "address/prefix" entries that describe a private network with other hosts on it."""
    found = set()
    for value in values:
        try:
            item = ipaddress.IPv4Interface(value.strip())
        except ValueError:
            continue
        # /31 and /32 have no neighbours; a mask wider than its private block would reach public addresses.
        if item.network.prefixlen <= 30 and any(item.network.subnet_of(block) for block in PRIVATE_BLOCKS):
            found.add(item)
    return sorted(found)


def query_networks() -> list[ipaddress.IPv4Interface] | None:
    """Ask the operating system. None means the question failed, which is not the same as "no network"."""
    try:
        if os.name != "nt":
            return None  # the project runs on Windows only
        done = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_QUERY],
                              capture_output=True, text=True, timeout=20, check=True,
                              creationflags=subprocess.CREATE_NO_WINDOW)
        return usable_interfaces(done.stdout.split())
    except (OSError, subprocess.SubprocessError):
        return None


def _refresh_networks():
    global _networks, _networks_at
    with _networks_lock:
        found = query_networks()
        if found is not None:
            _networks = found
        _networks_at = time.monotonic()


def local_networks(fresh: bool = False) -> list[ipaddress.IPv4Interface]:
    """Cached, because the query takes a second on Windows and the popup waits 1.5 s for status.

    A stale answer is returned at once while a new one is fetched. With no answer at all the
    list is empty, so other PCs are refused rather than guessed at.
    """
    global _networks_at
    if fresh or _networks is None:
        _refresh_networks()
    elif time.monotonic() - _networks_at > NETWORK_TTL:
        _networks_at = time.monotonic()
        threading.Thread(target=_refresh_networks, daemon=True).start()
    return list(_networks or [])


def is_home_address(ip: str) -> bool:
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    if address.version != 4:
        return False
    return any(address in ipaddress.ip_network(net) for net in
               ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "127.0.0.0/8"))


def same_home_network(ip: str, networks: list[ipaddress.IPv4Interface]) -> bool:
    """Private address inside the real subnet of one of this PC's adapters."""
    if not is_home_address(ip):
        return False
    address = ipaddress.IPv4Address(ip)
    return address.is_loopback or any(address in item.network for item in networks)


def require_network(networks):
    if not networks:
        raise ApiError(503, "مقدرناش نلاقي شبكة بيت متصلة (Wi-Fi أو كابل). اتأكد من الاتصال وجرّب تاني")


def discovery_plan(networks) -> list[tuple[str, list[str]]]:
    """(source address, targets): each adapter announces only on its own subnet."""
    return [(str(item.ip), ["255.255.255.255", str(item.network.broadcast_address)]) for item in networks] \
        or [("", ["255.255.255.255"])]


def derive(password: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, KDF_ROUNDS)


def mac(key: bytes, *parts) -> bytes:
    return hmac.new(key, b"|".join(p if isinstance(p, bytes) else str(p).encode() for p in parts), hashlib.sha256).digest()


# ── TLS between PCs ──
# Each PC has its own self-signed certificate. There is no certificate authority on a home
# network, so the caller pins the SHA-256 fingerprint: it learns the host's during join
# (bound into the password proof) and everyone else's from the host's roster.
def find_openssl() -> str:
    """openssl from PATH, or the copy that ships with Git for Windows (a project requirement)."""
    found = shutil.which("openssl")
    if found:
        return found
    roots = [os.environ.get("ProgramFiles", ""), os.environ.get("ProgramFiles(x86)", ""),
             os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs")]
    candidates = [Path(root) / "Git" for root in roots if root]
    git = shutil.which("git")
    if git:
        candidates.insert(0, Path(git).resolve().parent.parent)
    for base in candidates:
        for tail in ("usr/bin/openssl.exe", "mingw64/bin/openssl.exe"):
            if (base / tail).is_file():
                return str(base / tail)
    raise ApiError(500, "مش لاقي openssl لعمل شهادة التشفير. ثبّت Git for Windows وشغّل start-lan.bat من جديد")


def certificate(state_dir: Path) -> tuple[ssl.SSLContext, str]:
    """Server TLS context and fingerprint. The key is created once and never leaves this PC."""
    cert, key, config = state_dir / "tls-cert.pem", state_dir / "tls-key.pem", state_dir / "tls.cnf"
    for attempt in (1, 2):
        if not (cert.is_file() and key.is_file()):
            state_dir.mkdir(parents=True, exist_ok=True)
            config.write_text("[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=ArabicDubLan\n", encoding="ascii")
            try:
                # Relative names with cwd: Git's openssl mishandles non-ASCII Windows user folders.
                subprocess.run([find_openssl(), "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256",
                                "-days", "3650", "-config", config.name, "-keyout", key.name, "-out", cert.name],
                               cwd=state_dir, check=True, capture_output=True, timeout=60)
                os.chmod(key, 0o600)
            except (OSError, subprocess.SubprocessError):
                raise ApiError(500, "تعذر عمل شهادة التشفير، فشبكة البيت مش هتشتغل من غيرها")
        try:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            context.load_cert_chain(cert, key)
            der = ssl.PEM_cert_to_DER_cert(cert.read_text(encoding="ascii"))
            return context, hashlib.sha256(der).hexdigest()
        except (OSError, ValueError):
            if attempt == 2:
                break
            cert.unlink(missing_ok=True)  # a half-written file from an interrupted first run
            key.unlink(missing_ok=True)
    raise ApiError(500, "شهادة التشفير تالفة. امسح فولدر ArabicDubLan من LOCALAPPDATA وجرّب تاني")


class PinMismatch(OSError):
    pass


class PinnedConnection(http.client.HTTPSConnection):
    """HTTPS that trusts exactly one certificate. Nothing is sent before the check.

    pin="" is used once, for the first contact with a host; the fingerprint seen is kept.
    """

    def __init__(self, host: str, port: int, pin: str, timeout: float):
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE  # replaced by the fingerprint check below
        super().__init__(host, port, timeout=timeout, context=context)
        self.pin, self.fingerprint = pin, ""

    def connect(self):
        super().connect()
        self.fingerprint = hashlib.sha256(self.sock.getpeercert(binary_form=True)).hexdigest()
        if self.pin and not hmac.compare_digest(self.pin, self.fingerprint):
            self.close()
            raise PinMismatch("certificate fingerprint changed")


def signature(key: str, method: str, path: str, target: str, stamp: str, nonce: str, body: bytes) -> str:
    return mac(bytes.fromhex(key), method, path, target, stamp, nonce, hashlib.sha256(body).hexdigest()).hex()


def signed_headers(key: str, method: str, path: str, target: str, body: bytes) -> dict:
    """The key itself is never sent; the signature covers one request to one PC."""
    stamp, nonce = str(int(time.time())), secrets.token_hex(16)
    return {"X-AD-Time": stamp, "X-AD-Nonce": nonce,
            "X-AD-Sig": signature(key, method, path, target, stamp, nonce, body)}


def read_json(response) -> dict:
    data = json.loads(response.read(MAX_BODY).decode("utf-8") or "{}")
    if not isinstance(data, dict):
        raise ApiError(502, "رد غير صالح من الجهاز الآخر")
    if response.status >= 400:
        raise ApiError(response.status, str(data.get("error") or response.status)[:200], str(data.get("code") or ""))
    return data


def request_json(host: str, port: int, method: str, path: str, timeout: float = 5) -> dict:
    """Plain HTTP, for the model and voice services on 127.0.0.1 only."""
    conn = http.client.HTTPConnection(host, port, timeout=timeout)
    try:
        conn.request(method, path)
        return read_json(conn.getresponse())
    finally:
        conn.close()


def peer_request(address, pin: str, method: str, path: str, body=None, key: str = "", target: str = "",
                 timeout: float = 5) -> tuple[dict, str]:
    """One TLS request to another PC. Returns the reply and the certificate fingerprint seen."""
    conn = PinnedConnection(address[0], address[1], pin, timeout)
    try:
        raw = b"" if body is None else json.dumps(body).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if key:
            headers.update(signed_headers(key, method, path, target, raw))
        conn.request(method, path, raw if body is not None else None, headers)
        return read_json(conn.getresponse()), conn.fingerprint
    finally:
        conn.close()


def valid_fingerprint(value) -> bool:
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


class Node:
    def __init__(self, state_dir: Path, local_port=LOCAL_PORT, peer_port=PEER_PORT, discovery_port=DISCOVERY_PORT,
                 upstreams=None, peer_bind="0.0.0.0", discovery_targets=None):
        self.local_port, self.peer_port, self.discovery_port = local_port, peer_port, discovery_port
        self.peer_bind, self.discovery_targets = peer_bind, discovery_targets
        self.upstreams = dict(upstreams or UPSTREAMS)
        self.lock = threading.RLock()
        self.gpu = threading.BoundedSemaphore(1)
        self.state_dir = state_dir
        self.tls, self.fingerprint = None, ""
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
        self.share = False  # sharing is opt-in
        self.password = None  # (salt, derived) on the host only
        self.host_id, self.host_pin = "", ""
        self.seen: dict[str, float] = {}  # request signatures already used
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
    def host(self, name, device, password, share=False):
        with self.lock:
            if self.role:
                raise ApiError(409, "اقفل أو اخرج من الشبكة الحالية الأول")
            record = self._password_record(password)
            require_network(local_networks())
            self.device_name = clean_name(device, self.device_name)
            self._reset()
            self.role, self.share, self.password = "host", share is True, record
            self.net_name = clean_name(name, self.device_name)
            self.key = secrets.token_hex(32)
        try:
            self.caps = self.discover_caps()
            self._open_peer_server()
            self._open_discovery()
        except ApiError:
            self.leave()
            raise
        except OSError:
            self.leave()
            raise ApiError(500, "تعذر فتح منافذ الشبكة (8901/8902). اقفل أي نسخة تانية من البرنامج")
        self._start_loop()

    @staticmethod
    def _password_record(password):
        if password is None:
            return None
        if not isinstance(password, str) or not 12 <= len(password) <= 64:
            raise ApiError(400, "كلمة السر من 12 إلى 64 حرف")
        if len(set(password)) < 6 or password.isdigit():
            raise ApiError(400, "كلمة السر ضعيفة: استخدم 6 حروف مختلفة على الأقل ومش أرقام بس (الأفضل عبارة من كذا كلمة)")
        salt = secrets.token_bytes(16)
        return salt, derive(password, salt)

    def set_password(self, password):
        with self.lock:
            if self.role != "host":
                raise ApiError(409, "صاحب الهوست بس يقدر يغير كلمة السر")
            self.password = self._password_record(password)
            # New key: everyone who got in under the old password has to join again.
            self.key = secrets.token_hex(32)
            self.members, self.departed, self.seen = {}, set(), {}

    def join(self, ip, port, password, device, share=False):
        if self.role:
            raise ApiError(409, "اقفل أو اخرج من الشبكة الحالية الأول")
        networks = local_networks(fresh=True)
        require_network(networks)
        if not isinstance(ip, str) or not same_home_network(ip, networks):
            raise ApiError(403, "الهوست لازم يكون على نفس شبكة البيت")
        if not isinstance(port, int) or not 1 <= port <= 65535:
            raise ApiError(400, "منفذ غير صالح")
        self.device_name = clean_name(device, self.device_name)
        self._load_tls()
        try:
            hello, pin = peer_request((ip, port), "", "GET", "/hello")
            host_id = str(hello.get("id"))
            nonce = str(hello.get("nonce", ""))
            proof, derived = "", None
            if hello.get("locked"):
                if not isinstance(password, str) or not password:
                    raise ApiError(403, "الهوست ده محتاج كلمة سر", "password")
                derived = derive(password, bytes.fromhex(hello["salt"]))
                # Both fingerprints are inside the proof, so a man in the middle cannot reuse it.
                proof = mac(derived, "join", nonce, self.device_id, pin, self.fingerprint).hex()
            self.share = share is True
            self.caps = self.discover_caps()
            self._open_peer_server()  # before joining, so other members can reach us at once
            reply, _ = peer_request((ip, port), pin, "POST", "/join", {"id": self.device_id, "name": self.device_name,
                "port": self.peer_port, "fp": self.fingerprint, "nonce": nonce, "proof": proof,
                "caps": self.shared_caps()}, timeout=10)
            # The host must prove that it knows the password too, not just accept ours.
            if derived and not hmac.compare_digest(str(reply.get("proof")), mac(derived, "host", nonce, self.device_id, pin).hex()):
                raise ApiError(403, "الهوست ده ماقدرش يثبت إنه يعرف كلمة السر. متدخلش عليه")
            key = reply["key"]
            bytes.fromhex(key)
            with self.lock:
                self.key, self.host_id, self.host_pin = key, host_id, pin
                self.role, self.net_name, self.host_addr = "member", clean_name(reply.get("name"), "Host"), (ip, port)
                self.host_online, self.notice = True, ""
                self._take_roster(reply.get("members"))
        except ApiError:
            self._close_peer_server()
            raise
        except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException):
            self._close_peer_server()
            raise ApiError(502, "مقدرناش نوصل للهوست بشكل مشفر. اتأكد إن الجهازين على نفس الشبكة وعلى نفس إصدار الإضافة وإن Windows Firewall سامح للبرنامج")
        self._start_loop()

    def leave(self, notice: str = ""):
        with self.lock:
            if self.role == "member":
                try:
                    peer_request(self.host_addr, self.host_pin, "POST", "/bye", {"id": self.device_id},
                                 self.key, self.host_id, timeout=2)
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
                  "host": True, "fp": self.fingerprint, "caps": self.shared_caps()}
            return [me] + [{"id": k, "name": v["name"], "ip": v["ip"], "port": v["port"], "host": False, "fp": v["fp"], "caps": v["caps"]}
                           for k, v in self.members.items()]

    def _take_roster(self, rows):
        members = {}
        for row in rows if isinstance(rows, list) else []:
            if not isinstance(row, dict) or row.get("id") == self.device_id or not re.fullmatch(r"[0-9a-f]{12}", str(row.get("id"))):
                continue
            ip = self.host_addr[0] if row.get("host") else str(row.get("ip"))
            port = row.get("port")
            if not is_home_address(ip) or not isinstance(port, int) or not valid_fingerprint(row.get("fp")):
                continue
            members[row["id"]] = {"name": clean_name(row.get("name"), "PC"), "ip": ip, "port": port,
                                  "host": row.get("host") is True, "fp": row["fp"], "caps": self.clean_caps(row.get("caps"))}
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
            reply, _ = peer_request(self.host_addr, self.host_pin, "POST", "/beat",
                {"id": self.device_id, "name": self.device_name, "port": self.peer_port, "fp": self.fingerprint,
                 "caps": self.shared_caps()}, self.key, self.host_id)
        except ApiError as exc:
            if exc.status == 401 and generation == self.generation:
                self.leave("مفتاح الشبكة اتغير (الهوست اتعمل من جديد أو كلمة السر اتغيرت) — ادخل تاني")
            elif exc.code == "clock":
                self.host_online, self.notice = False, str(exc)
            return
        except (OSError, ValueError, http.client.HTTPException):
            self.host_online = False
            return
        with self.lock:
            if generation == self.generation:
                self.host_online, self.notice = True, ""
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
            return {"id": self.device_id, "name": self.net_name, "locked": bool(self.password), "nonce": nonce,
                    "salt": self.password[0].hex() if self.password else ""}

    def accept(self, body: dict, ip: str) -> dict:
        with self.lock:
            if self.role != "host":
                raise ApiError(404, "مفيش هوست هنا")
            now = time.time()
            recent = [t for t in self.attempts.get(ip, []) if now - t < 60]
            self.attempts[ip] = recent + [now]
            everyone = sum(1 for rows in self.attempts.values() for t in rows if now - t < 60)
            if len(recent) >= 8 or everyone > 40:
                raise ApiError(429, "محاولات كتير، استنى دقيقة")
            member_id, port, fp = str(body.get("id")), body.get("port"), body.get("fp")
            if not re.fullmatch(r"[0-9a-f]{12}", member_id) or member_id == self.device_id or not isinstance(port, int) or not valid_fingerprint(fp):
                raise ApiError(400, "بيانات جهاز غير صالحة")
            nonce = str(body.get("nonce"))
            fresh = self.nonces.pop(nonce, None)
            proof = ""
            if self.password:
                derived = self.password[1]
                expected = mac(derived, "join", nonce, member_id, self.fingerprint, fp).hex()
                if fresh is None or not hmac.compare_digest(str(body.get("proof")).encode(), expected.encode()):
                    raise ApiError(403, "كلمة السر غلط", "password")
                proof = mac(derived, "host", nonce, member_id, self.fingerprint).hex()
            if member_id not in self.members and len(self.members) >= MAX_MEMBERS:
                raise ApiError(403, "الهوست مليان")
            self.members[member_id] = {"name": clean_name(body.get("name"), "PC"), "ip": ip, "port": port, "fp": fp,
                                       "caps": self.clean_caps(body.get("caps")), "seen": now}
            self.departed.discard(member_id)
            return {"key": self.key, "proof": proof, "name": self.net_name, "members": self.roster()}

    def beat(self, body: dict, ip: str) -> dict:
        with self.lock:
            if str(body.get("id")) in self.departed:
                raise ApiError(403, "الجهاز خرج من الشبكة")
            if not valid_fingerprint(body.get("fp")):
                raise ApiError(400, "بيانات جهاز غير صالحة")
            member = self.members.get(str(body.get("id")))
            if not member:
                # Still holds the network key (e.g. the host PC slept), so take it back.
                member_id = str(body.get("id"))
                if not re.fullmatch(r"[0-9a-f]{12}", member_id) or len(self.members) >= MAX_MEMBERS:
                    raise ApiError(401, "غير مسموح")
                member = self.members[member_id] = {"name": "PC"}
            member.update(ip=ip, seen=time.time(), fp=body["fp"], caps=self.clean_caps(body.get("caps")),
                          port=body.get("port") if isinstance(body.get("port"), int) else PEER_PORT,
                          name=clean_name(body.get("name"), member["name"]))
            return {"members": self.roster()}

    # ── request authentication ──
    def authenticate(self, method: str, path: str, headers, body: bytes):
        with self.lock:
            key = self.key
        if not key:
            raise ApiError(503, "الجهاز ده مش داخل شبكة دلوقتي")  # not 401: 401 means a new network replaced yours
        stamp, nonce = headers.get("X-AD-Time") or "", headers.get("X-AD-Nonce") or ""
        sent = (headers.get("X-AD-Sig") or "").encode()
        if not re.fullmatch(r"\d{1,12}", stamp) or not re.fullmatch(r"[0-9a-f]{32}", nonce) \
                or not hmac.compare_digest(sent, signature(key, method, path, self.device_id, stamp, nonce, body).encode()):
            raise ApiError(401, "غير مسموح")
        now = time.time()
        if abs(now - int(stamp)) > CLOCK_SKEW:
            raise ApiError(403, "ساعة الجهازين مش مظبوطة. فعّل ضبط الوقت التلقائي في Windows", "clock")
        with self.lock:
            if len(self.seen) >= MAX_NONCES // 2:
                self.seen = {n: t for n, t in self.seen.items() if t > now}
            if nonce in self.seen:
                raise ApiError(403, "طلب مكرر واترفض")
            if len(self.seen) >= MAX_NONCES:
                raise ApiError(429, "طلبات كتير، استنى شوية")
            self.seen[nonce] = int(stamp) + CLOCK_SKEW

    # ── status for the popup ──
    def status(self) -> dict:
        addresses = [str(item.ip) for item in local_networks()] if self.role == "host" else []
        with self.lock:
            rows = [{"id": self.device_id, "name": self.device_name, "self": True, "host": self.role == "host",
                     "models": self.shared_caps(), "voice": self.caps["voice"]}]
            rows += [{"id": k, "name": v["name"], "self": False, "host": bool(v.get("host")),
                      "models": v["caps"], "voice": v["caps"]["voice"]} for k, v in self.members.items()]
            return {"app": "ArabicDubLan", "role": self.role, "name": self.net_name, "device": self.device_name,
                    "share": self.share, "locked": bool(self.password), "host_online": self.host_online,
                    "address": [f"{ip}:{self.peer_port}" for ip in addresses] if self.role == "host" else [],
                    "members": rows if self.role else [], "notice": self.notice}

    def find(self) -> list[dict]:
        own = local_networks(fresh=True)
        plan = [("", self.discovery_targets)] if self.discovery_targets else discovery_plan(own)
        found = {}
        sockets = []
        try:
            for source, targets in plan:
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
    def _load_tls(self):
        if not self.tls:
            self.tls, self.fingerprint = certificate(self.state_dir)

    def _open_peer_server(self):
        if self.peer_server:
            return
        self._load_tls()  # no certificate, no listener: there is no unencrypted fallback
        server = Server((self.peer_bind, self.peer_port), PeerHandler, self, self.tls)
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
                    if self.discovery_socket is sock and data == MAGIC and same_home_network(ip, local_networks()):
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

    def __init__(self, address, handler, node: Node, tls: ssl.SSLContext | None = None):
        self.node, self.tls = node, tls
        self.slots = threading.BoundedSemaphore(48)
        super().__init__(address, handler)

    def get_request(self):
        sock, address = super().get_request()
        if self.tls:  # the handshake runs in the request thread, so a slow caller blocks nobody
            sock = self.tls.wrap_socket(sock, server_side=True, do_handshake_on_connect=False)
        return sock, address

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
        if self.raw_body is None:
            self.raw_body = self._read_body()
        return self.raw_body

    def _read_body(self) -> bytes:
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
        self.raw_body = None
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
                    # socket.socket.recv peeks the raw TCP stream; SSLSocket.recv refuses flags.
                    if select.select([self.connection], [], [], 0)[0] and not socket.socket.recv(self.connection, 1, socket.MSG_PEEK):
                        break
                except OSError:
                    break
            if not done.is_set() and conn.sock:
                try:
                    socket.socket.shutdown(conn.sock, socket.SHUT_RDWR)
                except OSError:
                    pass
        threading.Thread(target=watch, daemon=True).start()

    def pipe(self, host: str, port: int, path: str, body: bytes | None, offline: str,
             pin: str = "", key: str = "", target: str = ""):
        """Stream one request. With a pin it goes to another PC over TLS, signed."""
        conn = (PinnedConnection(host, port, pin, UPSTREAM_TIMEOUT) if pin
                else http.client.HTTPConnection(host, port, timeout=UPSTREAM_TIMEOUT))
        done = threading.Event()
        started = False
        try:
            headers = {"Content-Type": "application/json"} if body is not None else {}
            if key:
                headers.update(signed_headers(key, self.command, path, target, body or b""))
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
            self.pipe("127.0.0.1", self.node.upstreams[kind], "/" + path, body,
                      "سيرفر الصوت مش شغال على الجهاز المختار" if kind == "voice" else "برنامج الموديل مش شغال على الجهاز المختار")
        finally:
            if gated:
                self.node.gpu.release()


class PeerHandler(Handler):
    """Faces the home network. TLS only."""

    def setup(self):
        self.request.settimeout(10)
        self.request.do_handshake()
        super().setup()

    def route(self):
        node, ip = self.node, self.client_address[0]
        if not same_home_network(ip, local_networks()):
            raise ApiError(403, "شبكة البيت بس")
        if self.headers.get("Origin"):
            raise ApiError(403, "Forbidden")  # browsers and web pages never talk to this port
        if self.command == "GET" and self.path == "/hello":
            return self.send_json(200, node.hello())
        if self.command == "POST" and self.path == "/join":
            return self.send_json(200, node.accept(self.json_body(), ip))
        node.authenticate(self.command, self.path, self.headers, self.body() if self.command == "POST" else b"")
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
                node.host(body.get("name"), body.get("device"), body.get("password"), body.get("share", False))
            elif self.path == "/lan/password":
                node.set_password(body.get("password"))
            elif self.path == "/lan/join":
                node.join(body.get("ip"), body.get("port"), body.get("password"), body.get("device"), body.get("share", False))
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
                  self.body() if self.command == "POST" else None, "الجهاز المختار مش متصل دلوقتي",
                  member["fp"], node.key, device)


def main():
    if os.name == "nt":
        import ctypes
        if ctypes.windll.shell32.IsUserAnAdmin():
            sys.exit("شغّل البرنامج من غير Run as administrator.")
    base = os.environ.get("LOCALAPPDATA")
    node = Node(Path(base) / "ArabicDubLan" if base else Path.home() / ".config" / "arabic-dub-lan")
    threading.Thread(target=local_networks, daemon=True).start()  # warm the cache before the first status call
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
