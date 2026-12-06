# MuscleTalk-AAC v0.5.1

L4 refinement and expressive voice. Historical source branch `feature/v0.5.1-llm-refinement`, commit [`73e7450`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/73e745076782cab28cc32aa5c329e5b1d138b4e1).

The companion can rephrase a selection or combine up to three L3 fragments. Confirmation starts on Speak Now and lets the user adjust wording mood and intensity. Eight moods and three intensity levels influence text and voice settings. The loopback gateway adds a session token, origin checks, request validation and bounded upstream timeouts.

CoreS3 implements offline composition, confirmation controls, preset clip lookup and serial speech requests. The expressive pilot report covers 20 phrases in two languages. The generator and firmware use different pilot filenames, so copying its output unchanged misses the firmware lookup. The baseline pack remains a separate audio source.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

40 Vitest tests passed and PlatformIO compiled the firmware. GCC rejected possible string truncation while compiling the host C++ test. CI skipped the production web build. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47654089961)

Tagged sources · [expressiveVoiceAndConfirm.test.ts](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/73e745076782cab28cc32aa5c329e5b1d138b4e1/web/tests/expressiveVoiceAndConfirm.test.ts) · [expressive-audio-pilot-report.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/73e745076782cab28cc32aa5c329e5b1d138b4e1/shared/expressive-audio-pilot-report.json) · [offline_audio.cpp](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/73e745076782cab28cc32aa5c329e5b1d138b4e1/firmware/cores3/src/offline_audio.cpp)

[Release notes](../../RELEASE_NOTES.md#v051) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
