# CoreS3 Dynamic L4 Audio & Candidate Bridge Specification (v0.5.0)

> **Validation Status**: Architectural & software-verified specification (`cross_platform_test.cpp` + PlatformIO `m5stack-cores3` build). **Not physically hardware-validated yet** because physical CoreS3 + BLE EMG hardware testing has not been conducted.

## 1. Embedded-First Design Principles
1. **L1–L3 Stays 100% Offline**: All `248` L3 expressions, `28` follow-ups, and `8` repair phrases execute locally on M5Stack CoreS3 using pre-rendered `16,000 Hz` / `16-bit` / `mono` PCM `.wav` clips on microSD (`/aac/audio/{en,zh-Hans}/*.wav`) or LittleFS internal Flash fallback.
2. **Mandatory Confirmation on L4**: Both Web (`aacEngine.ts`) and native CoreS3 (`MtAacStateMachine`) enforce explicit user confirmation (`Speak` / `Cancel`) on every `L4` candidate and original-phrase fallback, regardless of whether confirmation is disabled for rapid L3 phrases.
3. **Standalone Offline Fallback**: When no companion host is connected, `SCR_L4_EXTENDED` composes 3 deterministic bilingual (`en` + `zh-Hans`) offline template variations in `.rodata` + `Speak Original (L3)` + `Cancel L4`.

## 2. Companion Dynamic Speech Bridge (`MtL4AudioBridge`)
Dynamic L4 strings generated at runtime do not exist as pre-rendered `.wav` files on SD/LittleFS. Two complementary audio paths are supported:
- **Web Companion (`web/src/engine/speech.ts`)**: Uses browser `window.speechSynthesis` (`en` and `zh-Hans`) directly after explicit user confirmation.
- **CoreS3 Companion Handoff (`firmware/cores3/include/l4_audio_bridge.h`)**:
  - When a confirmed utterance has no local `.wav` clip (`MtOfflineAudio::speakPhraseClip(...) == false`), CoreS3 plays its confirmation earcon locally and emits a single-line UTF-8 frame over USB-CDC Serial (`115200 8N1`):
    ```text
    [L4_TTS_REQ] {"v":"0.5.0","id":"l3-hc-pain-l4-1","locale":"en","speech":"Please give me a moment - I have pain or discomfort right now."}
    ```
  - An attached companion (Web Serial or local Python/Node host) can speak the payload immediately via local OS TTS or stream a canonical 44-byte `16 kHz` `16-bit` mono PCM `.wav` (`<= 320 KB` PSRAM cap, `MtOfflineAudio::MAX_WAV_BYTES`) into CoreS3's PSRAM playback buffer.
