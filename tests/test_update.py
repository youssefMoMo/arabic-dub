"""The updater installs only a correctly signed, newer package."""
import io, json, shutil, subprocess, sys, tempfile, unittest, zipfile
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "lan"))
import update  # noqa: E402

OPENSSL = shutil.which("openssl")


@unittest.skipUnless(OPENSSL, "openssl not found")
class UpdateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.run_ssl("genrsa", "-out", "key.pem", "3072")
        modulus = self.run_ssl("rsa", "-in", "key.pem", "-noout", "-modulus").decode().split("=")[1].strip()
        self.root = self.dir / "install"
        (self.root / "lan").mkdir(parents=True)
        (self.root / "lan/update_key.json").write_text(json.dumps({"n": modulus, "e": "10001"}))
        (self.root / "manifest.json").write_text(json.dumps({"name": "x", "version": "1.0.0"}))

    def tearDown(self):
        self.tmp.cleanup()

    def run_ssl(self, *args):
        return subprocess.run([OPENSSL, *args], cwd=self.dir, check=True, capture_output=True).stdout

    def install(self, version="1.1.0", extra=None, tamper=False, name_="x", api=None, assets_=None, duplicate=None, tag=None, sig_=None):
        files = {name: "new" for name in update.REQUIRED}
        files["manifest.json"] = json.dumps({"name": name_, "version": version})
        files.update(extra or {})
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as archive:
            for name, text in files.items():
                archive.writestr(name, text)
            if duplicate:
                archive.writestr(duplicate, "again")
        data = out.getvalue()
        (self.dir / "p.zip").write_bytes(data)
        sig = self.run_ssl("dgst", "-sha256", "-sign", "key.pem", "p.zip")
        if tamper:
            data += b"x"
        base = update.DOWNLOAD_PREFIX + "v/"
        assets = [{"name": n, "browser_download_url": base + n} for n in (update.PACKAGE, update.SIGNATURE)]
        if assets_:
            assets = assets_(assets)
        replies = {update.API_URL: api if api is not None else json.dumps({"tag_name": tag or "v" + version, "assets": assets}).encode(), base + update.PACKAGE: data, base + update.SIGNATURE: sig if sig_ is None else sig_}
        return update.install(self.root, download=replies.__getitem__)

    def test_signed_newer_package_is_installed(self):
        self.assertEqual(self.install()["version"], "1.1.0")

    def test_bad_signature_old_version_and_unknown_paths_are_refused(self):
        for kwargs in ({"tamper": True}, {"version": "0.9.0"}, {"extra": {"../evil.js": "x"}}, {"extra": {"tests/a.py": "x"}}):
            with self.assertRaises(update.UpdateError):
                self.install(**kwargs)
        self.assertIn("1.0.0", (self.root / "manifest.json").read_text())

    def refused(self, **kwargs):
        with self.assertRaises(update.UpdateError):
            self.install(**kwargs)
        self.assertIn("1.0.0", (self.root / "manifest.json").read_text())
        self.assertFalse((self.root / "updates.js").exists())

    def test_bad_release_replies(self):
        for api in (b"<html>", b"[]", b'{"assets": null}', b'{"assets": [1]}'):
            with self.subTest(api=api):
                self.refused(api=api)

    def test_missing_lookalike_and_foreign_assets(self):
        for change in (lambda a: a[:1], lambda a: a[1:],
                       lambda a: [{**a[0], "name": "Arabic-dub-update.zip"}, a[1]],
                       lambda a: [{**a[0], "browser_download_url": "https://evil.test/p.zip"}, a[1]],
                       lambda a: [{**a[0], "browser_download_url": a[0]["browser_download_url"].replace("https", "http")}, a[1]],
                       lambda a: [{**a[0], "browser_download_url": None}, a[1]]):
            self.refused(assets_=change)

    def test_same_version_other_name_and_duplicate_entry(self):
        self.refused(version="1.0.0")
        self.refused(name_="other")
        with self.assertWarns(UserWarning):
            self.refused(duplicate="updates.js")

    def test_empty_signature_and_tag_that_differs_from_package(self):
        self.refused(sig_=b"")
        self.refused(tag="v1.2.0")
        self.refused(tag="latest")

    def test_oversized_package(self):
        self.refused(extra={"big.js": "0" * (update.MAX_UNPACKED + 1)})

    def test_developer_folder_and_parallel_install(self):
        (self.root / ".git").mkdir()
        with self.assertRaisesRegex(update.UpdateError, "git pull"):
            self.install()
        with update._busy, self.assertRaisesRegex(update.UpdateError, "شغال بالفعل"):
            self.install()

    def test_failed_write_rolls_back(self):
        (self.root / "background.js").write_text("old")
        real = update.write
        for stuck in ("popup.html", "manifest.json"):
            def write(path, data):
                if path.name == stuck:
                    raise OSError("locked")
                real(path, data)
            with mock.patch.object(update, "write", write):
                self.refused()
            self.assertEqual((self.root / "background.js").read_text(), "old")
            self.assertFalse((self.root / "popup.html").exists())


class TransportTest(unittest.TestCase):
    def test_only_https_official_hosts_also_on_redirect(self):
        for url in ("http://github.com/x", "https://evil.test/x", "https://github.com.evil.test/x"):
            with self.assertRaises(update.UpdateError):
                update.check_url(url)
            with self.assertRaises(update.UpdateError):
                update._SafeRedirect().redirect_request(None, None, 302, "", {}, url)

    def test_download_limit(self):
        opener = mock.MagicMock()
        opener.open.return_value.__enter__.return_value.read.return_value = b"0" * (update.MAX_DOWNLOAD + 1)
        with mock.patch("urllib.request.build_opener", return_value=opener), self.assertRaises(update.UpdateError):
            update.fetch(update.API_URL)


if __name__ == "__main__":
    unittest.main()
