# MuscleTalk-AAC v0.1.0

Scenario boards and switch scanning. Historical source branch `main`, commit [`d853b98`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/d853b98fedf25f4ce60ce754855152c3a844db9f).

Choose one of five scenario boards (Quick Talk, Daily Life, Healthcare, Social Life or My World), or open Favourites. The English vocabulary has 30 core phrases, 90 follow-ups and four repair phrases. The companion can edit favourites and phrases, and import or export MuscleTalk JSON and Open Board Format boards.

With the forearm profile, OPEN advances, CLOSE selects and REST re-arms. With a single switch, wait for the scan highlight and select. Disconnect pauses scanning. Browser speech uses the available system voice. The CoreS3 tries a local WAV at `/aac/audio/<id>.wav` and falls back to a tone. Provision speech clips separately.

## Using this version

From a copy of the tagged source, run `npm ci` and `npm run dev` at the repository root to open the web companion and simulator. The native target is the M5Stack CoreS3. Physical display, touch, speaker and live EMG performance have no recorded bench results in this audit.

## Recorded verification

13 Vitest tests passed, the web bundle built and PlatformIO compiled the firmware. A separate Pages run failed at Configure Pages after its web build succeeded. [Verification run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47443507287) · [Pages run](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47443507400)

Tagged sources · [vocabulary.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/d853b98fedf25f4ce60ce754855152c3a844db9f/shared/vocabulary.json) · [input-protocol.json](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/d853b98fedf25f4ce60ce754855152c3a844db9f/shared/input-protocol.json)

[Release notes](../../RELEASE_NOTES.md#v010) · [CI record](../../CI_HISTORY.md) · [Research evidence](../../RESEARCH.md) · [Project overview](../../../README.md)
