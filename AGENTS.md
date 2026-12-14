# AGENTS.md — MuscleTalk-AAC Architecture & Design Constraints

This document records the authoritative architecture, clinical UX rules, and technical boundaries of **MuscleTalk-AAC** (updated for `v0.2.0` on `feature/v0.2-interaction-architecture`; `v0.1.0` baseline preserved on `main`).

---

## 1. Mission & Clinical Target
- **Target users**: Adults with post-stroke aphasia and upper-limb motor impairments (hemiparesis, spasticity, fatigue).
- **Embedded-first principle**: Primary L1–L3 communication must operate deterministically offline on an **M5Stack CoreS3 (ESP32-S3, 320×240 IPS)** without cloud connectivity, runtime LLMs, paid APIs, or a backend server.
- **Dignified adult language**: Categories, subcategories, expressions, follow-ups, and repair phrases must remain respectful, concise, and adult-oriented.

---

## 2. Repository Architecture & Single Source of Truth

```text
MuscleTalk-AAC/
├── shared/                       # Canonical JSON specifications (v0.2.0)
│   ├── design-tokens.json        # Warm Claude-inspired palette & 320x240 layout metrics
│   ├── input-protocol.json       # Decoupled signals, commands, 3 modes, guardrails & BLE contract
│   ├── interaction-spec.json     # L1-L4 hierarchy, layouts & reliability invariants
│   ├── vocabulary-schema.json    # JSON Schema for extensible L1-L4 hierarchies
│   ├── vocabulary.json           # 8 L1 categories, 21 L2 subcategories, 70 L3 phrases, L4 stub
│   └── profiles.json             # User profiles (Binary Auto-Scan, Two-Command, Directional Sim)
├── scripts/
│   └── sync-firmware-data.mjs    # Compiles shared/*.json -> firmware/cores3/include/shared_aac_data.h
├── web/                          # React 19 + TypeScript + Vite companion & CoreS3 simulator
│   ├── src/engine/               # Decoupled inputFilter, L1-L4 aacEngine, llmAdapter stub, obfAdapter
│   ├── src/illustrations/        # Minimalist 24x24 black-line SVG illustrations
│   └── tests/                    # Vitest interaction, reliability, OBF & cross-platform parity tests
└── firmware/
    └── cores3/                   # Native PlatformIO + Arduino + M5Unified/M5GFX + NimBLE firmware
        └── test/                 # Portable C++17 cross-platform interaction & reliability tests
```

### Synchronization Rule
Whenever any file under `shared/*.json` is edited:
1. Run `npm run sync:firmware` to regenerate `firmware/cores3/include/shared_aac_data.h`.
2. Do **not** hand-edit `shared_aac_data.h`; CI (`firmware-ci.yml`) enforces zero drift via `git diff --exit-code`.

---

## 3. Decoupled Input Architecture (`v0.2.0`)

Muscle signals and navigation commands are strictly decoupled via per-profile bindings:
- **Signals**:
  - Validated / Legacy BLE-capable: `REST` (`0`), `OPEN` (`1`), `CLENCH` (`2`, backward-compatible alias `CLOSE`), `SWITCH` (`3`).
  - Experimental Simulated-Only: `LEFT` (`4`), `RIGHT` (`5`). **`LEFT` and `RIGHT` are experimental wrist-deviation research inputs, NOT validated surface-EMG classifications.** They are implemented as simulated inputs only and are blocked if received from `EMG_BLE` (`EXPERIMENTAL_BLE_BLOCKED`).
- **Navigation Commands**: `IDLE`, `SELECT`, `NEXT`, `PREVIOUS`.
- **Three Configurable Modes**:
  1. `BINARY_SCAN`: `CLENCH → SELECT`, `REST → IDLE` with timed auto-scanning (`scanIntervalMs`).
  2. `TWO_COMMAND`: `CLENCH → SELECT`, `OPEN → NEXT`, `REST → IDLE` (bindings configurable).
  3. `DIRECTIONAL`: `CLENCH → SELECT`, `LEFT → PREVIOUS`, `RIGHT → NEXT`, `REST → IDLE` (simulated wrist-deviation).

---

## 4. Hierarchical Conversation Architecture (`L1 → L2 → L3 → L4`)

- **L1 (`L1_CATEGORIES`)**: 8 general adult categories (*Quick Talk*, *Health & Body*, *Daily Needs*, *Position & Room*, *Therapy & Rehab*, *Family & Social*, *Mood & Wellbeing*, *My World*) + *Favourites*.
- **L2 (`L2_SUBCATEGORIES`)**: Variable-count specific task subcategories within each L1 domain.
- **L3 (`L3_EXPRESSIONS`)**: Simple adult expressions with contextual follow-ups and user personalisation.
- **L4 (`L4_EXTENDED`)**: Optional extended expression interface backed by `LlmExpansionAdapter` (`OfflineStubLlmAdapter` in `v0.2.0` — strictly reserved interface with offline templates only; no live API calls).
- **Persistent Navigation**: *Quick Talk*, *Back*, *Undo*, *Repair*, and *Home* remain reachable across all input modes via the persistent bottom utility dock.

---

## 5. Reliability Invariants (`v0.2.0`)

1. **Missing-Confidence Rejection**: Any non-touch packet lacking an explicit finite `[0.0 .. 1.0]` confidence score (including BLE CSV/JSON frames omitting confidence) is rejected with `MISSING_CONFIDENCE`.
2. **Safe Reconnect Re-Arming**: On disconnect/reconnect, stale sequence numbers are cleared and `armedByRest` is set to `!requireRestBetweenActions`, requiring a clean `REST` baseline before accepting active contractions.
3. **Silent Undo**: `UNDO` removes the most recent utterance and cancels active speech synthesis without incrementing `speechEventSeq` or re-speaking previous history entries.
4. **Research Mode Confirmation Lock**: Communication Mode is separated from the Engineering Signal Bench. Whenever the Engineering Signal Bench (Research Mode) is active, explicit phrase confirmation is strictly enforced and cannot be bypassed by profile flags or background card taps while `pendingConfirm` is open.

---

## 6. Visual & Embedded Constraints
- **Three Native `320×240` Layouts**: Focus-Centred `CAROUSEL` (Prev / Hero / Next), `SINGLE_FOCUS`, and paged `GRID_2X2`, implemented identically on Web and CoreS3 `M5GFX`.
- **Honest Connection Badges**: Clearly distinguish `SIM` (`Simulated Input — No BLE Hardware`) from `BLE` (paired hardware link) and `PAUSED` (disconnected).
- **Memory Bounds**: Keep L1–L3 tables in Flash (`static const`), avoid dynamic heap allocation in `MtAacStateMachine`, and enforce `MAX_TARGETS = 24` capacity bounds.

## RMMS collaboration
Read [.handoff/OPERATIONS.md](.handoff/OPERATIONS.md) and [.handoff/task.json](.handoff/task.json) at session start. Preserve the limits above. Update the task and evidence log in each authorised work PR. The historical roadmap is background only.
