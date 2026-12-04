#include <M5Unified.h>
#include "shared_aac_data.h"
#include "aac_state_machine.h"
#include "input_arbiter.h"
#include "ble_input_adapter.h"
#include "offline_audio.h"

namespace {
M5Canvas g_canvas(&M5.Display);
MtAacStateMachine g_aac;
MtInputArbiter g_arbiter;
MtBleInputAdapter g_ble;
MtOfflineAudio g_audio;

struct TouchRect {
  int16_t x;
  int16_t y;
  int16_t w;
  int16_t h;
  uint8_t targetIdx;
};

TouchRect g_touchRects[MtAacStateMachine::MAX_TARGETS];
size_t g_touchRectCount = 0;

uint32_t g_lastAutoScanTickMs = 0;
bool g_lastBleActive = false;
char g_serialLine[96];
size_t g_serialLen = 0;

uint32_t accentColor(MtAccent acc) {
  switch (acc) {
    case ACCENT_TERRACOTTA:
      return COL_TERRACOTTA;
    case ACCENT_MUTED_BLUE:
      return COL_MUTED_BLUE;
    case ACCENT_SAGE:
      return COL_SAGE;
    case ACCENT_STONE:
    default:
      return COL_STONE;
  }
}

// Lightweight vector black-line illustrations adapted for CoreS3 M5GFX
void drawVectorIcon(M5Canvas& cv, int cx, int cy, MtIconId icon, uint32_t col) {
  switch (icon) {
    case ICON_SPEECH:
      cv.drawRoundRect(cx - 8, cy - 7, 16, 11, 3, col);
      cv.drawLine(cx - 4, cy + 4, cx - 7, cy + 8, col);
      cv.drawLine(cx - 4, cy - 2, cx + 4, cy - 2, col);
      break;
    case ICON_CUP:
      cv.drawRoundRect(cx - 7, cy - 4, 11, 11, 3, col);
      cv.drawArc(cx + 4, cy + 1, 3, 2, 270, 90, col);
      cv.drawLine(cx - 4, cy - 8, cx - 4, cy - 6, col);
      cv.drawLine(cx, cy - 8, cx, cy - 6, col);
      break;
    case ICON_MEDICAL:
      cv.drawRoundRect(cx - 8, cy - 7, 16, 14, 3, col);
      cv.drawLine(cx, cy - 4, cx, cy + 4, col);
      cv.drawLine(cx - 4, cy, cx + 4, cy, col);
      break;
    case ICON_WAVE:
    case ICON_HAND:
      cv.drawRoundRect(cx - 6, cy - 3, 12, 10, 4, col);
      cv.drawLine(cx - 4, cy - 8, cx - 4, cy - 2, col);
      cv.drawLine(cx - 1, cy - 9, cx - 1, cy - 2, col);
      cv.drawLine(cx + 2, cy - 8, cx + 2, cy - 2, col);
      break;
    case ICON_COMPASS:
      cv.drawCircle(cx, cy, 7, col);
      cv.drawTriangle(cx - 2, cy - 2, cx + 4, cy - 4, cx + 2, cy + 2, col);
      break;
    case ICON_CLOCK:
      cv.drawCircle(cx, cy, 7, col);
      cv.drawLine(cx, cy - 4, cx, cy, col);
      cv.drawLine(cx, cy, cx + 4, cy + 2, col);
      break;
    case ICON_UNDO:
      cv.drawLine(cx - 6, cy, cx + 5, cy, col);
      cv.drawLine(cx - 6, cy, cx - 2, cy - 4, col);
      cv.drawLine(cx - 6, cy, cx - 2, cy + 4, col);
      break;
    case ICON_QUESTION:
      cv.drawCircle(cx, cy, 7, col);
      cv.drawArc(cx, cy - 2, 3, 2, 180, 45, col);
      cv.fillCircle(cx, cy + 4, 1, col);
      break;
    case ICON_CHECK:
      cv.drawCircle(cx, cy, 7, col);
      cv.drawLine(cx - 4, cy, cx - 1, cy + 3, col);
      cv.drawLine(cx - 1, cy + 3, cx + 4, cy - 3, col);
      break;
    case ICON_STOP:
      cv.drawRoundRect(cx - 7, cy - 7, 14, 14, 3, col);
      cv.drawLine(cx - 4, cy, cx + 4, cy, col);
      break;
    case ICON_HEART:
      cv.drawCircle(cx - 3, cy - 2, 4, col);
      cv.drawCircle(cx + 3, cy - 2, 4, col);
      cv.drawLine(cx - 7, cy, cx, cy + 7, col);
      cv.drawLine(cx + 7, cy, cx, cy + 7, col);
      break;
    case ICON_SENSOR:
      cv.drawLine(cx - 8, cy, cx - 4, cy, col);
      cv.drawLine(cx - 4, cy, cx - 1, cy - 6, col);
      cv.drawLine(cx - 1, cy - 6, cx + 2, cy + 6, col);
      cv.drawLine(cx + 2, cy + 6, cx + 5, cy, col);
      cv.drawLine(cx + 5, cy, cx + 8, cy, col);
      break;
    default:
      cv.drawRoundRect(cx - 6, cy - 6, 12, 12, 3, col);
      cv.fillCircle(cx, cy, 2, col);
      break;
  }
}

void drawThickFocusRect(M5Canvas& cv, int x, int y, int w, int h, int r, uint32_t col) {
  for (int i = 0; i < 3; ++i) {
    cv.drawRoundRect(x + i, y + i, w - 2 * i, h - 2 * i, r, col);
  }
}

void renderScreen(uint32_t nowMs) {
  g_canvas.fillSprite(COL_CANVAS);
  g_touchRectCount = 0;

  const MtProfilePreset& prof = g_aac.activeProfile();

  // 1. Top Header Bar (0..24)
  g_canvas.fillRect(0, 0, 320, 24, COL_CARD);
  g_canvas.drawFastHLine(0, 23, 320, COL_BORDER);
  g_canvas.setTextColor(COL_INK, COL_CARD);
  g_canvas.setFont(&fonts::Font2);
  g_canvas.setTextDatum(middle_left);
  g_canvas.drawString(g_aac.screenTitle(), 7, 12);

  // Mode & BLE Link Badges
  const char* modeTxt = prof.singleSwitchScan ? "SCAN" : "EMG";
  g_canvas.fillRoundRect(218, 4, 42, 16, 3, COL_MUTED_BLUE_BG);
  g_canvas.setTextColor(COL_MUTED_BLUE, COL_MUTED_BLUE_BG);
  g_canvas.setTextDatum(middle_center);
  g_canvas.drawString(modeTxt, 239, 12);

  const uint32_t linkBg = g_aac.isPausedDisconnected()
                              ? COL_WARNING_BG
                              : (g_ble.isLinkActive() ? COL_SAGE_BG : COL_STONE_BG);
  const uint32_t linkFg = g_aac.isPausedDisconnected()
                              ? COL_DANGER
                              : (g_ble.isLinkActive() ? COL_SAGE : COL_STONE);
  const char* linkTxt = g_aac.isPausedDisconnected()
                            ? "PAUSED"
                            : (g_ble.isLinkActive() ? "BLE" : "SIM");
  g_canvas.fillRoundRect(264, 4, 50, 16, 3, linkBg);
  g_canvas.setTextColor(linkFg, linkBg);
  g_canvas.drawString(linkTxt, 289, 12);

  // 2. Utterance / Guidance Strip (24..54)
  g_canvas.fillRect(0, 24, 320, 30, COL_SURFACE);
  g_canvas.drawFastHLine(0, 53, 320, COL_BORDER);
  g_canvas.setTextColor(COL_INK, COL_SURFACE);
  g_canvas.setTextDatum(middle_left);
  g_canvas.drawString(g_aac.statusLine(), 8, 39);

  // Single-switch auto-scan progress bar
  if (prof.singleSwitchScan && !g_aac.isPausedDisconnected()) {
    const uint32_t elapsed = nowMs - g_lastAutoScanTickMs;
    const int barW = static_cast<int>(
        (elapsed * 320UL) / (prof.scanIntervalMs > 0 ? prof.scanIntervalMs : 1800));
    g_canvas.fillRect(0, 52, (barW > 320 ? 320 : barW), 2, COL_TERRACOTTA);
  }

  // 3. Main Choice Grid (54..204) & Bottom Utility Dock (204..240)
  MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
  const size_t totalTargets = g_aac.buildTargets(targets);
  const uint8_t safeFocus =
      (totalTargets > 0) ? static_cast<uint8_t>(g_aac.focusIndex() % totalTargets) : 0;

  size_t cardIndices[6];
  size_t cardCount = 0;
  size_t dockIndices[4];
  size_t dockCount = 0;

  for (size_t i = 0; i < totalTargets; ++i) {
    if (targets[i].isDock) {
      if (dockCount < 4) dockIndices[dockCount++] = i;
    } else {
      if (cardCount < 6) cardIndices[cardCount++] = i;
    }
  }

  const bool isHome = (g_aac.screen() == SCR_HOME_HUB);
  const int cols = isHome ? 3 : 2;
  const int pad = 6;
  const int gap = 6;
  const int cardW = (320 - pad * 2 - gap * (cols - 1)) / cols;
  const int cardH = (150 - pad * 2 - gap) / 2;

  for (size_t c = 0; c < cardCount; ++c) {
    const size_t tIdx = cardIndices[c];
    const MtScanTarget& tgt = targets[tIdx];
    const int row = static_cast<int>(c) / cols;
    const int col = static_cast<int>(c) % cols;
    const int x = pad + col * (cardW + gap);
    const int y = 54 + pad + row * (cardH + gap);
    const bool focused = (!g_aac.hasPendingConfirm() && safeFocus == tIdx);

    g_canvas.fillRoundRect(x, y, cardW, cardH, 7, focused ? COL_SURFACE : COL_CARD);
    if (focused) {
      drawThickFocusRect(g_canvas, x, y, cardW, cardH, 7, COL_TERRACOTTA);
    } else {
      g_canvas.drawRoundRect(x, y, cardW, cardH, 7, COL_BORDER);
    }

    drawVectorIcon(g_canvas, x + 16, y + 18, tgt.icon,
                   focused ? COL_TERRACOTTA : COL_INK);
    g_canvas.fillCircle(x + cardW - 10, y + 12, 3, accentColor(tgt.accent));

    g_canvas.setTextColor(COL_INK, focused ? COL_SURFACE : COL_CARD);
    g_canvas.setTextDatum(bottom_left);
    g_canvas.drawString(tgt.label, x + 8, y + cardH - 7);

    g_touchRects[g_touchRectCount++] = {
        static_cast<int16_t>(x), static_cast<int16_t>(y),
        static_cast<int16_t>(cardW), static_cast<int16_t>(cardH),
        static_cast<uint8_t>(tIdx)};
  }

  // Bottom Dock (204..240)
  g_canvas.fillRect(0, 204, 320, 36, COL_STONE_BG);
  g_canvas.drawFastHLine(0, 204, 320, COL_BORDER);
  if (dockCount > 0) {
    const int dockW = (320 - 12 - static_cast<int>(dockCount - 1) * 5) /
                      static_cast<int>(dockCount);
    for (size_t d = 0; d < dockCount; ++d) {
      const size_t tIdx = dockIndices[d];
      const MtScanTarget& dt = targets[tIdx];
      const int dx = 6 + static_cast<int>(d) * (dockW + 5);
      const int dy = 208;
      const int dh = 28;
      const bool focused = (!g_aac.hasPendingConfirm() && safeFocus == tIdx);

      const uint32_t bg = focused ? COL_TERRACOTTA_BG : COL_SURFACE;
      g_canvas.fillRoundRect(dx, dy, dockW, dh, 5, bg);
      if (focused) {
        drawThickFocusRect(g_canvas, dx, dy, dockW, dh, 5, COL_TERRACOTTA);
      } else {
        g_canvas.drawRoundRect(dx, dy, dockW, dh, 5, COL_BORDER);
      }

      g_canvas.setTextColor(COL_INK, bg);
      g_canvas.setTextDatum(middle_center);
      g_canvas.drawString(dt.label, dx + dockW / 2, dy + dh / 2);

      g_touchRects[g_touchRectCount++] = {
          static_cast<int16_t>(dx), static_cast<int16_t>(dy),
          static_cast<int16_t>(dockW), static_cast<int16_t>(dh),
          static_cast<uint8_t>(tIdx)};
    }
  }

  // 4. Explicit Confirmation Modal Overlay
  if (g_aac.hasPendingConfirm()) {
    g_canvas.fillRect(0, 24, 320, 216, COL_CANVAS);
    g_canvas.fillRoundRect(12, 34, 296, 110, 8, COL_SURFACE);
    g_canvas.drawRoundRect(12, 34, 296, 110, 8, COL_BORDER_STRONG);

    g_canvas.setTextColor(COL_TERRACOTTA, COL_SURFACE);
    g_canvas.setTextDatum(top_left);
    g_canvas.drawString("CONFIRM PHRASE OUTPUT:", 22, 44);

    g_canvas.setTextColor(COL_INK, COL_SURFACE);
    g_canvas.drawString(g_aac.pendingConfirmSpeech(), 22, 72);

    const bool focSpeak = (g_aac.confirmFocusIndex() == 0);
    g_canvas.fillRoundRect(12, 158, 144, 62, 7, focSpeak ? COL_SAGE_BG : COL_CARD);
    if (focSpeak) {
      drawThickFocusRect(g_canvas, 12, 158, 144, 62, 7, COL_TERRACOTTA);
    } else {
      g_canvas.drawRoundRect(12, 158, 144, 62, 7, COL_BORDER);
    }
    g_canvas.setTextColor(COL_INK, focSpeak ? COL_SAGE_BG : COL_CARD);
    g_canvas.setTextDatum(middle_center);
    g_canvas.drawString("Speak Now", 84, 189);

    const bool focCancel = (g_aac.confirmFocusIndex() == 1);
    g_canvas.fillRoundRect(164, 158, 144, 62, 7,
                           focCancel ? COL_TERRACOTTA_BG : COL_CARD);
    if (focCancel) {
      drawThickFocusRect(g_canvas, 164, 158, 144, 62, 7, COL_TERRACOTTA);
    } else {
      g_canvas.drawRoundRect(164, 158, 144, 62, 7, COL_BORDER);
    }
    g_canvas.setTextColor(COL_INK, focCancel ? COL_TERRACOTTA_BG : COL_CARD);
    g_canvas.drawString("Cancel", 236, 189);
  }

  // 5. Disconnection Safety Banner
  if (g_aac.isPausedDisconnected()) {
    g_canvas.fillRoundRect(14, 70, 292, 68, 8, COL_WARNING_BG);
    drawThickFocusRect(g_canvas, 14, 70, 292, 68, 8, COL_WARNING);
    g_canvas.setTextColor(COL_INK, COL_WARNING_BG);
    g_canvas.setTextDatum(middle_center);
    g_canvas.drawString("EMG Sensor Disconnected - Paused", 160, 94);
    g_canvas.setTextColor(COL_INK_SECONDARY, COL_WARNING_BG);
    g_canvas.drawString("Focus preserved. Waiting for BLE...", 160, 118);
  }

  g_canvas.pushSprite(0, 0);
}

void dispatchPacket(const MtInputPacket& pkt, uint32_t nowMs) {
  const MtProfilePreset& prof = g_aac.activeProfile();
  const MtArbiterResult res = g_arbiter.evaluate(pkt, prof);

  if (!res.accepted) {
    g_audio.playEarcon(EARCON_REJECT);
    Serial.printf("[ARBITER] REJECTED reason=%u\n", res.rejectReason);
    return;
  }

  if (res.intent == INTENT_NEXT) {
    g_aac.stepNext();
    g_lastAutoScanTickMs = nowMs;
    g_audio.playEarcon(EARCON_NEXT);
  } else if (res.intent == INTENT_SELECT) {
    const char* spokenId = g_aac.selectFocused();
    g_lastAutoScanTickMs = nowMs;
    if (spokenId != nullptr) {
      g_audio.speakPhraseClip(spokenId);
      Serial.printf("[SPEAK] id=%s text=\"%s\"\n", spokenId, g_aac.statusLine());
    } else {
      g_audio.playEarcon(EARCON_SELECT);
    }
  }
}

void pollSerialSim(uint32_t nowMs) {
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\n' || c == '\r') {
      if (g_serialLen > 0) {
        g_serialLine[g_serialLen] = '\0';
        if (strcasecmp(g_serialLine, "PROFILE") == 0) {
          g_aac.setProfileIndex(g_aac.profileIndex() + 1);
          g_audio.playEarcon(EARCON_SELECT);
        } else {
          MtInputPacket pkt{};
          if (MtBleInputAdapter::parsePayload(
                  reinterpret_cast<const uint8_t*>(g_serialLine),
                  g_serialLen,
                  nowMs,
                  SRC_SERIAL_SIM,
                  pkt)) {
            dispatchPacket(pkt, nowMs);
          }
        }
        g_serialLen = 0;
      }
    } else if (g_serialLen < sizeof(g_serialLine) - 1) {
      g_serialLine[g_serialLen++] = c;
    }
  }
}
}  // namespace

void setup() {
  auto cfg = M5.config();
  cfg.serial_baudrate = 115200;
  M5.begin(cfg);

  M5.Display.setRotation(1);
  g_canvas.setPsram(true);
  g_canvas.createSprite(320, 240);

  g_audio.begin();
  g_ble.begin();
  g_lastAutoScanTickMs = millis();

  Serial.println("MuscleTalk-AAC v0.1.0 CoreS3 Native Firmware Ready.");
  Serial.println("Serial test commands: OPEN | CLOSE | REST | PROFILE | 10,OPEN,0.88");
  renderScreen(millis());
}

void loop() {
  M5.update();
  const uint32_t nowMs = millis();

  // 1. Poll non-invasive BLE EMG adapter & track link disconnection safety
  g_ble.poll(nowMs);
  if (g_ble.isRemotePaired()) {
    const bool active = g_ble.isLinkActive();
    if (active != g_lastBleActive) {
      g_lastBleActive = active;
      g_arbiter.setConnected(active);
      g_aac.setPausedDisconnected(!active);
    }
  }

  MtInputPacket blePkt{};
  while (g_ble.popPacket(blePkt)) {
    dispatchPacket(blePkt, nowMs);
  }

  // 2. Poll USB-CDC Serial simulator commands
  pollSerialSim(nowMs);

  // 3. CoreS3 Bezel Touch Buttons: BtnA = NEXT, BtnB = SELECT, BtnC = REPAIR / Long-press Profile
  if (M5.BtnA.wasPressed()) {
    g_aac.stepNext();
    g_lastAutoScanTickMs = nowMs;
    g_audio.playEarcon(EARCON_NEXT);
  }
  if (M5.BtnB.wasPressed()) {
    const char* spokenId = g_aac.selectFocused();
    g_lastAutoScanTickMs = nowMs;
    if (spokenId) {
      g_audio.speakPhraseClip(spokenId);
    } else {
      g_audio.playEarcon(EARCON_SELECT);
    }
  }
  if (M5.BtnC.pressedFor(700)) {
    g_aac.setProfileIndex(g_aac.profileIndex() + 1);
    g_audio.playEarcon(EARCON_SELECT);
    delay(250);
  } else if (M5.BtnC.wasReleased()) {
    g_aac.openRepair();
    g_audio.playEarcon(EARCON_SELECT);
  }

  // 4. Direct Capacitive Screen Touch
  const auto touch = M5.Touch.getDetail();
  if (touch.wasPressed() && touch.y < 240) {
    if (g_aac.hasPendingConfirm()) {
      if (touch.y >= 154) {
        const bool confirm = (touch.x < 160);
        const char* spokenId = g_aac.confirmModalDirect(confirm);
        if (spokenId) {
          g_audio.speakPhraseClip(spokenId);
        } else {
          g_audio.playEarcon(EARCON_UNDO);
        }
      }
    } else {
      for (size_t i = 0; i < g_touchRectCount; ++i) {
        const TouchRect& r = g_touchRects[i];
        if (touch.x >= r.x && touch.x <= (r.x + r.w) &&
            touch.y >= r.y && touch.y <= (r.y + r.h)) {
          const char* spokenId = g_aac.activateTargetAt(r.targetIdx);
          g_lastAutoScanTickMs = nowMs;
          if (spokenId) {
            g_audio.speakPhraseClip(spokenId);
          } else {
            g_audio.playEarcon(EARCON_SELECT);
          }
          break;
        }
      }
    }
  }

  // 5. Single-Switch Automatic Scanning Tick
  const MtProfilePreset& prof = g_aac.activeProfile();
  if (prof.singleSwitchScan && !g_aac.isPausedDisconnected()) {
    if ((nowMs - g_lastAutoScanTickMs) >= prof.scanIntervalMs) {
      g_lastAutoScanTickMs = nowMs;
      g_aac.stepNext();
      g_audio.playEarcon(EARCON_NEXT);
    }
  }

  renderScreen(nowMs);
  delay(20);
}
