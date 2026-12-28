"""The updater installs only a correctly signed, newer package."""
import io, json, shutil, subprocess, sys, tempfile, unittest, zipfile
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

    def install(self, version="1.1.0", extra=None, tamper=False):
        files = {name: "new" for name in update.REQUIRED}
        files["manifest.json"] = json.dumps({"name": "x", "version": version})
        files.update(extra or {})
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w") as archive:
            for name, text in files.items():
                archive.writestr(name, text)
        data = out.getvalue()
        (self.dir / "p.zip").write_bytes(data)
        sig = self.run_ssl("dgst", "-sha256", "-sign", "key.pem", "p.zip")
        if tamper:
            data += b"x"
        base = update.DOWNLOAD_PREFIX + "v/"
        assets = [{"name": n, "browser_download_url": base + n} for n in (update.PACKAGE, update.SIGNATURE)]
        replies = {update.API_URL: json.dumps({"assets": assets}).encode(), base + update.PACKAGE: data, base + update.SIGNATURE: sig}
        return update.install(self.root, download=replies.__getitem__)

    def test_signed_newer_package_is_installed(self):
        self.assertEqual(self.install()["version"], "1.1.0")

    def test_bad_signature_old_version_and_unknown_paths_are_refused(self):
        for kwargs in ({"tamper": True}, {"version": "0.9.0"}, {"extra": {"../evil.js": "x"}}, {"extra": {"tests/a.py": "x"}}):
            with self.assertRaises(update.UpdateError):
                self.install(**kwargs)
        self.assertIn("1.0.0", (self.root / "manifest.json").read_text())


if __name__ == "__main__":
    unittest.main()
