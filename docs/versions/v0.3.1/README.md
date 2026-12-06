# MuscleTalk-AAC v0.3.1

Expanded adult vocabulary. Historical source branch `feature/v0.3.1-corpus-expansion`, commit [`991083a`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/991083ab4a0b4d81a90114284e1d9cf91d1c80f0).

The eight categories now lead to 29 subcategories and 248 L3 expressions, plus 28 follow-ups and eight repair phrases. The corpus adds language for decisions such as consent, shopping and payment. Favourites and Repair remain accessible without descending through the hierarchy.

English and Simplified Chinese cover all 248 L3 expressions. Each of the Spanish, French, German and Portuguese packs covers 98 of the 248, including at least one expression in every L2 subcategory. This count excludes category labels, follow-ups and repairs. The 248-phrase corpus still fits the earlier 8-bit phrase reference.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

24 Vitest tests passed. The host C++ test ran, the web bundle built and PlatformIO compiled the firmware. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47566659493)

Tagged sources · [vocabulary.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/991083ab4a0b4d81a90114284e1d9cf91d1c80f0/shared/vocabulary.json) · [vocab-translations.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/991083ab4a0b4d81a90114284e1d9cf91d1c80f0/shared/locales/vocab-translations.json) · [corpusValidation.test.ts](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/991083ab4a0b4d81a90114284e1d9cf91d1c80f0/web/tests/corpusValidation.test.ts)

[Release notes](../../RELEASE_NOTES.md#v031) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
