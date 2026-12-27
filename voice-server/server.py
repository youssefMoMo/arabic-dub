"""Local VoiceTut-TTS service for the Arabic course-dubbing extension.

The model is loaded strictly from the local Hugging Face cache (or an explicit
local path). Network access is disabled before importing Hugging Face packages.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import sys
import threading
import wave
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# This service must never download models at startup or during synthesis.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["USE_HUB_KERNELS"] = "0"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

MODEL_ID = "arabic-dub-tts"
SERVER_VERSION = "4.2.3"  # start.ps1 and the extension require 4.2.2 or newer
MODEL_REPO = "mohammedaly22/VoiceTut-TTS"
MAX_INPUT = 4096
SAMPLE_RATE = 24_000  # VoiceTut-TTS model card / README sampling rate.
DEFAULT_STEPS = 16


class BadRequest(Exception):
    pass


def resolve_local_model_path() -> Path:
    """Find VoiceTut in an explicit path or the already-populated HF cache."""
    configured = os.environ.get("VOICETUT_MODEL_PATH", "").strip()
    if configured:
        path = Path(configured).expanduser().resolve()
        if not path.is_dir():
            raise RuntimeError(f"VOICETUT_MODEL_PATH does not exist: {path}")
        return path

    try:
        from huggingface_hub import snapshot_download

        # local_files_only=True guarantees that this is a cache lookup, not a download.
        return Path(snapshot_download(MODEL_REPO, revision="main", local_files_only=True))
    except Exception as exc:
        cache_hint = Path.home() / ".cache" / "huggingface" / "hub"
        raise RuntimeError(
            "VoiceTut was not found completely in the local Hugging Face cache. "
            "No download was attempted. Set VOICETUT_MODEL_PATH to its local snapshot folder. "
            f"Cache: {cache_hint}. Details: {exc}"
        ) from exc


class Engine:
    """Loads the local voice once. Generation is serialized because it is not thread-safe."""

    def __init__(self, steps: int = DEFAULT_STEPS):
        self.steps = max(8, min(int(steps), 64))
        self.lock = threading.Lock()
        self.tts = None
        self.model_path: Path | None = None
        self.device = "cpu"

    def load(self):
        if self.tts is not None:
            return

        import torch
        from voicetut_tts import VoiceTutTTS

        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        dtype = "float16" if self.device == "cuda" else "float32"
        if self.device == "cuda":
            print(f"GPU: {torch.cuda.get_device_name(0)}", flush=True)

        self.model_path = resolve_local_model_path()
        weights = self.model_path / "model.safetensors"
        if not weights.is_file():
            raise RuntimeError(f"Local VoiceTut weights are missing: {weights}")

        print(f"Loading VoiceTut from local files: {self.model_path}", flush=True)
        print("Hugging Face offline mode is ON; no model downloads will be attempted.", flush=True)
        self.tts = VoiceTutTTS.from_pretrained(
            str(self.model_path),
            device=self.device,
            dtype=dtype,
            language="arz",
            local_files_only=True,
        )

        speakers = self.tts.list_speakers()
        if not speakers:
            self.tts = None
            raise RuntimeError("VoiceTut loaded, but its built-in speaker list is empty.")
        print(
            f"VoiceTut ready: {len(speakers)} speakers, {self.device}, "
            f"{self.steps} generation steps.",
            flush=True,
        )

    def vram(self):
        """Device-wide VRAM in MB (includes Ollama), with torch's own cache reported separately.

        free_mb is what the driver reports as free. Memory that torch reserved but is not
        using can be reused by this process only, so it is not counted as free.
        """
        if self.tts is None or self.device != "cuda":
            return None
        import torch

        try:
            free, total = torch.cuda.mem_get_info()
            reserved = torch.cuda.memory_reserved()
            allocated = torch.cuda.memory_allocated()
        except Exception:  # a failed reading must never break /health (start.ps1 relies on it)
            return None
        return {
            "total_mb": total >> 20,
            "free_mb": free >> 20,
            "torch_reserved_mb": reserved >> 20,
            "torch_allocated_mb": allocated >> 20,
        }

    def voices(self):
        return [s.speaker_name for s in self.tts.list_speakers()] if self.tts else []

    def speak(self, text: str, voice: str):
        """Return float samples and the model's documented sample rate."""
        with self.lock:
            self.load()
            names = {name.lower(): name for name in self.voices()}
            if voice and voice.lower() not in names:
                raise BadRequest(f"Unknown voice '{voice}'. Try: {', '.join(names.values())}")

            if not any(ch.isalnum() for ch in text):
                import numpy as np
                return np.zeros(SAMPLE_RATE // 3, dtype=np.float32), SAMPLE_RATE

            usual = next(
                (names[name] for name in ("mohamed", "mohammed") if name in names),
                next(iter(names.values())),
            )
            selected = names.get(voice.lower(), usual) if voice else usual
            samples = self.tts.synthesize(text, speaker=selected, num_step=self.steps)

            import numpy as np
            return np.asarray(samples, dtype=np.float32).reshape(-1), SAMPLE_RATE


def to_wav(samples, rate: int) -> bytes:
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2")
    out = io.BytesIO()
    with wave.open(out, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(int(rate))
        wav.writeframes(pcm.tobytes())
    return out.getvalue()


def make_handler(engine: Engine):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, status: int, data, content_type: str = "application/json"):
            payload = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)

        def fail(self, status: int, message: str):
            self.reply(status, {"error": {"message": message}})

        def local(self) -> bool:
            # Reject requests addressed through an arbitrary hostname (DNS rebinding protection).
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0].lower()
            if host in ("localhost", "127.0.0.1"):
                return True
            self.fail(403, "Local requests only.")
            return False

        def do_GET(self):
            if not self.local():
                return
            if self.path == "/health":
                self.reply(200, {
                    "ok": engine.tts is not None,
                    "model": MODEL_ID,
                    "version": SERVER_VERSION,
                    "device": engine.device,
                    "voices": len(engine.voices()),
                    "vram": engine.vram(),
                })
            elif self.path == "/v1/models":
                self.reply(200, {"object": "list", "data": [{"id": MODEL_ID, "object": "model", "owned_by": "local"}]})
            elif self.path == "/v1/audio/voices":
                try:
                    with engine.lock:
                        engine.load()
                    self.reply(200, {"voices": engine.voices()})
                except Exception as exc:
                    self.fail(500, f"Voice engine failed: {exc}"[:500])
            else:
                self.fail(404, "Not found.")

        def do_POST(self):
            if not self.local():
                return
            if self.path != "/v1/audio/speech":
                return self.fail(404, "Not found.")
            if not (self.headers.get("Content-Type") or "").startswith("application/json"):
                return self.fail(415, "Send application/json.")
            try:
                size = int(self.headers.get("Content-Length") or 0)
                if not 0 < size <= 65536:
                    raise BadRequest("Request body must be between 1 and 65536 bytes.")
                body = json.loads(self.rfile.read(size))
                if not isinstance(body, dict) or body.get("model") != MODEL_ID:
                    raise BadRequest(f"The only model here is '{MODEL_ID}'.")
                text = body.get("input")
                if not isinstance(text, str) or not text.strip() or len(text) > MAX_INPUT:
                    raise BadRequest(f"'input' must be 1 to {MAX_INPUT} characters.")
                voice = str(body.get("voice") or "")
                samples, rate = engine.speak(text.strip(), voice)
                self.reply(200, to_wav(samples, rate), "audio/wav")
            except BadRequest as exc:
                self.fail(400, str(exc))
            except Exception as exc:
                print(f"ERROR: {exc!r}", file=sys.stderr, flush=True)
                if "out of memory" in str(exc).lower():
                    try:
                        import torch

                        torch.cuda.empty_cache()
                    except Exception as cleanup:  # cleanup must never replace the error response
                        print(f"WARNING: empty_cache failed: {cleanup!r}", file=sys.stderr, flush=True)
                self.fail(500, f"Voice engine failed: {exc}"[:500])

        def log_message(self, fmt, *args):
            if getattr(self, "path", "") != "/health":  # the extension polls it every few seconds
                print("[voice-server] " + (fmt % args), flush=True)

    return Handler


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")

    parser = argparse.ArgumentParser(description="Offline VoiceTut TTS server")
    parser.add_argument("--port", type=int, default=8890)
    parser.add_argument("--steps", type=int, default=DEFAULT_STEPS,
                        help="Voice generation steps (16 is faster; 32 may sound cleaner)")
    parser.add_argument("--model-path", default=None,
                        help="Existing local VoiceTut snapshot directory; no download is performed")
    args = parser.parse_args()

    if args.model_path:
        os.environ["VOICETUT_MODEL_PATH"] = args.model_path

    engine = Engine(args.steps)
    engine.load()  # fail early if local model files are missing
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(engine))
    print(f"Ready: http://127.0.0.1:{args.port}/v1 (local/offline; keep this window open)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopping VoiceTut server...", flush=True)
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
