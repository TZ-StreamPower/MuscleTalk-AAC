# MuscleTalk-AAC v0.2.0

Three control modes and hierarchical conversation. Historical source branch `feature/v0.2-interaction-architecture`, commit [`22b736a`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/22b736a402ed24ba24d1f6a4a1b0cf6773cfb0b3).

Choose Binary Auto-Scan for one active signal, Two-Command for self-paced advance and select, or Directional for simulated previous/next. CLENCH retains the legacy CLOSE alias. LEFT and RIGHT represent experimental wrist deviation and are blocked on EMG_BLE. Wire packets require explicit confidence.

Choose one of eight categories, then one of 21 subcategories and an expression from the 70-phrase corpus. L4 offers offline templates. Carousel, Single Focus and 2×2 Grid share a utility dock for Quick Talk, Back, Undo, Repair and Home. Undo silences speech. The Engineering Signal Bench enforces confirmation, and reconnect requires REST when the profile uses rest re-arming.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

15 Vitest tests passed. The host C++ test ran, the web bundle built and PlatformIO compiled the firmware. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47531114762)

Tagged sources · [input-protocol.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/22b736a402ed24ba24d1f6a4a1b0cf6773cfb0b3/shared/input-protocol.json) · [interaction-spec.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/22b736a402ed24ba24d1f6a4a1b0cf6773cfb0b3/shared/interaction-spec.json) · [vocabulary.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/22b736a402ed24ba24d1f6a4a1b0cf6773cfb0b3/shared/vocabulary.json)

[Release notes](../../RELEASE_NOTES.md#v020) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
