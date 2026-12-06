# Research evidence and limitations

MuscleTalk-AAC targets adults with post-stroke aphasia and upper-limb motor impairment. The eight audited tags contain software, synthetic fixtures and host-generated audio reports. They supply no participant outcome series or physical CoreS3/EMG bench report. Communication speed, fatigue, electrode classification accuracy and clinical benefit remain open research questions. [Historical verification runs](CI_HISTORY.md)

## Interpreting a session export

1. Record the tag, task and participant pseudonym or fixture ID, dataset label, control mode, layout and communication locale. Keep calibration source, confidence threshold, rest requirement and refractory interval with the session. They affect which contractions reach the communication screen.
2. In the Engineering Signal Bench, choose one of the five tasks (report pain, request water, repair communication, express a choice, or shop/pay). The event CSV gives the timestamped sequence and rejection detail. The summary CSV gives completion, elapsed time, activations, utterances and outcome counts. An unfinished task has no completion time. [Task definitions and CSV fields](../web/src/engine/researchSession.ts)
3. Keep provenance with every result. The replay parser accepts classified signals and confidence, or RMS envelopes and channel. `SYNTHETIC_TEST` is simulated. `MEASURED_CSV` and `EMG_BLE` map to measured by source label, and touch has a separate provenance. A manually selected source label needs a corresponding acquisition record to support a measurement claim. `LEFT` and `RIGHT` are experimental simulation inputs blocked on the live EMG BLE path. [Replay and calibration](../web/src/engine/emgReplay.ts) · [Input contract](../shared/input-protocol.json)

The web panel’s **Sample Rest** and **Sample Clench** buttons generate random sample values even when the operator selects **Measured Sensor Calibration**. That selector changes the recorded calibration source. Use a trace with a documented acquisition history when reporting measured EMG results. [Calibration panel](../web/src/components/ResearchSessionPanel.tsx)

## Changes in outcome definitions

In v0.4.0, removing an utterance or cancelling confirmation could increase the false-activation count. From v0.4.1 the export distinguishes the following outcomes. Historical totals need event-level review before pooling across that boundary. [v0.4.0 event handling](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.4.0/web/src/App.tsx) · [v0.4.1 replay and intent labels](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.4.1/web/src/engine/emgReplay.ts)

| Event | How to interpret it |
| --- | --- |
| `FALSE_ACTIVATION` | An active signal was accepted when rest or no gesture was intended, as shown by ground truth or annotation. |
| `CLASSIFICATION_ERROR` | The accepted gesture differs from the intended gesture, according to a label or annotation. |
| `SELECTION_ERROR` | A valid gesture selected the wrong target, for example because of scan timing. This needs annotation. |
| `INPUT_REJECTED` | The arbiter blocked the input. Preserve its reason, such as low confidence or a missing rest baseline. |
| `INTENTIONAL_CANCEL` | Undo or Cancel records a deliberate correction. It provides no independent evidence of an EMG error. |

The v0.4.1 synthetic pain-task fixture illustrates the distinction. Its expected summary is 22,400 ms to completion, one rejection, one false activation, one classification error, one selection error, two intentional cancels and zero measured events. Those values describe the scripted input sequence. [Replay fixture and assertions](https://github.com/TZ-StreamPower/MuscleTalk-AAC/blob/v0.4.1/web/tests/researchSession.test.ts)

## Audio and L4 evidence

- **Baseline speech.** The v0.4.1 host report records 568 verified English/Simplified Chinese clips, 53.15 MiB combined, and a 22-clip, 1.91 MiB LittleFS subset. The maximum baseline file was 179,236 bytes against the 327,680-byte per-clip cap. The tagged source excludes synthesized WAVs. CI checks report fields and conditionally inspects local files when present. The report establishes file measurements only. [Pack report](../shared/audio-pack-report.json) · [Audio test](../web/tests/audioPackTooling.test.ts)
- **Expressive pilot.** The v0.5.1 report records 40 verified files for 20 phrases in two languages (4.92 MiB total, largest file 218,802 bytes). Mean RMS amplitude rose from 1,148 (soft) to 1,780 (normal) to 2,541 (strong). These are file-level measurements. Pitch response varies by voice, and listener recognition of mood and intelligibility have no reported scores. [Pilot report](../shared/expressive-audio-pilot-report.json) · [Native lookup mismatch](CORES3_L4_AUDIO_BRIDGE.md)
- **L4 sessions.** From v0.5.0, retain provider, generation latency, candidate selection, original-phrase use and fallback for each task. In v0.5.1 also distinguish `OFFLINE`, `MOCK` and `LIVE` and record model and mode. Default settings use offline templates, disable gateway access and redact private text in research events. The serial speech handoff itself carries utterance text. The tagged gateway tests use controlled requests and doubles. Live provider performance and user judgments about preservation of intent require separate observations. [Companion settings](../web/src/engine/llmAdapter.ts) · [Gateway tests](../web/tests/localL4Gateway.test.ts)

## Hardware evidence still needed

| Component | Available evidence | Physical observation still needed |
| --- | --- | --- |
| Display, touch and scanning | 320×240 simulator, native rendering and input logic, PlatformIO compile | On-screen fit and legibility, touch accuracy, scan timing and recovery on a powered CoreS3 |
| BLE and surface EMG | Packet format, arbitration, disconnect/re-arm logic, simulated and replay inputs | Two-board link with an electrode-equipped transmitter, measured dropouts, latency, confidence and rest re-arming |
| Storage and speaker | Host WAV reports, SD/LittleFS lookup, PSRAM cap and earcon fallback | Mount the intended media, allocate the buffer, hear the selected phrase and verify fallback on the device |
| Haptics | Native adapter stub for tick, select, confirm and reject | An implemented actuator driver and observed physical feedback |
| Dynamic L4 speech | Offline device composition, explicit confirmation and a serial frame formatter | A connected receiver, matching speech output and observed end-to-end timing |

[Native input adapter](../firmware/cores3/src/ble_input_adapter.cpp) · [Native haptic adapter](../firmware/cores3/include/haptic_adapter.h) · [CoreS3 speech handoff](CORES3_L4_AUDIO_BRIDGE.md)
