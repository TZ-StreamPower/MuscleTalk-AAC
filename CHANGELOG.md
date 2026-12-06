# Changelog

Changes are grouped by the first audited tag containing them. [Release notes](docs/RELEASE_NOTES.md) · [CI results by commit](docs/CI_HISTORY.md)

## v0.5.1

- Added Compose, Rephrase and Continue modes, bounded multi-phrase composition, intent checks and explicit offline/mock/live provenance. Added gateway origin and session-token checks, schema validation and upstream timeouts.
- Added mood and intensity choices at confirmation, profile voice preferences, native clip lookup and expressive metadata in the serial frame. The 40-clip expressive pilot has its own report.
- PlatformIO compiled and 40 Vitest tests passed. The host C++ compile failed on possible string truncation and the web bundle step was skipped.

[Version guide](docs/versions/v0.5.1/README.md) · [Changes since v0.5.0](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.5.0...v0.5.1)

## v0.5.0

- Added optional companion-side L4 providers, a mock-default loopback gateway, candidate validation, original-phrase fallback, mandatory L4 confirmation and privacy controls for telemetry.
- Added native bilingual offline variations and formatting for USB serial speech handoff. Verification failed when the host C++ test could not link the bridge formatter. PlatformIO compilation passed.

[Version guide](docs/versions/v0.5.0/README.md) · [Changes since v0.4.1](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.4.1...v0.5.0)

## v0.4.1

- Replaced the tone-fixture speech workflow with host-local TTS and canonical PCM validation. Raised the native per-clip PSRAM cap to 327,680 bytes. Recorded 568 bilingual clips in the pack report.
- Changed research accounting to distinguish false activation, classification error, selection error, rejected input and intentional cancellation. Removed error inference from Undo and modal Cancel.

[Version guide](docs/versions/v0.4.1/README.md) · [Changes since v0.4.0](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.4.0...v0.4.1)

## v0.4.0

- Widened native phrase references to 16 bits and added a synthetic 274-phrase indexing fixture. The per-screen scan-target limit stays at 24.
- Added EN/zh-Hans audio manifests, WAV checks, Windows SAPI synthesis and tone-fixture generation. Added guided calibration, RMS or classified CSV replay and research task/event exports.

[Version guide](docs/versions/v0.4.0/README.md) · [Changes since v0.3.1](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.3.1...v0.4.0)

## v0.3.1

- Expanded the corpus to 29 subcategories, 248 expressions, 28 follow-ups and eight repair phrases across the existing eight L1 categories.
- Expanded Simplified Chinese to every L3 ID and each of Spanish, French, German and Portuguese to 98 L3 IDs. Added checks for ID uniqueness, translation coverage, glyph bounds and target capacity.

[Version guide](docs/versions/v0.3.1/README.md) · [Changes since v0.3.0](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.3.0...v0.3.1)

## v0.3.0

- Added Industrial List, industrial light/dark themes and hierarchical settings. The companion supports separate interface and communication locales.
- Added English and Simplified Chinese vocabulary, partial Spanish/French/German/Portuguese packs and fallback slots for other locales. Added a native haptic adapter stub.

[Version guide](docs/versions/v0.3.0/README.md) · [Changes since v0.2.0](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.2.0...v0.3.0)

## v0.2.0

- Replaced the scenario list with eight L1 categories, 21 L2 subcategories, 70 L3 expressions and an L4 offline-template interface. Added Carousel, Single Focus and paged 2×2 Grid with a persistent utility dock.
- Separated signals from navigation commands across Binary Auto-Scan, Two-Command and simulated Directional profiles. Preserved the CLOSE alias and GATT UUIDs.
- Rejected missing or invalid non-touch confidence, cleared stale sequence state on reconnect, stopped speech on Undo, and locked confirmation in the Engineering Signal Bench. Added a portable C++17 test to CI.

[Version guide](docs/versions/v0.2.0/README.md) · [Changes since v0.1.0](https://github.com/TZ-StreamPower/MuscleTalk-AAC/compare/v0.1.0...v0.2.0)

## v0.1.0

- Introduced scenario boards, five communication domains plus Favourites, 30 English phrases, 90 contextual follow-ups and four repair utterances.
- Added forearm OPEN/CLOSE/REST and single-switch scanning, configurable timing, BLE input, touch, confirmation and Undo. The companion supports JSON/OBF interchange and browser speech. The device reads local clips and can emit earcons.

[Version guide](docs/versions/v0.1.0/README.md) · [Baseline source](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/d853b98fedf25f4ce60ce754855152c3a844db9f)
