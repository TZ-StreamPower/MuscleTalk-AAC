# MuscleTalk-AAC `v0.1.0`

An embedded-first, surface-EMG and single-switch Augmentative and Alternative Communication (AAC) research prototype for adults with post-stroke aphasia and motor impairments.

Built around **M5Stack CoreS3 (ESP32-S3, 320×240)** with a zero-backend **React + TypeScript + Vite** companion dashboard and pixel-accurate CoreS3 simulator.

---

## Key Capabilities (`v0.1.0`)

- **Five Adult Communication Scenarios + Favourites**: *Quick Talk*, *Daily Life*, *Healthcare*, *Social Life*, and *My World*, with 30 dignified adult core phrases, 90 contextual conversation follow-ups, and 4 dedicated aphasia conversation repair utterances.
- **Deterministic EMG & Single-Switch Interaction**:
  - **Forearm EMG Mode**: `OPEN → NEXT`, `CLOSE → SELECT`, `REST → IDLE`.
  - **Single-Switch Auto-Scan Mode**: Configurable scan speed (`800–3500 ms`) with visual scan bar and single-action selection.
  - **Safety Guardrails**: Rejects uncertain contractions (`confidence < threshold`), duplicate sequence IDs, un-rearmed sustained contractions, and spastic double-bounces within `refractoryMs`; automatically pauses scanning on BLE disconnection without losing cursor focus.
  - **Conversation Control**: Explicit phrase confirmation modal, `Back`, `Undo`, and one-tap/scan `Repair`.
- **Standards-Aligned Customisation**: Edit phrases, toggle favourites, tune user profiles, and import/export both full **MuscleTalk JSON** bundles and **Open Board Format (`.obf`, v0.1)** boards compatible with Cboard and AsTeRICS Grid.
- **Dual Speech & Audio Architecture**:
  - **Web Companion**: Browser Web Speech API (`speechSynthesis`) with adjustable rate/voice + subtle Web Audio earcons.
  - **CoreS3 Native Firmware**: PSRAM-buffered `16 kHz` mono WAV offline clip playback (`/aac/audio/<id>.wav` via microSD or LittleFS) with zero-latency `M5.Speaker` tone earcon fallback.

---

## Repository Layout

| Path | Purpose |
| :--- | :--- |
| `shared/` | Shared JSON vocabulary, scenarios, profiles, warm design tokens, interaction spec & BLE protocol |
| `scripts/sync-firmware-data.mjs` | Generates `firmware/cores3/include/shared_aac_data.h` from `shared/*.json` |
| `web/` | React + TypeScript + Vite companion app, 320×240 CoreS3 simulator, and Vitest test suite |
| `firmware/cores3/` | Native PlatformIO + Arduino + `M5Unified`/`M5GFX` + `NimBLE-Arduino` CoreS3 firmware |
| `.github/workflows/` | GitHub Pages deployment (`pages.yml`) and Firmware + Web CI (`firmware-ci.yml`) |
| `AGENTS.md` | Architectural & clinical design constraints for future iterations |

---

## Quick Start

### 1. Web Companion & CoreS3 Simulator
```bash
npm install
npm test          # Runs deterministic interaction, input filter & OBF tests
npm run dev       # Starts Vite dev server at http://localhost:5173
npm run build     # Syncs shared JSON -> firmware header and builds web/dist
npm run preview   # Serves production preview at http://localhost:4173
```

Keyboard shortcuts inside the simulator:
- `N` or `→`: Simulated `OPEN` (`NEXT`)
- `S` or `Enter`: Simulated `CLOSE` (`SELECT`)
- `Space`: `REST` (`IDLE` re-arm)

### 2. Native M5Stack CoreS3 Firmware (PlatformIO)
```bash
npm run sync:firmware
cd firmware/cores3
pio run -e m5stack-cores3                 # Compile ESP32-S3 firmware
pio run -e m5stack-cores3 -t upload       # Flash connected M5Stack CoreS3
pio device monitor -b 115200              # Test via USB-CDC: OPEN, CLOSE, REST, PROFILE
```

On-device CoreS3 controls (in addition to BLE EMG input):
- **Capacitive screen**: Tap any scenario/phrase card, confirmation choice, or bottom dock button.
- **Touch Bezel `BtnA` / `BtnB` / `BtnC`**: `BtnA` = `NEXT`, `BtnB` = `SELECT`, `BtnC` tap = `Repair`, `BtnC` hold (`700 ms`) = cycle user profile (`EMG Standard` / `Single-Switch Scan` / `Fluent Direct`).

---

## Secondary ESP32 BLE EMG Transmitter Contract

`firmware/cores3/include/ble_input_adapter.h` subscribes non-invasively as a BLE Central without requiring changes to any existing EMG ADC/filtering code. Any secondary ESP32 peripheral advertising Service UUID `4d540001-8a42-4e7b-9c10-aac000100001` (or device prefix `MuscleTalk-EMG`) can notify Characteristic `4d540002-8a42-4e7b-9c10-aac000100001` using any of three lightweight formats:

1. **ASCII CSV**: `"104,OPEN,0.88\n"` (`SEQ,GESTURE,CONFIDENCE`)
2. **Compact JSON**: `{"seq":104,"g":"OPEN","c":0.88}`
3. **4-Byte Binary**: `[seq_lo, seq_hi, gesture_code (0=REST,1=OPEN,2=CLOSE,3=SWITCH), confidence_pct (0..100)]`

---

## Hardware Verification & Known `v0.1.0` Limitations

- **Compiled, Not Bench-Flashed in Automated Environment**: Both the web bundle and the ESP32-S3 `m5stack-cores3` firmware binary compile cleanly, and deterministic logic is verified via automated tests, but physical bench testing on an actual M5Stack CoreS3 display/touchscreen/AW88298 speaker and live two-board BLE RF link with forearm electrodes remains required during human hardware review.
- **Offline Voice Pack Provisioning**: Native firmware includes `M5.Speaker` tone earcons out of the box and supports `/aac/audio/<phrase_id>.wav` playback from microSD/LittleFS, but pre-recorded `.wav` voice assets are not bundled in Git to keep the repository lightweight.
- **Runtime Sync**: Custom vocabulary edited in the web companion exports cleanly to `.json` / `.obf` (and syncs to firmware at compile time via `npm run sync:firmware`); live BLE push of custom vocabulary from browser to CoreS3 NVS/LittleFS is deferred to `v0.2.0`.
