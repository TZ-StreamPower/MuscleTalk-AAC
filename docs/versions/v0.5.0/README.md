# MuscleTalk-AAC v0.5.0

Optional L4 generation and speech handoff. Historical source branch `feature/v0.5-intelligent-communication`, commit [`210fc42`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/210fc422f7d161b397f8df950632849a6f7611f3).

Select an L3 phrase and open L4 for candidate wording. The companion offers deterministic offline templates, a local mock and optional Gemini or Claude access through a loopback gateway. The gateway defaults to mock. Explicitly configured live operation requires a network connection and a provider key on the host. Primary L1–L3 communication stays offline.

Candidate wording passes a rule-based filter and requires explicit confirmation. The user can speak the original or cancel. On CoreS3, local templates work without a host. When local clip playback fails, firmware can print a USB serial speech request. Companion speech for that request needs a separate receiver.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

34 Vitest tests passed and PlatformIO compiled the firmware. The host C++ test failed to link the L4 bridge formatter. CI skipped the production web build. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47583402784)

Tagged sources · [llmAdapter.ts](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/210fc422f7d161b397f8df950632849a6f7611f3/web/src/engine/llmAdapter.ts) · [local-l4-gateway.mjs](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/210fc422f7d161b397f8df950632849a6f7611f3/scripts/local-l4-gateway.mjs) · [main.cpp](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/210fc422f7d161b397f8df950632849a6f7611f3/firmware/cores3/src/main.cpp)

[Release notes](../../RELEASE_NOTES.md#v050) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
