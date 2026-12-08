# Changelog

## v0.5.5 (in progress) — Branch `feature/v0.5.5-final-product-integration`

- **Phase 1 (flashed, visually unverified by agent)**: CoreS3 defaults to Carousel (persistence key `ui2`; encoding 0=Carousel, 1=List, 2=Grid); the small dock is replaced by a 44 px icon-over-label Actions bar; list/grid/carousel geometry re-fitted so nothing overlaps the bar. New `BACK` navigation command (shared protocol, generator, firmware arbiter, Web); the Directional/four-gesture profile binds `OPEN` (EXTEND) to BACK. Four-gesture recognition remains **experimental/simulated**; `LEFT`/`RIGHT` stay blocked from BLE.
- **Phase 2**: Settings regrouped into Display & Appearance, Access & Interaction, Voice Library, Communication, Device & System. Graphite/Ceramic only (+ High Contrast overlay), brightness (persisted), live battery and link status. Calibration/research bench are directed to the PC companion.
- **Phase 3 tooling**: `kokoro_tts_pipeline.py --stage batch` now resumes and generates only missing clips.
- Not executed locally: native C++17 tests (no host compiler; CI runs them). 3 Web suites (audioPackTooling, kokoroVoiceLibraryV054, localL4Gateway) fail on a Node/vitest import SyntaxError that also reproduces in the untouched v0.5.4 reference tree.

## Unreleased — Branch `hardware/cores3-first-test` (CoreS3 accessibility refinement)

- **CoreS3 native Settings hub**: grouped Appearance (Dark/Light/Monochrome/Greyscale/High Contrast), Accessibility (large bilingual text, pictograms, reduced motion, bold focus), Category colours & vividness, Interaction, Voice (persistent Silent Mode, ON by default) and Layout. Preferences persist in NVS (`ui` key; Silent Mode in `silent`).
- **Layouts**: List, Carousel and Grid retained; Single removed. Unknown/legacy persisted layouts (including Single) migrate to List on both firmware and Web (`loadPersistedConfig`).
- **Rendering**: full-surface semantic colour blocks on L1–L3 with luminance-based accessible foregrounds, 28/40 px line pictograms drawn natively, and a black/white double-ring focus indicator independent of block colour.
- Web Simulator: Single layout hidden from controls/cycling; type retained for config-import compatibility.
- Note: native C++17 tests were extended (`testNativeSettings`) but could not be executed locally (no host compiler); CI runs them.

## `v0.5.2` — Branch `feature/v0.5.2-expressive-intelligence`

Refines LLM and expressive speech integration across Web and native CoreS3 firmware while keeping all baseline L1–L3 AAC offline, preserving `main` and all historical tags (`v0.1.0`–`v0.5.1`).

### Added
- **Expressive L4 & Personality Integration (`llmAdapter.ts`, `expressiveVoice.ts`)**:
  - Integrated user-selected `mood` (8 presets), `intensity` (`Soft` / `Normal` / `Strong`), `personaSummary`, and `explicitContext` into `OfflineStubLlmAdapter`, `MockIntelligentL4Provider`, and local gateway prompts without double-wrapping pre-styled candidates in Confirm Speech.
  - Improved `joinFragmentsNatural` (`1–3` fragments in `en` and `zh-Hans`) and contextual `CONTINUE` phrasing.
- **Urgency & Intent Preservation (`intentGuards.ts`)**:
  - Added `hasUrgentIntent` / `URGENCY_DOWNGRADED` checks to reject unrequested delaying hedges on urgent clinical phrases, complementing polarity, negation, digit, and first-person autonomy guards.
- **Confirm Speech Wording Regeneration & Reconfirmation (`aacEngine.ts`, `CoreS3Simulator.tsx`, `aac_state_machine.cpp`)**:
  - Added optional `Regenerate` (`↻`) in Confirm Speech across `BINARY_SCAN`, `TWO_COMMAND`, `DIRECTIONAL`, touch, and native CoreS3 `320×240` UI, gating speech while regenerating and requiring explicit reconfirmation.
- **Gateway Validation, Token Budgets, Dedup & Cancellation (`local-l4-gateway.mjs`, `llmAdapter.ts`)**:
  - Added bounded `maxOutputTokens` (`64–512`), `liveApiApproved` gate (mock testing by default), configurable Gemini/Claude model validation in `/api/l4/ping`, in-flight + LRU request deduplication, and `AbortController` cancellation.
- **30-Case Bilingual Benchmark (`scripts/run-l4-benchmark.mjs`, `shared/l4-expressive-benchmark-cases.json`)**:
  - Added 30-case (`15` EN + `15` `zh-Hans`) evaluation comparing `OFFLINE_TEMPLATES` (`MEASURED`), `MOCK_LOCAL` (`SIMULATED`), and dry-run gateway adapters (`SIMULATED_UPSTREAM_FIXTURE`), keeping `LIVE_CLOUD_PROVIDERS` unexecuted (`null`) without user approval.
- **CI & Documentation (`firmware-ci.yml`, `docs/repository-maintenance.md`, `README.md`)**:
  - Fixed Linux GCC `-Wformat-truncation` in `aac_state_machine.cpp`, added missing `l4_audio_bridge.cpp` and `over_256_test.cpp` to `.github/workflows/firmware-ci.yml`, and documented repository maintenance policies.

---

## `v0.5.1` — Branch `feature/v0.5.1-llm-refinement`
- Added `Compose` / `Rephrase` / `Continue` L4 modes (`1–3` fragments), hardened local loopback gateway (`401`/`403`/`400`/`429`/`504`), configurable model IDs, `My Voice & Personality` controls (8 moods, 3 intensities, per-profile persistence, default mood reset), 20-phrase (40-clip) bilingual expressive-audio pilot, and native CoreS3 Mood/Intensity/L4 parity.

## `v0.5.0` — Branch `feature/v0.5-intelligent-communication`
- Introduced L4 extended-expression architecture, offline templates, mock provider, privacy-gated local gateway, mandatory L4 confirmation, browser TTS, and documented CoreS3 `[L4_TTS_REQ]` bridge.

## `v0.4.1` — Branch `feature/v0.4.1-research-audio`
- Generated 568 real offline EN/`zh-Hans` speech WAV clips (22 survival/repair clips in CoreS3 `LittleFS`), 5-way research error taxonomy, and synthetic CSV replay-to-export validation.

## `v0.4.0` — Branch `feature/v0.4-research-readiness`
- Upgraded vocabulary indices to `uint16_t` (>256-phrase tested), configurable EMG calibration, CSV signal replay, and research session logging/CSV export.

## `v0.3.1` — Branch `feature/v0.3.1-corpus-expansion`
- Expanded bilingual corpus to `8` L1 categories, `29` L2 subcategories, and `248` L3 expressions (`en` + `zh-Hans`).

## `v0.3.0` — Branch `feature/v0.3-industrial-multilingual`
- Industrial Graphite Dark / Ceramic Light UI, bilingual `en` + `zh-Hans` support, `shared_aac_data.h` single source of truth.

## `v0.2.0` — Branch `feature/v0.2-interaction-architecture`
- Decoupled 3-mode input architecture (`BINARY_SCAN`, `TWO_COMMAND`, `DIRECTIONAL`), `L1–L4` hierarchy, `320×240` layouts, and cross-platform reliability fixes.

## `v0.1.0` — Baseline (`main`)
- Initial M5Stack CoreS3 + React/TypeScript/Vite EMG AAC prototype.
