# CoreS3 L4 candidates and audio handoff

At v0.5.0 and v0.5.1, CoreS3 can form bilingual L4 candidates locally and request host speech over USB serial. The web companion can speak its own confirmed selection with browser speech synthesis. These are separate paths. PlatformIO compiled each tag, while the host C++ CI check failed in both. End-to-end playback with a physical board and companion remains unverified. [CI job results](CI_HISTORY.md)

## From selection to sound

1. The device builds L4 candidates from local data. The speaker can choose a candidate, choose the original L3 phrase or cancel. Speaking an L4 selection, including the original fallback, requires confirmation. The optional web gateway runs on the companion host. [v0.5.0 native selection](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.5.0/firmware/cores3/src/aac_state_machine.cpp) · [v0.5.1 native selection](../firmware/cores3/src/aac_state_machine.cpp)
2. On committed speech the device first tries to play a local clip. Baseline lookup tries `/aac/audio/<locale>/<id>.wav`, then `/aac/audio/<id>.wav`, preferring SD to LittleFS at each path. The provisioned pack uses 16 kHz, signed 16-bit mono PCM WAV files. Firmware buffers up to 327,680 bytes per file in PSRAM. A failed lookup, size check or read leads to a speech earcon. [Offline audio](../firmware/cores3/src/offline_audio.cpp) · [Pack report](../shared/audio-pack-report.json)
3. When local playback returns false, the firmware emits one line beginning with `[L4_TTS_REQ]` on its 115200-baud serial connection. A missing L3 clip can also reach this path. The JSON contains version, ID, locale and speech text. v0.5.1 adds mood and intensity. The host must handle the line to produce speech. [v0.5.0 frame formatter](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.5.0/firmware/cores3/src/l4_audio_bridge.cpp) · [v0.5.1 emitter](../firmware/cores3/src/main.cpp)

The following example uses the English display labels emitted for mood and intensity.

```text
[L4_TTS_REQ] {"v":"0.5.1","id":"l3-qt-yes","locale":"en","mood":"Neutral","intensity":"Normal","speech":"Yes, that sounds right."}
```

The bridge also defines a `[L4_REQ]` candidate-request formatter. The audited native main loop does not send it or install returned candidates. Its serial input handler accepts control and simulated input packets. Neither tag implements inbound WAV streaming, and the repository supplies no serial-to-TTS receiver. Browser speech synthesis is invoked by the web app's own communication flow. [Frame definitions](../firmware/cores3/src/l4_audio_bridge.cpp) · [Native serial loop](../firmware/cores3/src/main.cpp) · [Browser speech](../web/src/engine/speech.ts)

## Expressive pilot lookup in v0.5.1

For the pilot, firmware checks a mood/intensity-specific path before the baseline paths. The generator and firmware disagree about both the directory and separators. For the English neutral/normal version of the same phrase, the paths differ as follows.

| Consumer or producer | Example path |
| --- | --- |
| Pilot generator, relative to output root | `aac/audio-expressive/en/l3-qt-yes--neutral-normal.wav` |
| Firmware lookup on mounted media | `/aac/audio-pilot/en/l3-qt-yes_neutral_normal.wav` |

Provisioning a pilot file for this tag requires mapping it to the firmware path. Otherwise lookup falls through to the baseline paths and, if those also miss, the earcon and serial handoff. The pilot report verifies generated files on the host. It does not record playback through the CoreS3 speaker. [Pilot generator](../scripts/build-expressive-pilot.mjs) · [Device lookup](../firmware/cores3/src/offline_audio.cpp) · [Pilot report](../shared/expressive-audio-pilot-report.json)
