# CI history by release commit

The links below identify GitHub Actions push runs on the eight audited commit SHAs. Counts come from the Vitest logs. “Host C++” refers to the Linux C++17 state-machine and arbiter executable. “PlatformIO” refers to the independent `m5stack-cores3` compile job. All eight shared-header drift checks passed. Deployment is a separate workflow.

| Tag | Commit | Verification run | Vitest passed | Host C++ | Production web build | PlatformIO |
| --- | --- | --- | ---: | --- | --- | --- |
| v0.1.0 | [`d853b98`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/d853b98fedf25f4ce60ce754855152c3a844db9f) | [#1](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47443507287) | 13 | No step | Passed | Passed |
| v0.2.0 | [`22b736a`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/22b736a402ed24ba24d1f6a4a1b0cf6773cfb0b3) | [#2](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47531114762) | 15 | Passed | Passed | Passed |
| v0.3.0 | [`90d19ec`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/90d19ec0cfedef149218d0da7024f6615f45bc66) | [#3](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47564436824) | 19 | Passed | Passed | Passed |
| v0.3.1 | [`991083a`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/991083ab4a0b4d81a90114284e1d9cf91d1c80f0) | [#4](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47566659493) | 24 | Passed | Passed | Passed |
| v0.4.0 | [`9b1bf8d`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/9b1bf8d031bef234bd95ec305d5790882077b5af) | [#5](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47568088443) | 29 | Passed | Passed | Passed |
| v0.4.1 | [`3319b82`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/3319b826d885fbaf8dc435fd19df38c777222069) | [#6](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47580793002) | 29 | Passed | Passed | Passed |
| v0.5.0 | [`210fc42`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/210fc422f7d161b397f8df950632849a6f7611f3) | [#7](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47583402784) | 34 | Link failed | Skipped | Passed |
| v0.5.1 | [`73e7450`](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/73e745076782cab28cc32aa5c329e5b1d138b4e1) | [#8](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47654089961) | 40 | Compile failed | Skipped | Passed |
| v0.5.2 | `feature/v0.5.2-expressive-intelligence` | [#9+](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions) | 45 | Passed (with `over_256_test`) | Passed | Passed |

## Failure details

- **v0.1.0 Pages** ran on the baseline commit. Tests and the production web build passed. `actions/configure-pages@v5` reported `Get Pages site failed` and `HttpError: Not Found`. Artifact upload and deployment were skipped. The log does not establish which Pages setting or permission caused the lookup failure. [Pages job log](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47443507400/job/145427003808)
- **v0.5.0 host C++** failed at link time with an undefined reference to `MtL4AudioBridge::formatTtsHandoffFrame`. The workflow's `g++` command compiled the arbiter, state machine and test, omitting `l4_audio_bridge.cpp`, which defines the symbol. The test executable never ran. [Failed job](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47583402784/job/145872796609) · [Tagged workflow](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.5.0/.github/workflows/firmware-ci.yml)
- **v0.5.1 host C++** stopped earlier, during compilation. GCC promoted possible `snprintf` truncations to errors under `-Werror=format-truncation`. The diagnostics name `rebuildPendingSpeech` (lines 280 and 284) and `buildTargets` (544, 549 and 571) in `aac_state_machine.cpp`. This run never reached linking or execution. [Failed job](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/47654089961/job/146096428540) · [Tagged source](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.5.1/firmware/cores3/src/aac_state_machine.cpp)

CI invoked the standard cross-platform executable from v0.2.0 onward. The separate over-256 C++ fixture introduced in v0.4.0 is present in source but absent from the host-test command. The firmware job compiles and uploads binaries. Physical flashing, live two-board BLE, audio playback and participant sessions fall outside these jobs. [Workflow at v0.5.1](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.5.1/.github/workflows/firmware-ci.yml)
