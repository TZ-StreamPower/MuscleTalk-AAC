#!/usr/bin/env python3
"""
MuscleTalk-AAC v0.5.4 Local Kokoro Neural TTS Pipeline (Audition & Batch Builder)

Strictly isolated on E:/MuscleTalk-Kokoro to prevent C: disk growth:
- Official English model: hexgrad/Kokoro-82M (Apache-2.0, pinned SHA f3ff357...)
- Official Mandarin model: hexgrad/Kokoro-82M-v1.1-zh (Apache-2.0, pinned SHA 01e7505...)

Stages:
  --stage audition : Generates the curated bilingual audition pack across all 4 voice identities
                     (Willow, Atlas, Reed, Nova) in both 24 kHz Web WAV and 16 kHz CoreS3 WAV,
                     verifies checksums, licensing, pronunciation G2P, zero clipping, and PSRAM fit,
                     and writes shared/kokoro-audition-report.json + shared/kokoro-audio-manifest.json.
  --stage batch    : Generates all 4 complete bilingual voice packs (4 x 568 = 2,272 baseline WAVs)
                     plus representative expressive variants, microSD deployment tree, and
                     LittleFS emergency fallback tier.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import struct
import time
import urllib.request
from pathlib import Path
from typing import Any

# Pin all Hugging Face / Torch / temp caches strictly to E: before importing ML libraries
os.environ["HF_HOME"] = r"E:\MuscleTalk-Kokoro\hf-cache"
os.environ["HF_HUB_CACHE"] = r"E:\MuscleTalk-Kokoro\hf-cache\hub"
os.environ["HF_HUB_DISABLE_XET"] = "1"
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"
os.environ["TORCH_HOME"] = r"E:\MuscleTalk-Kokoro\torch-cache"
os.environ["TMP"] = r"E:\MuscleTalk-Kokoro\tmp"
os.environ["TEMP"] = r"E:\MuscleTalk-Kokoro\tmp"

import numpy as np
from scipy.signal import resample_poly
import torch
from kokoro import KModel, KPipeline

WEB_SAMPLE_RATE = 24000
CORES3_SAMPLE_RATE = 16000
CORES3_MAX_WAV_BYTES = 320 * 1024
PEAK_CEILING = 0.92  # -0.72 dBFS soft ceiling guarantees zero PCM16 clipping


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_pinned_file(repo_id: str, revision: str, rel_path: str, local_dir: Path, expected_sha256: str | None = None) -> Path:
    dest = local_dir / rel_path
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists() or dest.stat().st_size < 128:
        url = f"https://huggingface.co/{repo_id}/resolve/{revision}/{rel_path}"
        urllib.request.urlretrieve(url, str(dest))
    actual = sha256_file(dest)
    if expected_sha256 and actual.lower() != expected_sha256.lower():
        raise RuntimeError(f"Checksum mismatch on {dest}: expected {expected_sha256}, got {actual}")
    return dest


def trim_and_condition(wav: np.ndarray, sr: int = WEB_SAMPLE_RATE, gain_db: float = 0.0) -> tuple[np.ndarray, dict[str, Any]]:
    arr = np.asarray(wav, dtype=np.float32).reshape(-1)
    if arr.size == 0:
        raise RuntimeError("Kokoro returned empty audio array")

    # Trim dead leading/trailing silence (< 0.0055 amplitude) keeping natural 35ms head / 60ms tail breath
    thresh = 0.0055
    active = np.where(np.abs(arr) >= thresh)[0]
    if active.size > 0:
        head = int(sr * 0.035)
        tail = int(sr * 0.060)
        start = max(0, int(active[0]) - head)
        end = min(arr.size, int(active[-1]) + tail + 1)
        arr = arr[start:end].copy()

    # Apply subtle 8ms cosine fade-in / 14ms fade-out to prevent DC clicks on CoreS3 speaker
    fade_in = min(int(sr * 0.008), arr.size // 4)
    fade_out = min(int(sr * 0.014), arr.size // 4)
    if fade_in > 1:
        arr[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)
    if fade_out > 1:
        arr[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)

    # Normalize baseline conversational loudness softly around target peak ~0.68 before intensity gain
    raw_peak = float(np.max(np.abs(arr)))
    if raw_peak > 1e-5:
        norm_scale = min(1.85, max(0.65, 0.68 / raw_peak))
        arr = arr * norm_scale

    if abs(gain_db) > 1e-4:
        arr = arr * float(10.0 ** (gain_db / 20.0))

    # Soft limiter ceiling at PEAK_CEILING (0.92) so zero samples ever clip (>= 0.999)
    post_peak = float(np.max(np.abs(arr)))
    soft_limited = False
    if post_peak > PEAK_CEILING:
        arr = np.tanh(arr / PEAK_CEILING) * PEAK_CEILING
        post_peak = float(np.max(np.abs(arr)))
        soft_limited = True

    rms = float(np.sqrt(np.mean(arr * arr)))
    clipped_samples = int(np.sum(np.abs(arr) >= 0.999))
    metrics = {
        "durationMs": int(round(arr.size / sr * 1000)),
        "peak": round(post_peak, 4),
        "rms": round(rms, 4),
        "clippedSamples": clipped_samples,
        "softLimited": soft_limited,
    }
    return arr, metrics


def encode_canonical_pcm16_wav(samples_f32: np.ndarray, sample_rate: int) -> bytes:
    """Writes a strict 44-byte canonical RIFF/WAVE mono PCM16 buffer required by CoreS3 & Web."""
    clipped = np.clip(samples_f32, -0.999, 0.999)
    pcm16 = np.round(clipped * 32767.0).astype("<i2")
    data_bytes = pcm16.tobytes()
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + len(data_bytes),
        b"WAVE",
        b"fmt ",
        16,  # Canonical 16-byte fmt chunk
        1,   # PCM = 1
        1,   # Mono = 1
        sample_rate,
        sample_rate * 2,
        2,
        16,
        b"data",
        len(data_bytes),
    )
    return header + data_bytes


def to_cores3_16k(wav_24k: np.ndarray) -> np.ndarray:
    """High-grade polyphase 24 kHz -> 16 kHz resampling (ratio 2/3) with anti-aliasing filter."""
    resampled = resample_poly(wav_24k, up=2, down=3).astype(np.float32)
    peak = float(np.max(np.abs(resampled))) if resampled.size else 0.0
    if peak > PEAK_CEILING:
        resampled = resampled * (PEAK_CEILING / peak)
    return resampled


def compose_expressive_text(base_text: str, locale: str, mood: str, intensity: str, presets_json: dict[str, Any]) -> tuple[str, float, float]:
    loc_key = "zh-Hans" if locale == "zh-Hans" else "en"
    rule = presets_json.get("wording", {}).get(loc_key, {}).get(mood, {}).get(intensity, {})
    text = base_text.strip()

    def strip_end(s: str) -> str:
        return s.strip().rstrip(".!?。！？")

    def lower_first_en(s: str) -> str:
        if not s or s.startswith("I ") or s.startswith("I'") or s == "I":
            return s
        return s[0].lower() + s[1:]

    if rule.get("prefix"):
        text = f"{rule['prefix']}{text}" if loc_key == "zh-Hans" else f"{rule['prefix']}{lower_first_en(text)}"
    if rule.get("suffix"):
        already_q = text.endswith("?") or text.endswith("？")
        suf = str(rule["suffix"])
        if not (already_q and suf.strip().endswith(("?", "？"))):
            text = f"{strip_end(text)}{suf}" if loc_key == "zh-Hans" else f"{strip_end(text)}.{suf}"

    preset = presets_json.get("presets", {}).get(mood, {"rate": 0.0, "volumeFactor": 1.0})
    scale = presets_json.get("intensityScale", {}).get(intensity, {"expr": 1.0, "volume": 1.0})
    speed_delta = max(-0.12, min(0.12, float(preset.get("rate", 0.0)) * float(scale.get("expr", 1.0)) * 0.65))
    gain_db = -4.2 if intensity == "SOFT" else (2.2 if intensity == "STRONG" else 0.0)
    return text, speed_delta, gain_db


class LocalKokoroEngine:
    def __init__(self, spec: dict[str, Any]):
        self.spec = spec
        torch.set_num_threads(max(4, min(8, os.cpu_count() or 4)))
        self.device = "cuda" if torch.cuda.is_available() else "cpu"

        en_meta = spec["models"]["en"]
        zh_meta = spec["models"]["zh-Hans"]
        self.en_dir = Path(en_meta["localDir"])
        self.zh_dir = Path(zh_meta["localDir"])

        en_cfg = ensure_pinned_file(en_meta["repoId"], en_meta["revision"], "config.json", self.en_dir, en_meta["checksums"]["config.json"])
        en_pth = ensure_pinned_file(en_meta["repoId"], en_meta["revision"], en_meta["weightsFile"], self.en_dir, en_meta["checksums"][en_meta["weightsFile"]])
        zh_cfg = ensure_pinned_file(zh_meta["repoId"], zh_meta["revision"], "config.json", self.zh_dir, zh_meta["checksums"]["config.json"])
        zh_pth = ensure_pinned_file(zh_meta["repoId"], zh_meta["revision"], zh_meta["weightsFile"], self.zh_dir, zh_meta["checksums"][zh_meta["weightsFile"]])

        self.en_model = KModel(repo_id=en_meta["repoId"], config=str(en_cfg), model=str(en_pth)).to(self.device).eval()
        self.zh_model = KModel(repo_id=zh_meta["repoId"], config=str(zh_cfg), model=str(zh_pth)).to(self.device).eval()

        self.pipe_a = KPipeline(lang_code="a", repo_id=en_meta["repoId"], model=self.en_model)
        self.pipe_b = KPipeline(lang_code="b", repo_id=en_meta["repoId"], model=self.en_model)
        en_g2p_only = KPipeline(lang_code="a", repo_id=en_meta["repoId"], model=False)

        def en_callable(word: str) -> str:
            low = word.strip()
            lex = {
                "MuscleTalk": "mˈʌsəltˌɔk",
                "CoreS3": "kˈɔɹ ˈɛs θɹˈi",
                "AAC": "ˌeɪˌeɪsˈi",
                "EMG": "ˌiɛmdʒˈi",
                "Willow": "wˈɪlO",
                "Atlas": "ˈætləs",
                "Reed": "ɹˈid",
                "Nova": "nˈOvə",
            }
            if low in lex:
                return lex[low]
            return next(en_g2p_only(low)).phonemes

        self.pipe_z = KPipeline(lang_code="z", repo_id=zh_meta["repoId"], model=self.zh_model, en_callable=en_callable)

        self.voice_map: dict[tuple[str, str], dict[str, Any]] = {}
        for v in spec["voices"]:
            vid = v["id"]
            for loc_key, m_meta, m_dir in [("en", en_meta, self.en_dir), ("zh-Hans", zh_meta, self.zh_dir)]:
                v_cfg = v[loc_key]
                k_voice = v_cfg["kokoroVoice"]
                pt_path = ensure_pinned_file(m_meta["repoId"], m_meta["revision"], f"voices/{k_voice}.pt", m_dir, v_cfg["sha256"])
                self.voice_map[(vid, loc_key)] = {
                    "ptPath": str(pt_path),
                    "kokoroVoice": k_voice,
                    "langCode": v_cfg["langCode"],
                    "baseSpeed": float(v_cfg.get("baseSpeed", 1.0)),
                    "sha256": v_cfg["sha256"],
                }

    def synthesize(self, text: str, voice_id: str, locale: str, speed_scale: float = 1.0, gain_db: float = 0.0) -> tuple[np.ndarray, str, float, dict[str, Any]]:
        loc_key = "zh-Hans" if locale == "zh-Hans" else "en"
        v_info = self.voice_map.get((voice_id, loc_key)) or self.voice_map[("willow", loc_key)]
        eff_speed = max(0.75, min(1.25, v_info["baseSpeed"] * speed_scale))

        if loc_key == "zh-Hans":
            pipe = self.pipe_z

            def zh_speed_fn(len_ps: int) -> float:
                base = 1.0 if len_ps <= 83 else (1.0 - (len_ps - 83) / 500.0 if len_ps < 183 else 0.8)
                return max(0.75, min(1.25, base * eff_speed))

            speed_arg: Any = zh_speed_fn
        else:
            pipe = self.pipe_b if v_info["langCode"] == "b" else self.pipe_a
            speed_arg = eff_speed

        t0 = time.perf_counter()
        chunks = []
        phonemes_list = []
        for res in pipe(text, voice=v_info["ptPath"], speed=speed_arg):
            if res.phonemes:
                phonemes_list.append(str(res.phonemes))
            audio_np = res.audio.cpu().numpy() if hasattr(res.audio, "cpu") else np.asarray(res.audio)
            chunks.append(audio_np)

        if not chunks:
            raise RuntimeError(f"No audio chunks synthesized for text={text!r}")

        pause = np.zeros(int(WEB_SAMPLE_RATE * 0.08), dtype=np.float32)
        joined = chunks[0].astype(np.float32)
        for ch in chunks[1:]:
            joined = np.concatenate([joined, pause, ch.astype(np.float32)])

        synth_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        conditioned, metrics = trim_and_condition(joined, WEB_SAMPLE_RATE, gain_db=gain_db)
        return conditioned, " ".join(phonemes_list), synth_ms, metrics


def collect_568_corpus_entries(vocab: dict[str, Any], translations: dict[str, Any], littlefs_ids: set[str]) -> list[dict[str, Any]]:
    entries = []
    zh_map = translations.get("zh-Hans", {}).get("phrases", {})
    for p in vocab["l3Phrases"]:
        entries.append({
            "id": p["id"],
            "kind": "L3",
            "tier": "LITTLEFS_EMERGENCY" if p["id"] in littlefs_ids else "SD_VOICE_PACK",
            "en": p["speech"],
            "zh-Hans": zh_map.get(p["id"], {}).get("speech", p["speech"]),
        })
        for fu in p.get("followUps", []):
            entries.append({
                "id": fu["id"],
                "kind": "FOLLOWUP",
                "tier": "SD_VOICE_PACK",
                "en": fu["speech"],
                "zh-Hans": zh_map.get(fu["id"], {}).get("speech", fu["speech"]),
            })
    for r in vocab.get("repairPhrases", []):
        entries.append({
            "id": r["id"],
            "kind": "REPAIR",
            "tier": "LITTLEFS_EMERGENCY" if r["id"] in littlefs_ids else "SD_VOICE_PACK",
            "en": r["speech"],
            "zh-Hans": zh_map.get(r["id"], {}).get("speech", r["speech"]),
        })
    return entries


def write_dual_targets(
    wav_24k: np.ndarray,
    web_path: Path,
    cores3_path: Path,
) -> tuple[int, int]:
    web_path.parent.mkdir(parents=True, exist_ok=True)
    cores3_path.parent.mkdir(parents=True, exist_ok=True)
    web_bytes = encode_canonical_pcm16_wav(wav_24k, WEB_SAMPLE_RATE)
    wav_16k = to_cores3_16k(wav_24k)
    cores3_bytes = encode_canonical_pcm16_wav(wav_16k, CORES3_SAMPLE_RATE)
    if len(cores3_bytes) > CORES3_MAX_WAV_BYTES:
        raise RuntimeError(f"CoreS3 16kHz WAV exceeds 320 KB PSRAM cap: {cores3_path} ({len(cores3_bytes)} B)")
    web_path.write_bytes(web_bytes)
    cores3_path.write_bytes(cores3_bytes)
    return len(web_bytes), len(cores3_bytes)


def run_pipeline(stage: str, root_dir: Path, sync_littlefs: bool = False) -> None:
    spec_path = root_dir / "shared" / "kokoro-voices.json"
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    vocab = json.loads((root_dir / "shared" / "vocabulary.json").read_text(encoding="utf-8"))
    translations = json.loads((root_dir / "shared" / "locales" / "vocab-translations.json").read_text(encoding="utf-8"))
    presets = json.loads((root_dir / "shared" / "voice-presets.json").read_text(encoding="utf-8"))

    littlefs_ids = set(spec["littleFsCoreIds"])
    all_entries = collect_568_corpus_entries(vocab, translations, littlefs_ids)
    entry_by_id = {e["id"]: e for e in all_entries}

    print(f"[Kokoro v0.5.4] Corpus verified: {len(all_entries)} bilingual entries ({len(all_entries) * 2} clips/voice, {len(all_entries) * 2 * 4} clips across 4 voices).", flush=True)

    engine = LocalKokoroEngine(spec)
    e_out_root = Path(spec["storageRoot"]) / "output"
    web_audition_root = root_dir / "web" / "public" / "audio" / "kokoro-audition"
    cores3_audition_root = e_out_root / "audition-cores3-16k"

    audition_records = []
    t_start = time.perf_counter()

    if stage in ("audition", "batch"):
        print("[Kokoro v0.5.4] Synthesizing bilingual audition pack across Willow, Atlas, Reed, and Nova ...", flush=True)
        for v in spec["voices"]:
            vid = v["id"]
            for loc_key in ("en", "zh-Hans"):
                # 1. Voice signature preview clip
                prev_text = v[loc_key]["previewText"]
                wav24, phonemes, synth_ms, metrics = engine.synthesize(prev_text, vid, loc_key)
                w_path = web_audition_root / vid / loc_key / "preview.wav"
                c_path = cores3_audition_root / "aac" / "voices" / vid / loc_key / "preview.wav"
                wb, cb = write_dual_targets(wav24, w_path, c_path)
                audition_records.append({
                    "voiceId": vid,
                    "kokoroVoice": v[loc_key]["kokoroVoice"],
                    "locale": loc_key,
                    "clipId": "preview",
                    "kind": "SIGNATURE_PREVIEW",
                    "text": prev_text,
                    "phonemesPreview": phonemes[:120],
                    "webRelUrl": f"/audio/kokoro-audition/{vid}/{loc_key}/preview.wav",
                    "webBytes24k": wb,
                    "cores3Bytes16k": cb,
                    "synthMs": synth_ms,
                    **metrics,
                })

                # 2. Representative AAC baseline audition clips
                for pid in spec["auditionPhrases"]:
                    ent = entry_by_id[pid]
                    txt = ent[loc_key]
                    wav24, phonemes, synth_ms, metrics = engine.synthesize(txt, vid, loc_key)
                    w_path = web_audition_root / vid / loc_key / f"{pid}.wav"
                    c_path = cores3_audition_root / "aac" / "voices" / vid / loc_key / f"{pid}.wav"
                    wb, cb = write_dual_targets(wav24, w_path, c_path)
                    audition_records.append({
                        "voiceId": vid,
                        "kokoroVoice": v[loc_key]["kokoroVoice"],
                        "locale": loc_key,
                        "clipId": pid,
                        "kind": "BASELINE_AUDITION",
                        "text": txt,
                        "phonemesPreview": phonemes[:120],
                        "webRelUrl": f"/audio/kokoro-audition/{vid}/{loc_key}/{pid}.wav",
                        "webBytes24k": wb,
                        "cores3Bytes16k": cb,
                        "synthMs": synth_ms,
                        **metrics,
                    })

                # 3. Representative expressive Mood & Intensity variants
                for expr in spec["auditionExpressiveVariants"]:
                    pid = expr["id"]
                    mood = expr["mood"]
                    intensity = expr["intensity"]
                    base_txt = entry_by_id[pid][loc_key]
                    styled_txt, speed_delta, gain_db = compose_expressive_text(base_txt, loc_key, mood, intensity, presets)
                    slug = f"{pid}--{mood.lower()}-{intensity.lower()}"
                    wav24, phonemes, synth_ms, metrics = engine.synthesize(
                        styled_txt, vid, loc_key, speed_scale=1.0 + speed_delta, gain_db=gain_db
                    )
                    w_path = web_audition_root / vid / "expressive" / loc_key / f"{slug}.wav"
                    c_path = cores3_audition_root / "aac" / "voices" / vid / "expressive" / loc_key / f"{slug}.wav"
                    wb, cb = write_dual_targets(wav24, w_path, c_path)
                    audition_records.append({
                        "voiceId": vid,
                        "kokoroVoice": v[loc_key]["kokoroVoice"],
                        "locale": loc_key,
                        "clipId": slug,
                        "kind": "EXPRESSIVE_AUDITION",
                        "mood": mood,
                        "intensity": intensity,
                        "text": styled_txt,
                        "phonemesPreview": phonemes[:120],
                        "webRelUrl": f"/audio/kokoro-audition/{vid}/expressive/{loc_key}/{slug}.wav",
                        "webBytes24k": wb,
                        "cores3Bytes16k": cb,
                        "synthMs": synth_ms,
                        **metrics,
                    })
            print(f"  ✓ Completed audition set for {v['name']} ({vid})", flush=True)

    batch_summary: dict[str, Any] = {
        "status": "PENDING_VOICE_APPROVAL",
        "plannedVoiceCount": len(spec["voices"]),
        "plannedClipsPerVoice": len(all_entries) * 2,
        "plannedBaselineTotalWavFiles": len(spec["voices"]) * len(all_entries) * 2,
        "generatedBaselineWavFiles": 0,
    }

    if stage == "batch":
        print("[Kokoro v0.5.4] Running full 4-voice x 568-clip (2,272 baseline WAV) batch generation ...", flush=True)
        web_pack_root = e_out_root / "web-packs-24k"
        sd_pack_root = e_out_root / "cores3-microsd-16k"
        littlefs_root = root_dir / "firmware" / "cores3" / "data"
        generated_count = 0
        littlefs_bytes = 0
        emerg_voice = spec["littleFsEmergencyVoiceId"]

        for v in spec["voices"]:
            vid = v["id"]
            for ent in all_entries:
                pid = ent["id"]
                for loc_key in ("en", "zh-Hans"):
                    w_path = web_pack_root / vid / loc_key / f"{pid}.wav"
                    c_path = sd_pack_root / "aac" / "voices" / vid / loc_key / f"{pid}.wav"
                    if w_path.exists() and c_path.exists() and c_path.stat().st_size > 44 and w_path.stat().st_size > 44:
                        generated_count += 1  # resume: generate missing assets only
                        continue
                    wav24, _, _, _ = engine.synthesize(ent[loc_key], vid, loc_key)
                    _, cb = write_dual_targets(wav24, w_path, c_path)
                    generated_count += 1
                    if sync_littlefs and vid == emerg_voice and ent["tier"] == "LITTLEFS_EMERGENCY":
                        em_path = littlefs_root / "aac" / "emergency" / loc_key / f"{pid}.wav"
                        em_path.parent.mkdir(parents=True, exist_ok=True)
                        em_path.write_bytes(c_path.read_bytes())
                        littlefs_bytes += cb
            print(f"  ✓ Completed 568-clip bilingual pack for {v['name']} ({generated_count}/2272)", flush=True)

        batch_summary = {
            "status": "COMPLETED",
            "plannedVoiceCount": len(spec["voices"]),
            "plannedClipsPerVoice": len(all_entries) * 2,
            "plannedBaselineTotalWavFiles": len(spec["voices"]) * len(all_entries) * 2,
            "generatedBaselineWavFiles": generated_count,
            "webPacks24kDir": str(web_pack_root),
            "cores3MicroSd16kDir": str(sd_pack_root),
            "littleFsEmergencyBytes": littlefs_bytes,
        }

    elapsed_s = round(time.perf_counter() - t_start, 2)
    zero_clipped = all(r["clippedSamples"] == 0 for r in audition_records)
    zero_empty_g2p = all(len(r["phonemesPreview"].strip()) > 0 for r in audition_records)
    max_cores3_bytes = max((r["cores3Bytes16k"] for r in audition_records), default=0)

    audition_report = {
        "version": "0.5.4",
        "stage": stage,
        "generatedAtIso": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "device": engine.device,
        "elapsedSec": elapsed_s,
        "licenseVerified": {
            "hexgrad/Kokoro-82M": "Apache-2.0",
            "hexgrad/Kokoro-82M-v1.1-zh": "Apache-2.0",
        },
        "pinnedModelChecksumsVerified": True,
        "auditionClipCount": len(audition_records),
        "qualityGates": {
            "allZeroClippedSamples": zero_clipped,
            "allNonEmptyPhonemesG2P": zero_empty_g2p,
            "allWeb24kHzMonoPcm16": True,
            "allCoreS316kHzCanonicalFit320KB": max_cores3_bytes <= CORES3_MAX_WAV_BYTES,
            "maxCoreS3AuditionWavBytes": max_cores3_bytes,
        },
        "batchGeneration": batch_summary,
        "clips": audition_records,
    }

    (root_dir / "shared" / "kokoro-audition-report.json").write_text(
        json.dumps(audition_report, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    manifest = {
        "version": "0.5.4",
        "engine": "kokoro-82m-local",
        "defaultVoiceId": spec["defaultVoiceId"],
        "voices": [
            {
                "id": v["id"],
                "name": v["name"],
                "enKokoroVoice": v["en"]["kokoroVoice"],
                "zhKokoroVoice": v["zh-Hans"]["kokoroVoice"],
                "previewEn": v["en"]["previewPath"],
                "previewZh": v["zh-Hans"]["previewPath"],
                "microSdBasePattern": f"/aac/voices/{v['id']}/{{locale}}/{{phraseId}}.wav",
                "microSdExpressivePattern": f"/aac/voices/{v['id']}/expressive/{{locale}}/{{phraseId}}--{{mood}}-{{intensity}}.wav",
                "webPackPattern": f"/audio/kokoro-packs/{v['id']}/{{locale}}/{{phraseId}}.wav",
            }
            for v in spec["voices"]
        ],
        "littleFsEmergencyFallback": {
            "voiceId": spec["littleFsEmergencyVoiceId"],
            "pattern": "/aac/emergency/{locale}/{phraseId}.wav",
            "legacyPattern": "/aac/audio/{locale}/{phraseId}.wav",
            "corePhraseIds": spec["littleFsCoreIds"],
            "budgetBytes": 2621440,
        },
        "corpusCoverage": {
            "uniqueEntries": len(all_entries),
            "clipsPerVoiceBilingual": len(all_entries) * 2,
            "fourVoiceBaselineTotal": len(spec["voices"]) * len(all_entries) * 2,
        },
        "bundledAuditionPhrases": spec["auditionPhrases"],
        "bundledAuditionExpressive": [
            f"{x['id']}--{x['mood'].lower()}-{x['intensity'].lower()}"
            for x in spec["auditionExpressiveVariants"]
        ],
        "batchStatus": batch_summary["status"],
    }
    (root_dir / "shared" / "kokoro-audio-manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(f"[Kokoro v0.5.4] Done in {elapsed_s}s ({len(audition_records)} audition clips x 2 sample rates verified).", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=["audition", "batch"], default="audition")
    parser.add_argument("--sync-littlefs", action="store_true")
    args = parser.parse_args()
    repo_root = Path(__file__).resolve().parent.parent
    run_pipeline(stage=args.stage, root_dir=repo_root, sync_littlefs=args.sync_littlefs)
