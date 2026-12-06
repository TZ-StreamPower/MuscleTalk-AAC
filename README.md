# MuscleTalk-AAC

MuscleTalk-AAC is a communication research prototype for adults with post-stroke aphasia and upper-limb motor impairments. It pairs a 320×240 M5Stack CoreS3 with a React companion and simulator. On the device, the user can choose a category, narrow it to a task and select an expression (L1–L3) offline. Optional L4 wording assistance on the companion can use a provider through a host gateway.

This maintenance branch documents the eight tags from v0.1.0 through v0.5.1. The source baseline on `main` is v0.1.0. At v0.5.1, all 40 Vitest tests and the PlatformIO compile passed. The host C++ compilation failed and CI skipped the production web build. Physical CoreS3 and live EMG performance remain unverified. [CI history](docs/CI_HISTORY.md) · [Research evidence and limitations](docs/RESEARCH.md)

## Use the companion

From the repository root with Node.js and npm installed (CI used Node 22), run `npm ci`, then `npm run dev` and open the local URL printed by Vite. In Communication Mode, start with Quick Talk or choose a category. Binary Auto-Scan lets the user select with a single active signal. Two-Command adds a separate advance signal. Directional previous/next uses simulated wrist inputs. The Engineering Signal Bench supports calibration and replay.

The v0.5.1 vocabulary has eight categories, 29 subcategories and 248 L3 expressions. Browser speech depends on installed voices. CoreS3 speech requires locally provisioned WAVs, with tone feedback when clips are unavailable. [CoreS3 audio paths and serial handoff](docs/CORES3_L4_AUDIO_BRIDGE.md)

## Version guides

| Historical README | Main change |
| --- | --- |
| [v0.1.0](docs/versions/v0.1.0/README.md) | Scenario boards and switch scanning |
| [v0.2.0](docs/versions/v0.2.0/README.md) | Three control modes and hierarchical conversation |
| [v0.3.0](docs/versions/v0.3.0/README.md) | Industrial List and multilingual settings |
| [v0.3.1](docs/versions/v0.3.1/README.md) | Expanded adult vocabulary |
| [v0.4.0](docs/versions/v0.4.0/README.md) | Calibration, CSV replay and task telemetry |
| [v0.4.1](docs/versions/v0.4.1/README.md) | Offline speech and research outcome definitions |
| [v0.5.0](docs/versions/v0.5.0/README.md) | Optional L4 generation and speech handoff |
| [v0.5.1](docs/versions/v0.5.1/README.md) | L4 refinement and expressive voice |

[Cumulative changelog](CHANGELOG.md) · [Release notes](docs/RELEASE_NOTES.md) · [Architecture constraints recorded for v0.2.0](AGENTS.md)
