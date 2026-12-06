# Release notes

These retrospective notes are based on the tagged source trees and GitHub Actions job logs. From v0.3.0 through v0.5.1 the README in each tag still describes v0.2.0. The guides under `docs/versions/` reconstruct those releases from their code, vocabulary and reports. The version guides point to the corresponding source snapshots. [CI evidence](CI_HISTORY.md) · [Cumulative changelog](../CHANGELOG.md)

## v0.5.2

**Expressive intelligence, wording regeneration, 30-case benchmark & CI parity**

Integrates user-defined `mood`, `intensity`, `personaSummary`, and `explicitContext` directly into L4 generation without double-wrapping pre-styled candidates in Confirm Speech. Adds `URGENCY_DOWNGRADED` intent guards, optional Confirm Speech wording regeneration with mandatory explicit reconfirmation across all 3 input modes and native CoreS3, bounded token budgets (`64–512`), request deduplication, `AbortController` cancellation, and a 30-case bilingual benchmark (`shared/l4-expressive-benchmark-report.json`) strictly separating `MEASURED` vs `SIMULATED` metrics (`0` paid API calls). Fixes Linux GCC `-Werror=format-truncation` and the missing `l4_audio_bridge.cpp` linker input in `.github/workflows/firmware-ci.yml`.

[v0.5.2 guide](versions/v0.5.2/README.md)

## v0.5.1

**L4 refinement and expressive voice**

Compose can combine up to three L3 fragments. Rephrase and Continue offer alternative wording. Confirmation opens on Speak Now, with optional mood and intensity adjustments. Candidate checks cover changes such as altered negation, refusal or numbers. The local gateway distinguishes mock and live responses and requires a session token for generation.

The baseline bilingual pack and expressive pilot are separate. The pilot report covers 40 files, and the tagged generator output needs a path and filename mapping for native lookup. PlatformIO compiled the target and 40 Vitest tests passed. Host GCC stopped on possible truncation before the C++ tests or web build could run.

[v0.5.1 guide and tagged sources](versions/v0.5.1/README.md)

## v0.5.0

**Optional L4 generation and speech handoff**

The companion can suggest L4 candidates from templates, a mock, or an explicitly enabled host gateway. Users can choose a candidate, keep the original or cancel. Gateway access and speech-text logging have separate privacy settings. CoreS3 retains an offline template path and can emit a request for host speech.

The tagged CI run passed header synchronization, Vitest and PlatformIO. The host test failed to link the bridge formatter and the subsequent web build was skipped. The tag supplies a serial frame format, with end-to-end host speech and device playback still unverified.

[v0.5.0 guide and tagged sources](versions/v0.5.0/README.md)

## v0.4.1

**Offline speech and research outcome definitions**

The speech pack moves to local OS synthesis. The checked-in report records 568 verified WAV files. Provision the full bilingual pack on microSD or a 22-clip core subset on LittleFS. The repository distributes the tooling and measurement report separately from the synthesized assets.

The meaning of the error columns changes here. For comparisons with v0.4.0, retain the original event records and identify which events had intent labels or operator annotations. An intentional Undo now has its own outcome.

[v0.4.1 guide and tagged sources](versions/v0.4.1/README.md)

## v0.4.0

**Calibration, CSV replay and task telemetry**

Research sessions can record a task and replay classified signals or RMS envelopes with source labels. The event CSV captures individual inputs and utterances. The summary CSV captures task-level counts and completion time. In this version Undo or a cancelled confirmation can inflate the false-activation count.

The 274-entry fixture tests the new index representation in source. The shipped vocabulary still contains 248 L3 phrases. Audio-pack tooling can generate tone fixtures, so the presence of a valid WAV header alone says nothing about intelligible speech.

[v0.4.0 guide and tagged sources](versions/v0.4.0/README.md)

## v0.3.1

**Expanded adult vocabulary**

The English and Simplified Chinese corpora now cover all 248 L3 IDs. Each of the four partial European-language packs translates 98 L3 IDs (39.5%). Corpus totals count 28 follow-ups and eight repairs separately from L3.

When comparing navigation tasks to v0.3.0, record the subcategory and phrase ID. The increase from 21 to 29 subcategories and from 70 to 248 L3 items changes scan paths even when the control mode stays the same.

[v0.3.1 guide and tagged sources](versions/v0.3.1/README.md)

## v0.3.0

**Industrial List and multilingual settings**

Industrial List offers a fourth layout for the same 320×240 screen. Light/dark themes, hierarchical settings and separate interface and communication language choices let the companion operator configure the display without changing the vocabulary hierarchy.

For language comparisons, record the platform and locale. The browser provides fallback text for incomplete packs, and its voice list depends on the operating system. The native build exposes English and Simplified Chinese. A haptic event in the software indicates a feedback request only.

[v0.3.0 guide and tagged sources](versions/v0.3.0/README.md)

## v0.2.0

**Three control modes and hierarchical conversation**

The speaker can now navigate category → subcategory → expression, then optionally open an offline extension. The five utility controls remain reachable in each control mode. An active signal is interpreted through the selected profile, so the same physical gesture can be bound to a different command.

For an older BLE transmitter, retain the existing service and characteristic UUIDs, send explicit confidence with each packet, and send REST after reconnect when the profile requires it. Legacy CLOSE maps to CLENCH. Directional wrist inputs are simulation-only.

[v0.2.0 guide and tagged sources](versions/v0.2.0/README.md)

## v0.1.0

**Scenario boards and switch scanning**

For a first session, choose a scenario and select an utterance by touch, EMG-style navigation or a timed switch. Voice on the device requires matching phrase-ID WAV files. Custom vocabulary can be exchanged with the companion as JSON or OBF. Device vocabulary is compiled from shared data.

The firmware and web verification jobs passed. A separate Pages job built the web app but failed while looking up the Pages site, so that run produced no deployment.

[v0.1.0 guide and tagged sources](versions/v0.1.0/README.md)
