# MuscleTalk-AAC `v0.2.0` (`feature/v0.2-interaction-architecture`)

An embedded-first, surface-EMG and adaptive-switch Augmentative and Alternative Communication (AAC) research prototype for adults with post-stroke aphasia and motor impairments.

> **Branch note**: `v0.2.0` is developed on `feature/v0.2-interaction-architecture`. The `v0.1.0` baseline remains preserved on `main` (tag `v0.1.0`).

---

## Highlights in `v0.2.0`

1. **Decoupled Three-Mode Input Architecture**:
   - **Binary Mode (`BINARY_SCAN`)**: `CLENCH → SELECT`, `REST → IDLE` with timed automatic scanning (`800–3500 ms`).
   - **Two-Command Mode (`TWO_COMMAND`)**: Self-paced `SELECT / NEXT / REST` with customisable gesture-to-command bindings.
   - **Directional Mode (`DIRECTIONAL` — Simulated)**: `CLENCH → SELECT`, `LEFT → PREVIOUS`, `RIGHT → NEXT`, `REST → IDLE`. *(Note: `LEFT` and `RIGHT` represent experimental wrist-deviation inputs implemented as simulated inputs only, not validated EMG classifications.)*
   - **Backward-Compatible BLE Contract**: Preserves `v0.1.0` GATT UUIDs (`4d540001-8a42-4e7b-9c10-aac000100001`) and `CLOSE`/`OPEN`/`SWITCH` aliases while requiring explicit `[0..1]` confidence scores.

2. **Four-Level Adult Conversation Hierarchy (`L1 → L2 → L3 → L4`)**:
   - **L1**: 8 adult general categories (*Quick Talk*, *Health & Body*, *Daily Needs*, *Position & Room*, *Therapy & Rehab*, *Family & Social*, *Mood & Wellbeing*, *My World*) + *Favourites*.
   - **L2**: 21 specific subcategories with variable item counts.
   - **L3**: 70 concise adult expressions with contextual follow-ups and personalised phrase creation.
   - **L4**: Optional extended expression view backed by the reserved `LlmExpansionAdapter` offline stub (no runtime LLM or paid APIs).
   - **Persistent Controls**: *Quick Talk*, *Back*, *Undo*, *Repair*, and *Home* remain reachable across all modes.

3. **Three `320×240` CoreS3 Layouts & Separated Workbench**:
   - **Focus-Centred Carousel** (`‹ Prev · Focus · Next ›`), **Single-Focus**, and paginated **2×2 Grid** rendered on both Web and native M5Stack CoreS3 `M5GFX`.
   - Clean separation between **Communication Mode** and the **Engineering Signal Bench**, with explicit **Simulated Input** connection labelling.

4. **Reliability Hardening**:
   - Rejects missing/NaN confidence packets (`MISSING_CONFIDENCE`), enforces `REST` baseline re-arming upon reconnect, silences speech synthesis on `Undo`, and prevents confirmation bypass in Research/Engineering mode.

---

## Quick Start

```bash
npm install
npm test          # Runs Vitest interaction, reliability, OBF & cross-platform parity suites
npm run build     # Syncs shared/*.json -> firmware header and builds web/dist
npm run preview   # Serves production preview at http://127.0.0.1:4173/
```

### Native CoreS3 Firmware Build (No Flashing Required)
```bash
npm run sync:firmware
pio run -d firmware/cores3 -e m5stack-cores3
```

See [AGENTS.md](./AGENTS.md) for architectural invariants and [CHANGELOG.md](./CHANGELOG.md) for detailed `v0.2.0` changes.
