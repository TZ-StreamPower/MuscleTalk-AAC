# AGENTS.md — MuscleTalk-AAC Architecture & Design Constraints

This document records the authoritative architecture, clinical UX rules, and technical boundaries of **MuscleTalk-AAC** (baseline `v0.1.0`) for all human and AI contributors in future iterations.

---

## 1. Mission & Clinical Target
- **Target users**: Adults with post-stroke aphasia and upper-limb motor impairments (hemiparesis, spasticity, fatigue).
- **Embedded-first principle**: Primary communication must work deterministically offline on an **M5Stack CoreS3 (ESP32-S3, 320×240 IPS)** without cloud connectivity, runtime LLMs, paid APIs, or a backend server.
- **Dignified adult language**: Vocabulary, contextual follow-ups, and conversation repair phrases must remain respectful, concise, and adult-oriented. Never introduce juvenile phrasing or cluttered clip-art.

---

## 2. Repository Architecture & Single Source of Truth

```text
MuscleTalk-AAC/
├── shared/                     # Canonical JSON specifications (single source of truth)
│   ├── design-tokens.json      # Warm editorial palette & 320x240 layout metrics
│   ├── input-protocol.json     # EMG/Switch mapping, guardrails & BLE GATT UUIDs
│   ├── interaction-spec.json   # Deterministic state machine & overlay rules
│   ├── scenarios.json          # 5 adult scenarios (Quick Talk, Daily Life, Healthcare, Social Life, My World)
│   ├── vocabulary.json         # Adult phrases, contextual follow-ups & conversation repair items
│   └── profiles.json           # User profiles (Forearm EMG, Single-Switch Auto-Scan, Fluent Direct)
├── scripts/
│   └── sync-firmware-data.mjs  # Compiles shared/*.json -> firmware/cores3/include/shared_aac_data.h
├── web/                        # React 19 + TypeScript + Vite companion & CoreS3 320x240 simulator
│   ├── src/engine/             # Pure deterministic reducer, safety input filter, OBF (.obf) adapter
│   ├── src/illustrations/      # Minimalist 24x24 black-line SVG illustrations
│   └── tests/                  # Vitest suite verifying interaction & import/export invariants
└── firmware/
    └── cores3/                 # Native PlatformIO + Arduino + M5Unified/M5GFX + NimBLE firmware
```

### Synchronization Rule
Whenever any file under `shared/*.json` is edited:
1. Run `npm run sync:firmware` to regenerate `firmware/cores3/include/shared_aac_data.h`.
2. Do **not** hand-edit `shared_aac_data.h`; CI (`firmware-ci.yml`) enforces zero drift via `git diff --exit-code`.

---

## 3. Deterministic Interaction & Safety Guardrails

1. **Consistent Gesture Mapping**:
   - `OPEN` → `NEXT` (advances focus ring deterministically across visible cards and bottom utility dock).
   - `CLOSE` → `SELECT` (activates focused card/button).
   - `REST` → `IDLE` (re-arms contraction state without moving focus).
   - **Alternative Single-Switch Scanning**: Auto-advances focus every `scanIntervalMs`; single switch or `CLOSE` triggers `SELECT`.
   - **No modal cognitive inversions**: Inside `CONFIRM_SPEAK`, `OPEN` still steps focus (`Speak Now` ↔ `Cancel`) and `CLOSE` selects the focused button.

2. **Input Safety Arbiter (`inputFilter.ts` / `input_arbiter.cpp`)**:
   - Reject packets when link is disconnected (`PAUSED_DISCONNECTED`).
   - Reject duplicate packet sequence IDs (`DUPLICATE_SEQ`).
   - Reject uncertain EMG classifications below `profile.minConfidence` (`LOW_CONFIDENCE`).
   - Reject sustained holds when `requireRestBetweenActions` is enabled (`NEEDS_REST_REARM`).
   - Reject premature bounces within `profile.refractoryMs` (`REFRACTORY_WINDOW`).

3. **Disconnection Handling**:
   - When an active BLE EMG transmitter disconnects or misses its `3000 ms` heartbeat window, immediately enter `PAUSED_DISCONNECTED`, stop auto-scan timers, and preserve the exact `focusIndex` so the user does not lose their place.

4. **Non-Invasive Secondary ESP32 BLE Contract**:
   - **Never modify or couple to external EMG ADC/DSP acquisition code.**
   - `ble_input_adapter` subscribes as a BLE GATT client to Service `4d540001-8a42-4e7b-9c10-aac000100001` and Gesture Notify Characteristic `4d540002-8a42-4e7b-9c10-aac000100001`.
   - Accepts ASCII CSV (`"SEQ,GESTURE,CONFIDENCE\n"`), compact JSON (`{"seq":1,"g":"OPEN","c":0.88}`), or 4-byte binary frames (`[seq_lo, seq_hi, gesture_u8, conf_pct_u8]`).

---

## 4. Visual Language & Embedded Constraints

- **Palette**: Warm white (`#FAF9F5`), neutral warm cards (`#F3F1EA`), elevated white (`#FFFFFF`), muted blue (`#4A6B82`), terracotta (`#C96442` — reserved for high-visibility 3 px focus borders and primary actions), sage (`#5B7B65`), and stone (`#78736A`).
- **Illustrations**: Original black-line vector icons (`LineIcon.tsx` on Web; `M5GFX` vector primitives in `main.cpp` on CoreS3). Do not bundle heavy PNG/JPEG sprite sheets into flash.
- **Motion**: Restrained transitions (`≤160 ms`) only; no decorative animations or flashing elements.
- **CoreS3 Screen Budget**: Strictly `320×240 px` (`24 px` header + `30 px` utterance strip + `150 px` large card grid + `36 px` persistent dock). Keep card labels `≤18` characters for rapid glance legibility.
- **Audio Architecture**: Browser uses Web Speech API + subtle Web Audio earcons; CoreS3 uses `MtOfflineAudio` playing `16 kHz` mono PCM WAV clips from `/aac/audio/<id>.wav` (SD/LittleFS) buffered in PSRAM, with immediate `M5.Speaker` tone earcon fallback.

---

## 5. Standards & Dependency Discipline
- Maintain compatibility with **Open Board Format (`open-board-0.1`, `.obf`)** alongside native MuscleTalk JSON bundles, referencing **AsTeRICS Grid** pragmatic repair workflows and **Cboard** core-fringe organisation.
- Keep dependencies minimal: React + Vite + Vitest on Web; `M5Unified`, `M5GFX`, and `NimBLE-Arduino` on CoreS3. Do not add state management libraries, UI component bloat, cloud SDKs, or runtime AI services unless explicitly approved.
