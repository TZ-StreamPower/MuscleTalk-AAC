# MuscleTalk-AAC v0.4.0

Calibration, CSV replay and task telemetry. Historical source branch `feature/v0.4-research-readiness`, commit [`9b1bf8d`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/9b1bf8d031bef234bd95ec305d5790882077b5af).

Use the Engineering Signal Bench to try guided calibration or replay a CSV trace. Its Sample Rest and Sample Clench buttons generate simulated values, including when the measured-source label is selected. Record the participant or fixture identifier, input source, task, control mode, layout and locale before comparing event and task-summary exports. The five tasks cover pain, water, communication repair, autonomy and shopping. This version can count Undo or cancellation as a false activation.

CoreS3 phrase references widen to 16 bits. A separate 274-phrase fixture exercises indices 272 and 273 while the production corpus stays at 248. The audio tool describes English and Simplified Chinese packs for SD/LittleFS, supports Windows SAPI synthesis and can generate tone fixtures for file-format tests.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

29 Vitest tests passed. CI ran the standard host C++ test, built the web bundle and compiled the firmware. The workflow has no separate step for the 274-phrase fixture. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47568088443)

Tagged sources · [emgReplay.ts](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/9b1bf8d031bef234bd95ec305d5790882077b5af/web/src/engine/emgReplay.ts) · [over_256_test.cpp](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/9b1bf8d031bef234bd95ec305d5790882077b5af/firmware/cores3/test/over_256_test.cpp) · [build-audio-pack.mjs](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/9b1bf8d031bef234bd95ec305d5790882077b5af/scripts/build-audio-pack.mjs)

[Release notes](../../RELEASE_NOTES.md#v040) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
