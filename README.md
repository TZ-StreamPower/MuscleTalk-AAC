> **RMMS · 2026-12-14** · [Handover](docs/rmms/README.md) · [Current task](.handoff/task.json) · [Agent workflow](.handoff/OPERATIONS.md) · [Live draft](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pulls?q=is%3Apr+is%3Aopen+head%3Aautomation%2Fclaude-handoff)
>
> Development baseline v0.5.5 in progress (10e104c). The Kokoro report records 2,272 generated clips. Device playback and end-to-end EMG remain unverified. Version labels below describe an earlier snapshot.

# MuscleTalk-AAC `v0.5.2` (`feature/v0.5.2-expressive-intelligence`)

An embedded-first, surface-EMG and adaptive-switch Augmentative and Alternative Communication (AAC) research prototype for adults with post-stroke aphasia and motor impairments.

> **Branch note**: `v0.5.2` is developed on `feature/v0.5.2-expressive-intelligence` (from `v0.5.1`). The `v0.1.0` baseline remains preserved on `main` (tag `v0.1.0`), alongside all historical release tags (`v0.2.0`–`v0.5.1`).

---

## Highlights in `v0.5.2`

1. **Decoupled Three-Mode Input & Industrial `320×240` CoreS3 Parity**:
   - **Binary (`BINARY_SCAN`)**, **Two-Command (`TWO_COMMAND`)**, and **Directional (`DIRECTIONAL` — Simulated)** control modes with `uint16_t` (>256-phrase) vocabulary indexing, Graphite Dark / Ceramic Light themes, and 4 layouts (`List`, `Carousel`, `Single-Focus`, `2×2 Grid`).
   - Backward-compatible BLE GATT contract requiring explicit `[0..1]` confidence scores and `REST` re-arming.

2. **Bilingual Adult Corpus (`248` L3 Expressions) & Offline Speech Assets**:
   - **8 L1 categories**, **29 L2 subcategories**, **248 L3 expressions** (`en` + `zh-Hans`), follow-ups, and repair phrases.
   - Offline audio-pack tooling (`npm run build:audio-pack`, `npm run build:expressive-pilot`) producing canonical `16 kHz` mono `PCM16` `.wav` assets (`568` baseline clips + `40`-clip bilingual expressive pilot, gitignored under `dist/`), with `22` survival/repair fallback clips staged in `firmware/cores3/data/aac/audio/` for CoreS3 `LittleFS`.

3. **Expressive Intelligence (`L4`) & Personality Control (`v0.5.x`)**:
   - **L4 Modes & Multi-Fragment Composition**: `Rephrase`, `Compose` (`1–3` explicitly selected L3 fragments), and `Continue` modes generating up to `3` concise bilingual candidates, integrating user-defined `mood`, `intensity` (`Soft` / `Normal` / `Strong`), `personaSummary`, and `explicitContext`.
   - **Intent, Consent, Refusal, Urgency & Negation Safety**: Preserves affirmative consent, explicit refusal, clinical urgency (`URGENCY_DOWNGRADED` rejection), negation counts, numbers, and first-person autonomy across both Web and CoreS3 firmware.
   - **Confirm Speech Wording Regeneration & Reconfirmation**: Optional `Regenerate` (`↻`) with mandatory explicit reconfirmation (`RECONFIRM NEW WORDING`) across all 3 input modes and native CoreS3 `MtAacStateMachine`.
   - **Hardened Local Loopback Gateway**: `scripts/local-l4-gateway.mjs` enforces Origin allowlists (`403`), timing-safe session bearer auth (`401`), bounded token budgets (`64–512`), sliding-window rate limits (`429`), `AbortController` timeouts/cancellation (`504`), request deduplication, mock-by-default execution (`liveApiApproved: false`), and honest `OFFLINE` / `MOCK` / `LIVE` provenance.

4. **30-Case Bilingual Benchmark & Research Bench**:
   - `npm run bench:l4-expressive` evaluates `30` bilingual cases (`15` EN + `15` `zh-Hans`) across `OFFLINE_TEMPLATES` (`MEASURED`), `MOCK_LOCAL` (`SIMULATED`), and dry-run gateway fixtures (`SIMULATED_UPSTREAM_FIXTURE`), strictly separating measured vs simulated metrics (`0` paid API calls).

---

## Quick Start

```bash
npm install
npm test                    # Runs 13 Vitest suites (45 tests)
npm run build               # Syncs shared/*.json -> firmware header and builds web/dist
npm run bench:l4-expressive # Runs 30-case bilingual L4 benchmark (0 live API calls)
npm run preview             # Serves production preview at http://127.0.0.1:4173/
```

### Native CoreS3 Firmware & C++17 Host Verification
```bash
npm run sync:firmware
g++ -std=c++17 -Wall -Wextra -Werror -Ifirmware/cores3/include \
  firmware/cores3/src/input_arbiter.cpp \
  firmware/cores3/src/aac_state_machine.cpp \
  firmware/cores3/src/l4_audio_bridge.cpp \
  firmware/cores3/test/cross_platform_test.cpp -o /tmp/mt_cross_platform_test && /tmp/mt_cross_platform_test
pio run -d firmware/cores3 -e m5stack-cores3
```

See [CHANGELOG.md](./CHANGELOG.md), [docs/CORES3_L4_AUDIO_BRIDGE.md](./docs/CORES3_L4_AUDIO_BRIDGE.md), and [docs/repository-maintenance.md](./docs/repository-maintenance.md) for release notes and maintenance policies.
