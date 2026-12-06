# MuscleTalk-AAC v0.3.0

Industrial List and multilingual settings. Historical source branch `feature/v0.3-industrial-multilingual`, commit [`90d19ec`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/90d19ec0cfedef149218d0da7024f6615f45bc66).

Industrial List joins Carousel, Single Focus and 2×2 Grid on the 320×240 target. Switch between light and dark themes in Settings. The companion distinguishes the interface language from the communication language, so the operator can read controls in one language while the speaker selects phrases in another.

The corpus still contains 70 L3 expressions. English and Simplified Chinese cover all 70. Each Spanish, French, German and Portuguese pack translates four L3 IDs at this tag, with English fallback. The native locale selector cycles through English and Simplified Chinese. The native haptic adapter exposes feedback events as a stub.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

19 Vitest tests passed. The host C++ test ran, the web bundle built and PlatformIO compiled the firmware. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47564436824)

Tagged sources · [registry.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/90d19ec0cfedef149218d0da7024f6615f45bc66/shared/locales/registry.json) · [vocab-translations.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/90d19ec0cfedef149218d0da7024f6615f45bc66/shared/locales/vocab-translations.json) · [haptic_adapter.h](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/90d19ec0cfedef149218d0da7024f6615f45bc66/firmware/cores3/include/haptic_adapter.h)

[Release notes](../../RELEASE_NOTES.md#v030) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
