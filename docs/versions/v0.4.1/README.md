# MuscleTalk-AAC v0.4.1

Offline speech and research outcome definitions. Historical source branch `feature/v0.4.1-research-audio`, commit [`3319b82`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/3319b826d885fbaf8dc435fd19df38c777222069).

The local speech tool generates canonical 16 kHz, 16-bit mono PCM WAV files using host TTS. The checked-in report records 284 entries per language (248 phrases, 28 follow-ups and eight repairs), 568 verified files and 53.15 MiB total. The 22-clip bilingual LittleFS subset is 1.91 MiB. Generate or provision the files locally. The tag carries the report and scripts, while WAV binaries are excluded.

For research exports, distinguish false activation, classification error, selection error, input rejection and intentional cancellation. Undo or cancelling a confirmation counts as intentional cancellation. A replay needs intended-signal labels or annotations for attribution of errors.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

29 Vitest tests passed. The host C++ test ran, the web bundle built and PlatformIO compiled the firmware. Audio-file checks depend on locally present WAVs. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47580793002)

Tagged sources · [audio-pack-report.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/3319b826d885fbaf8dc435fd19df38c777222069/shared/audio-pack-report.json) · [researchSession.test.ts](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/3319b826d885fbaf8dc435fd19df38c777222069/web/tests/researchSession.test.ts)

[Release notes](../../RELEASE_NOTES.md#v041) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
