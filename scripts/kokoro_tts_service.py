#!/usr/bin/env python3
"""
MuscleTalk-AAC v0.5.4 Local Loopback Kokoro Neural TTS Service (127.0.0.1:8788)

Provides low-latency local neural speech synthesis for:
- Dynamic L4 extended expressions (Compose / Rephrase / Continue)
- User-customised L3 vocabulary phrases & regenerated Confirm Speech wordings
- Instant Voice Library audition previews across Willow, Atlas, Reed, and Nova

Security & Architecture:
- Loopback-only listener (127.0.0.1:8788) with strict Origin allowlist (no wildcard CORS)
- Returns original 24 kHz mono PCM16 WAV for Web (or 16 kHz mono PCM16 WAV when sampleRate=16000 for CoreS3 bridge)
- Thread-safe LRU in-memory WAV cache (256 clips) + all models/caches pinned to E:/MuscleTalk-Kokoro
"""
from __future__ import annotations

import argparse
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading
import urllib.parse

os.environ["HF_HOME"] = r"E:\MuscleTalk-Kokoro\hf-cache"
os.environ["HF_HUB_CACHE"] = r"E:\MuscleTalk-Kokoro\hf-cache\hub"
os.environ["HF_HUB_DISABLE_XET"] = "1"
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"
os.environ["TORCH_HOME"] = r"E:\MuscleTalk-Kokoro\torch-cache"
os.environ["TMP"] = r"E:\MuscleTalk-Kokoro\tmp"
os.environ["TEMP"] = r"E:\MuscleTalk-Kokoro\tmp"

from kokoro_tts_pipeline import (
    CORES3_SAMPLE_RATE,
    LocalKokoroEngine,
    WEB_SAMPLE_RATE,
    encode_canonical_pcm16_wav,
    to_cores3_16k,
)

ALLOWED_ORIGINS = {
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
}
VALID_VOICES = {"willow", "atlas", "reed", "nova"}
VALID_LOCALES = {"en", "zh-Hans"}
VALID_INTENSITIES = {"SOFT", "NORMAL", "STRONG"}


class SynthCache:
    def __init__(self, max_entries: int = 256):
        self.max_entries = max_entries
        self._store: OrderedDict[str, tuple[bytes, dict]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> tuple[bytes, dict] | None:
        with self._lock:
            val = self._store.get(key)
            if val is not None:
                self._store.move_to_end(key)
            return val

    def put(self, key: str, wav_bytes: bytes, meta: dict) -> None:
        with self._lock:
            self._store[key] = (wav_bytes, meta)
            self._store.move_to_end(key)
            while len(self._store) > self.max_entries:
                self._store.popitem(last=False)

    def size(self) -> int:
        with self._lock:
            return len(self._store)


def create_server(host: str = "127.0.0.1", port: int = 8788) -> ThreadingHTTPServer:
    root_dir = Path(__file__).resolve().parent.parent
    spec = json.loads((root_dir / "shared" / "kokoro-voices.json").read_text(encoding="utf-8"))
    engine = LocalKokoroEngine(spec)
    synth_lock = threading.Lock()
    cache = SynthCache(max_entries=256)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args) -> None:
            return

        def _cors_headers(self) -> bool:
            origin = self.headers.get("Origin")
            if origin and origin not in ALLOWED_ORIGINS:
                self.send_response(403)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"ok":false,"error":"Origin not allowed"}')
                return False
            if origin:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header(
                "Access-Control-Expose-Headers",
                "X-Kokoro-Voice, X-Kokoro-Sample-Rate, X-Kokoro-Latency-Ms, X-Kokoro-Cache",
            )
            return True

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            if not self._cors_headers():
                return
            self.end_headers()

        def do_GET(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/api/kokoro/health":
                self.send_response(200)
                if not self._cors_headers():
                    return
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                payload = {
                    "ok": True,
                    "engine": "kokoro-82m-local",
                    "version": "0.5.4",
                    "device": engine.device,
                    "cachedClips": cache.size(),
                    "voices": list(VALID_VOICES),
                    "sampleRates": [WEB_SAMPLE_RATE, CORES3_SAMPLE_RATE],
                }
                self.wfile.write(json.dumps(payload).encode("utf-8"))
                return
            self.send_response(404)
            self.end_headers()

        def do_POST(self) -> None:
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path != "/api/kokoro/synthesize":
                self.send_response(404)
                self.end_headers()
                return

            origin = self.headers.get("Origin")
            if origin and origin not in ALLOWED_ORIGINS:
                self.send_response(403)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"ok":false,"error":"Origin not allowed"}')
                return

            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 8192:
                    raise ValueError("Invalid payload length")
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                text = str(body.get("text", "")).strip()
                if not text or len(text) > 280:
                    raise ValueError("text must be 1..280 characters")
                voice_id = str(body.get("voiceId", "willow")).lower()
                if voice_id not in VALID_VOICES:
                    voice_id = "willow"
                locale = "zh-Hans" if str(body.get("locale", "en")).startswith("zh") else "en"
                speed = max(0.75, min(1.25, float(body.get("speed", 1.0))))
                intensity = str(body.get("intensity", "NORMAL")).upper()
                if intensity not in VALID_INTENSITIES:
                    intensity = "NORMAL"
                target_sr = CORES3_SAMPLE_RATE if int(body.get("sampleRate", WEB_SAMPLE_RATE)) == CORES3_SAMPLE_RATE else WEB_SAMPLE_RATE
            except Exception as exc:
                self.send_response(400)
                self._cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": False, "error": str(exc)}).encode("utf-8"))
                return

            gain_db = -4.2 if intensity == "SOFT" else (2.2 if intensity == "STRONG" else 0.0)
            cache_key = f"{voice_id}|{locale}|{round(speed,2)}|{intensity}|{target_sr}|{text}"
            hit = cache.get(cache_key)

            try:
                if hit is not None:
                    wav_bytes, meta = hit
                    cache_tag = "HIT"
                    latency_ms = 0.2
                else:
                    with synth_lock:
                        hit = cache.get(cache_key)
                        if hit is not None:
                            wav_bytes, meta = hit
                            cache_tag = "HIT"
                            latency_ms = 0.2
                        else:
                            wav24, _, synth_ms, metrics = engine.synthesize(
                                text=text,
                                voice_id=voice_id,
                                locale=locale,
                                speed_scale=speed,
                                gain_db=gain_db,
                            )
                            if target_sr == CORES3_SAMPLE_RATE:
                                wav_out = to_cores3_16k(wav24)
                            else:
                                wav_out = wav24
                            wav_bytes = encode_canonical_pcm16_wav(wav_out, target_sr)
                            meta = {
                                "kokoroVoice": engine.voice_map[(voice_id, locale)]["kokoroVoice"],
                                **metrics,
                            }
                            cache.put(cache_key, wav_bytes, meta)
                            cache_tag = "MISS"
                            latency_ms = synth_ms

                self.send_response(200)
                self._cors_headers()
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav_bytes)))
                self.send_header("X-Kokoro-Voice", f"{voice_id}:{meta['kokoroVoice']}")
                self.send_header("X-Kokoro-Sample-Rate", str(target_sr))
                self.send_header("X-Kokoro-Latency-Ms", str(latency_ms))
                self.send_header("X-Kokoro-Cache", cache_tag)
                self.end_headers()
                self.wfile.write(wav_bytes)
            except BrokenPipeError:
                return
            except Exception as exc:
                self.send_response(500)
                self._cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"ok": False, "error": str(exc)}).encode("utf-8"))

    return ThreadingHTTPServer((host, port), Handler)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8788)
    args = parser.parse_args()
    srv = create_server(args.host, args.port)
    print(f"[Kokoro TTS Service v0.5.4] Listening on http://{args.host}:{args.port} (24kHz Web / 16kHz CoreS3)", flush=True)
    srv.serve_forever()
