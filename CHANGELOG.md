# Changelog

## `v0.2.0` — Branch `feature/v0.2-interaction-architecture`

Preserves the `v0.1.0` baseline on `main` while introducing decoupled 3-mode input control, a 4-level (`L1–L4`) adult conversation hierarchy, native `320×240` Carousel / Single-Focus / 2×2 Grid layouts, and four cross-platform reliability fixes.

### Added
- **Decoupled Input Pipeline (`inputFilter.ts`, `input_arbiter.cpp`)**:
  - Separated muscle/switch signals (`REST`, `CLENCH`/`CLOSE`, `OPEN`, `SWITCH`, plus simulated-only experimental wrist-deviation `LEFT`/`RIGHT`) from navigation commands (`IDLE`, `SELECT`, `NEXT`, `PREVIOUS`).
  - Added three configurable control modes: **Binary** (`CLENCH`/`REST` + auto-scan), **Two-Command** (`SELECT`/`NEXT`/`REST`), and **Directional** (`CLENCH→SELECT`, `LEFT→PREVIOUS`, `RIGHT→NEXT`, `REST→IDLE`).
  - Blocked unvalidated `LEFT`/`RIGHT` experimental signals over live `EMG_BLE` (`EXPERIMENTAL_BLE_BLOCKED`) while supporting them in simulation.
- **L1–L4 Hierarchical Adult Vocabulary (`shared/vocabulary.json`, `shared/vocabulary-schema.json`)**:
  - Replaced flat scenario list with **8 adult L1 categories**, **21 variable-size L2 subcategories**, **70 L3 seed expressions** with contextual follow-ups, personalised phrase authoring, and persistent *Quick Talk*, *Back*, *Undo*, *Repair*, and *Home* access across all modes.
  - Reserved `LlmExpansionAdapter` (`web/src/engine/llmAdapter.ts` & `SCR_L4_EXTENDED`) using deterministic offline templates (`OfflineStubLlmAdapter`) with zero external API calls.
- **CoreS3 `320×240` Display Layouts & Companion Separation**:
  - Implemented **Focus-Centred Carousel** (with previous/next peek cards), **Single-Focus**, and paginated **2×2 Grid** layouts in both React (`CoreS3Simulator.tsx`) and native M5GFX (`firmware/cores3/src/main.cpp`).
  - Separated daily **Communication Mode** from the **Engineering Signal Bench** and added explicit **Simulated Input** vs **BLE** vs **Paused** connection badges.
- **Cross-Platform Tests**:
  - Added `web/tests/crossPlatformParity.test.ts` and portable C++17 `firmware/cores3/test/cross_platform_test.cpp` (compiled in CI with `g++ -std=c++17 -Werror`).

### Fixed (Reliability)
1. **Missing-confidence acceptance**: Packets or CSV/JSON wire frames without an explicit finite `[0..1]` confidence score now reject deterministically with `MISSING_CONFIDENCE` instead of defaulting or passing NaN comparisons.
2. **Reconnect re-arming**: Reconnecting clears stale packet sequence lockouts and sets `armedByRest = !requireRestBetweenActions`, requiring a clean `REST` baseline before firing contractions.
3. **Unintended speech on Undo**: Tracked speech commits via monotonic `speechEventSeq` and `cancelSpeech()` / `stopPlayback()` so `Undo` never re-speaks the preceding utterance in history.
4. **Confirmation bypass in Research Mode**: Enforced explicit confirmation whenever the Engineering Signal Bench (`researchMode`) is active and blocked background target activation while `pendingConfirm` is open.

---

## `v0.1.0` — Baseline (`main`)
- Initial M5Stack CoreS3 + React/TypeScript/Vite EMG AAC prototype.
