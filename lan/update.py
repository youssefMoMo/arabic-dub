"""Signed updater for Arabic Dub (standard library only).

Installs only the latest release of the official repository, and only when the
package carries a valid signature from the developer's private key.
The caller chooses nothing: no URL, no version, no file names.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import threading
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

REPO = "youssefMoMo/arabic-dub"
API_URL = f"https://api.github.com/repos/{REPO}/releases/latest"
DOWNLOAD_PREFIX = f"https://github.com/{REPO}/releases/download/"
PACKAGE, SIGNATURE = "arabic-dub-update.zip", "arabic-dub-update.zip.sig"
HOSTS = {"api.github.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"}
MAX_DOWNLOAD, MAX_UNPACKED = 5 * 1024 * 1024, 10 * 1024 * 1024
# Only these paths may ever be written.
ALLOWED = re.compile(
    r"(\.gitignore|LICENSE|README\.md|[a-z0-9-]+\.(js|html|json|ps1|bat)|assets/(icons/)?[a-z0-9-]+\.(svg|png)"
    r"|lan/[a-z_]+\.py|lan/update_key\.json|tools/[a-z-]+\.ps1|voice-server/(server\.py|requirements\.txt))")
REQUIRED = {"manifest.json", "background.js", "popup.html", "updates.js", "lan/server.py", "lan/update.py", "lan/update_key.json"}
SHA256_PREFIX = bytes.fromhex("3031300d060960864801650304020105000420")
_busy = threading.Lock()


class UpdateError(Exception):
    pass


def check_url(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != "https" or parts.netloc not in HOSTS:
        raise UpdateError("رابط تحميل غير رسمي")
    return url


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url: str) -> bytes:
    opener = urllib.request.build_opener(_SafeRedirect)
    request = urllib.request.Request(check_url(url), headers={"User-Agent": "ArabicDubUpdater"})
    try:
        with opener.open(request, timeout=60) as response:
            data = response.read(MAX_DOWNLOAD + 1)
    except OSError as exc:
        raise UpdateError("تعذر التحميل من GitHub. راجع الإنترنت وجرّب تاني") from exc
    if len(data) > MAX_DOWNLOAD:
        raise UpdateError("ملف التحديث أكبر من المسموح")
    return data


def verify(data: bytes, signature: bytes, n: int, e: int) -> None:
    """RSA PKCS#1 v1.5 with SHA-256: rebuild the only valid block and compare all of it."""
    size = (n.bit_length() + 7) // 8
    if n.bit_length() < 3072 or len(signature) != size or int.from_bytes(signature, "big") >= n:
        raise UpdateError("توقيع التحديث غير صالح")
    digest = SHA256_PREFIX + hashlib.sha256(data).digest()
    expected = b"\x00\x01" + b"\xff" * (size - len(digest) - 3) + b"\x00" + digest
    if pow(int.from_bytes(signature, "big"), e, n).to_bytes(size, "big") != expected:
        raise UpdateError("توقيع التحديث غير صالح، ومتثبتش حاجة")


def version_tuple(text) -> tuple:
    match = re.fullmatch(r"v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})", str(text))
    if not match:
        raise UpdateError("رقم إصدار غير مفهوم")
    return tuple(map(int, match.groups()))


def read_package(data: bytes) -> dict:
    files = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = [i for i in archive.infolist() if not i.is_dir()]
        if sum(i.file_size for i in entries) > MAX_UNPACKED:
            raise UpdateError("ملف التحديث أكبر من المسموح")
        for info in entries:
            name = info.filename
            if not ALLOWED.fullmatch(name) or name in files:
                raise UpdateError("التحديث فيه ملف غير مسموح: " + name[:80])
            files[name] = archive.read(info)
    if not REQUIRED <= files.keys():
        raise UpdateError("ملف التحديث ناقص")
    return files


def write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".new")
    temp.write_bytes(data)
    os.replace(temp, path)


def apply(root: Path, files: dict) -> None:
    # manifest.json goes last, so a half-copied update never announces the new version.
    names = sorted(files, key=lambda name: name == "manifest.json")
    before = {n: (root / n).read_bytes() if (root / n).is_file() else None for n in names}
    done = []
    try:
        for name in names:
            if before[name] != files[name]:
                done.append(name)
                write(root / name, files[name])
    except OSError as exc:
        failed = []
        for name in done:  # put everything back; one stuck file must not stop the rest
            try:
                if before[name] is None:
                    (root / name).unlink(missing_ok=True)
                elif not (root / name).is_file() or (root / name).read_bytes() != before[name]:
                    write(root / name, before[name])
            except OSError:
                failed.append(name)
        if failed:
            raise UpdateError("تعذر كتابة الملفات ورجوعها. نزّل الإضافة من صفحة الإصدارات: " + failed[0]) from exc
        raise UpdateError("تعذر كتابة الملفات، ورجعت النسخة القديمة") from exc


def install(root: Path, download=fetch) -> dict:
    if not _busy.acquire(blocking=False):
        raise UpdateError("فيه تحديث شغال بالفعل")
    try:
        if (root / ".git").exists():
            raise UpdateError("ده فولدر مطوّر (فيه .git). حدّثه بـ git pull")
        key_file = root / "lan" / "update_key.json"
        if not key_file.is_file():
            raise UpdateError("مفتاح التحقق مش موجود. نزّل الإضافة من صفحة الإصدارات الرسمية")
        key = json.loads(key_file.read_text(encoding="utf-8-sig"))
        current = json.loads((root / "manifest.json").read_text(encoding="utf-8-sig"))
        try:
            release = json.loads(download(API_URL))
            urls = {a.get("name"): str(a.get("browser_download_url") or "") for a in release.get("assets", [])}
        except (ValueError, AttributeError, TypeError) as exc:
            raise UpdateError("رد GitHub مش مفهوم. جرّب كمان شوية") from exc
        if not all(urls.get(n, "").startswith(DOWNLOAD_PREFIX) for n in (PACKAGE, SIGNATURE)):
            raise UpdateError("الإصدار الأخير مفيهوش حزمة تحديث موقّعة")
        data = download(urls[PACKAGE])
        verify(data, download(urls[SIGNATURE]), int(key["n"], 16), int(key["e"], 16))
        files = read_package(data)
        new = json.loads(files["manifest.json"].decode("utf-8-sig"))
        if new.get("name") != current.get("name"):
            raise UpdateError("الحزمة دي مش للإضافة دي")
        if version_tuple(new.get("version")) <= version_tuple(current.get("version")):
            raise UpdateError("مفيش إصدار أحدث من اللي عندك")
        if version_tuple(release.get("tag_name")) != version_tuple(new.get("version")):
            raise UpdateError("رقم الإصدار على GitHub مش مطابق للحزمة")
        apply(root, files)
        return {"ok": True, "version": new["version"]}
    finally:
        _busy.release()
