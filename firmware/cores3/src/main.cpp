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

enum TouchActionKind : uint8_t {
  TOUCH_TARGET = 0,
  TOUCH_STEP_PREV = 1,
  TOUCH_STEP_NEXT = 2
};

struct TouchRect {
  int16_t x;
  int16_t y;
  int16_t w;
  int16_t h;
  TouchActionKind kind;
  uint8_t targetIdx;
};

TouchRect g_touchRects[MtAacStateMachine::MAX_TARGETS + 2];
size_t g_touchRectCount = 0;

uint32_t g_lastAutoScanTickMs = 0;
size_t g_lastCardOrdinal = 0;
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
    case ICON_BACK:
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
    case ICON_STAR:
      cv.drawCircle(cx - 3, cy - 2, 4, col);
      cv.drawCircle(cx + 3, cy - 2, 4, col);
      cv.drawLine(cx - 7, cy, cx, cy + 7, col);
      cv.drawLine(cx + 7, cy, cx, cy + 7, col);
      break;
    case ICON_SENSOR:
    case ICON_SPARK:
      cv.drawLine(cx - 8, cy, cx - 4, cy, col);
      cv.drawLine(cx - 4, cy, cx - 1, cy - 6, col);
      cv.drawLine(cx - 1, cy - 6, cx + 2, cy + 6, col);
      cv.drawLine(cx + 2, cy + 6, cx + 5, cy, col);
      cv.drawLine(cx + 5, cy, cx + 8, cy, col);
      break;
    case ICON_HOME:
      cv.drawTriangle(cx - 7, cy - 1, cx, cy - 7, cx + 7, cy - 1, col);
      cv.drawRect(cx - 5, cy - 1, 10, 8, col);
      break;
    case ICON_MORE:
      cv.drawLine(cx - 3, cy - 5, cx + 3, cy, col);
      cv.drawLine(cx + 3, cy, cx - 3, cy + 5, col);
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

  const char* modeTxt = (prof.controlMode == MODE_BINARY_SCAN)
                            ? "BIN"
                            : (prof.controlMode == MODE_TWO_COMMAND) ? "2CMD" : "DIR";
  g_canvas.fillRoundRect(216, 4, 44, 16, 3, COL_MUTED_BLUE_BG);
  g_canvas.setTextColor(COL_MUTED_BLUE, COL_MUTED_BLUE_BG);
  g_canvas.setTextDatum(middle_center);
  g_canvas.drawString(modeTxt, 238, 12);

  // Explicit connection badge: PAUSED vs BLE vs SIM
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

  if (prof.controlMode == MODE_BINARY_SCAN && !g_aac.isPausedDisconnected()) {
    const uint32_t elapsed = nowMs - g_lastAutoScanTickMs;
    const int barW = static_cast<int>(
        (elapsed * 320UL) / (prof.scanIntervalMs > 0 ? prof.scanIntervalMs : 1800));
    g_canvas.fillRect(0, 52, (barW > 320 ? 320 : barW), 2, COL_TERRACOTTA);
  }

  // 3. Stage Targets & Dock
  MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
  const size_t totalTargets = g_aac.buildTargets(targets);
  const uint8_t safeFocus =
      (totalTargets > 0) ? static_cast<uint8_t>(g_aac.focusIndex() % totalTargets) : 0;

  size_t cardIndices[MtAacStateMachine::MAX_CONTENT_TARGETS];
  size_t cardCount = 0;
  size_t dockIndices[MtAacStateMachine::MAX_DOCK_SLOTS];
  size_t dockCount = 0;

  int activeCardOrdinal = -1;
  for (size_t i = 0; i < totalTargets; ++i) {
    if (targets[i].isDock) {
      if (dockCount < MtAacStateMachine::MAX_DOCK_SLOTS) dockIndices[dockCount++] = i;
    } else {
      if (i == safeFocus) activeCardOrdinal = static_cast<int>(cardCount);
      if (cardCount < MtAacStateMachine::MAX_CONTENT_TARGETS) {
        cardIndices[cardCount++] = i;
      }
    }
  }

  if (activeCardOrdinal >= 0) {
    g_lastCardOrdinal = static_cast<size_t>(activeCardOrdinal);
  }
  const size_t displayOrdinal =
      (cardCount > 0)
          ? ((activeCardOrdinal >= 0) ? static_cast<size_t>(activeCardOrdinal)
                                      : (g_lastCardOrdinal % cardCount))
          : 0;
  const bool cardFocused = (!g_aac.hasPendingConfirm() && activeCardOrdinal >= 0);

  const MtUiLayout layout = g_aac.activeLayout();

  if (cardCount > 0 && layout == LAYOUT_GRID_2X2) {
    const int pad = 6;
    const int gap = 6;
    const int cardW = (320 - pad * 2 - gap) / 2;
    const int cardH = (150 - pad * 2 - gap) / 2;
    const size_t visibleCards = (cardCount > 4) ? 4 : cardCount;

    for (size_t c = 0; c < visibleCards; ++c) {
      const size_t tIdx = cardIndices[c];
      const MtScanTarget& tgt = targets[tIdx];
      const int row = static_cast<int>(c) / 2;
      const int col = static_cast<int>(c) % 2;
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
          TOUCH_TARGET, static_cast<uint8_t>(tIdx)};
    }
  } else if (cardCount > 0 && layout == LAYOUT_SINGLE_FOCUS) {
    const size_t centerTIdx = cardIndices[displayOrdinal];
    const MtScanTarget& center = targets[centerTIdx];
    const int x = 12, y = 62, w = 296, h = 134;
    const uint32_t bg = cardFocused ? COL_SURFACE : COL_CARD;

    g_canvas.fillRoundRect(x, y, w, h, 8, bg);
    if (cardFocused) {
      drawThickFocusRect(g_canvas, x, y, w, h, 8, COL_TERRACOTTA);
    } else {
      g_canvas.drawRoundRect(x, y, w, h, 8, COL_BORDER_STRONG);
    }

    char posBuf[32];
    snprintf(posBuf, sizeof(posBuf), "< %u of %u >",
             static_cast<unsigned>(displayOrdinal + 1),
             static_cast<unsigned>(cardCount));
    g_canvas.setTextColor(COL_INK_MUTED, bg);
    g_canvas.setTextDatum(top_right);
    g_canvas.drawString(posBuf, x + w - 10, y + 8);

    if (center.levelTag) {
      g_canvas.setTextDatum(top_left);
      g_canvas.drawString(center.levelTag, x + 10, y + 8);
    }

    drawVectorIcon(g_canvas, x + 22, y + 54, center.icon,
                   cardFocused ? COL_TERRACOTTA : COL_INK);
    g_canvas.setTextColor(COL_INK, bg);
    g_canvas.setTextDatum(middle_left);
    g_canvas.drawString(center.label, x + 40, y + 54);

    if (center.sublabel) {
      g_canvas.setTextColor(COL_INK_SECONDARY, bg);
      g_canvas.setTextDatum(bottom_left);
      g_canvas.drawString(center.sublabel, x + 12, y + h - 10);
    }

    g_touchRects[g_touchRectCount++] = {
        static_cast<int16_t>(x), static_cast<int16_t>(y),
        static_cast<int16_t>(w), static_cast<int16_t>(h),
        TOUCH_TARGET, static_cast<uint8_t>(centerTIdx)};
  } else if (cardCount > 0) {
    // Focus-Centred Carousel (Left Peek + Centre Hero + Right Peek)
    const size_t prevOrd = (displayOrdinal + cardCount - 1) % cardCount;
    const size_t nextOrd = (displayOrdinal + 1) % cardCount;
    const MtScanTarget& prevItem = targets[cardIndices[prevOrd]];
    const MtScanTarget& centerItem = targets[cardIndices[displayOrdinal]];
    const MtScanTarget& nextItem = targets[cardIndices[nextOrd]];

    // Left Peek (x=6, y=72, w=56, h=112)
    g_canvas.fillRoundRect(6, 72, 56, 112, 7, COL_CARD_MUTED);
    g_canvas.drawRoundRect(6, 72, 56, 112, 7, COL_BORDER);
    g_canvas.setTextColor(COL_INK_SECONDARY, COL_CARD_MUTED);
    g_canvas.setTextDatum(top_center);
    g_canvas.drawString("< PREV", 34, 78);
    drawVectorIcon(g_canvas, 34, 124, prevItem.icon, COL_INK_SECONDARY);
    g_touchRects[g_touchRectCount++] = {6, 72, 56, 112, TOUCH_STEP_PREV, 0};

    // Centre Hero (x=68, y=62, w=184, h=134)
    const uint32_t heroBg = cardFocused ? COL_SURFACE : COL_CARD;
    g_canvas.fillRoundRect(68, 62, 184, 134, 8, heroBg);
    if (cardFocused) {
      drawThickFocusRect(g_canvas, 68, 62, 184, 134, 8, COL_TERRACOTTA);
    } else {
      g_canvas.drawRoundRect(68, 62, 184, 134, 8, COL_BORDER_STRONG);
    }

    char countBuf[32];
    snprintf(countBuf, sizeof(countBuf), "%u/%u",
             static_cast<unsigned>(displayOrdinal + 1),
             static_cast<unsigned>(cardCount));
    g_canvas.setTextColor(COL_INK_MUTED, heroBg);
    g_canvas.setTextDatum(top_right);
    g_canvas.drawString(countBuf, 242, 70);
    if (centerItem.levelTag) {
      g_canvas.setTextDatum(top_left);
      g_canvas.drawString(centerItem.levelTag, 78, 70);
    }

    drawVectorIcon(g_canvas, 90, 116, centerItem.icon,
                   cardFocused ? COL_TERRACOTTA : COL_INK);
    g_canvas.fillCircle(240, 116, 3, accentColor(centerItem.accent));
    g_canvas.setTextColor(COL_INK, heroBg);
    g_canvas.setTextDatum(middle_left);
    g_canvas.drawString(centerItem.label, 108, 116);

    if (centerItem.sublabel) {
      g_canvas.setTextColor(COL_INK_SECONDARY, heroBg);
      g_canvas.setTextDatum(bottom_left);
      g_canvas.drawString(centerItem.sublabel, 78, 186);
    }

    g_touchRects[g_touchRectCount++] = {
        68, 62, 184, 134, TOUCH_TARGET,
        static_cast<uint8_t>(cardIndices[displayOrdinal])};

    // Right Peek (x=258, y=72, w=56, h=112)
    g_canvas.fillRoundRect(258, 72, 56, 112, 7, COL_CARD_MUTED);
    g_canvas.drawRoundRect(258, 72, 56, 112, 7, COL_BORDER);
    g_canvas.setTextColor(COL_INK_SECONDARY, COL_CARD_MUTED);
    g_canvas.setTextDatum(top_center);
    g_canvas.drawString("NEXT >", 286, 78);
    drawVectorIcon(g_canvas, 286, 124, nextItem.icon, COL_INK_SECONDARY);
    g_touchRects[g_touchRectCount++] = {258, 72, 56, 112, TOUCH_STEP_NEXT, 0};
  }

  // 4. Persistent Bottom Utility Dock (204..240)
  g_canvas.fillRect(0, 204, 320, 36, COL_STONE_BG);
  g_canvas.drawFastHLine(0, 204, 320, COL_BORDER);
  if (dockCount > 0) {
    const int dockW = (320 - 10 - static_cast<int>(dockCount - 1) * 4) /
                      static_cast<int>(dockCount);
    for (size_t d = 0; d < dockCount; ++d) {
      const size_t tIdx = dockIndices[d];
      const MtScanTarget& dt = targets[tIdx];
      const int dx = 5 + static_cast<int>(d) * (dockW + 4);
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
          TOUCH_TARGET, static_cast<uint8_t>(tIdx)};
    }
  }

  // 5. Explicit Confirmation Modal Overlay
  if (g_aac.hasPendingConfirm()) {
    g_canvas.fillRect(0, 24, 320, 216, COL_CANVAS);
    g_canvas.fillRoundRect(12, 34, 296, 110, 8, COL_SURFACE);
    g_canvas.drawRoundRect(12, 34, 296, 110, 8, COL_BORDER_STRONG);

    g_canvas.setTextColor(COL_TERRACOTTA, COL_SURFACE);
    g_canvas.setTextDatum(top_left);
    g_canvas.drawString(g_aac.isResearchMode()
                            ? "CONFIRM OUTPUT (RESEARCH LOCK):"
                            : "CONFIRM PHRASE OUTPUT:",
                        22, 44);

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

  // 6. Disconnection Safety Banner
  if (g_aac.isPausedDisconnected()) {
    g_canvas.fillRoundRect(14, 70, 292, 68, 8, COL_WARNING_BG);
    drawThickFocusRect(g_canvas, 14, 70, 292, 68, 8, COL_WARNING);
    g_canvas.setTextColor(COL_INK, COL_WARNING_BG);
    g_canvas.setTextDatum(middle_center);
    g_canvas.drawString("Input Disconnected - Paused", 160, 94);
    g_canvas.setTextColor(COL_INK_SECONDARY, COL_WARNING_BG);
    g_canvas.drawString("Send REST after reconnect to re-arm.", 160, 118);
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

  if (res.command == CMD_NEXT) {
    g_aac.stepNext();
    g_lastAutoScanTickMs = nowMs;
    g_audio.playEarcon(EARCON_NEXT);
  } else if (res.command == CMD_PREVIOUS) {
    g_aac.stepPrevious();
    g_lastAutoScanTickMs = nowMs;
    g_audio.playEarcon(EARCON_PREV);
  } else if (res.command == CMD_SELECT) {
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
        } else if (strcasecmp(g_serialLine, "LAYOUT") == 0) {
          g_aac.cycleLayout();
          g_audio.playEarcon(EARCON_SELECT);
        } else if (strcasecmp(g_serialLine, "BENCH") == 0) {
          g_aac.setResearchMode(!g_aac.isResearchMode());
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

  Serial.println("MuscleTalk-AAC v0.2.0 CoreS3 Native Firmware Ready.");
  Serial.println("Commands: SIM:CLENCH | SIM:OPEN | SIM:LEFT | SIM:RIGHT | SIM:REST | PROFILE | LAYOUT | BENCH");
  renderScreen(millis());
}

void loop() {
  M5.update();
  const uint32_t nowMs = millis();
  const MtProfilePreset& prof = g_aac.activeProfile();

  // 1. Poll BLE EMG adapter & enforce safe reconnect re-arming
  g_ble.poll(nowMs);
  if (g_ble.isRemotePaired()) {
    const bool active = g_ble.isLinkActive();
    if (active != g_lastBleActive) {
      g_lastBleActive = active;
      g_arbiter.setConnected(active, prof.requireRestBetweenActions);
      g_aac.setPausedDisconnected(!active);
    }
  }

  MtInputPacket blePkt{};
  while (g_ble.popPacket(blePkt)) {
    dispatchPacket(blePkt, nowMs);
  }

  // 2. Poll USB-CDC Serial simulator commands
  pollSerialSim(nowMs);

  // 3. CoreS3 Bezel Touch Buttons
  if (M5.BtnA.wasPressed()) {
    if (prof.controlMode == MODE_DIRECTIONAL) {
      g_aac.stepPrevious();
      g_audio.playEarcon(EARCON_PREV);
    } else {
      g_aac.stepNext();
      g_audio.playEarcon(EARCON_NEXT);
    }
    g_lastAutoScanTickMs = nowMs;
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
          if (r.kind == TOUCH_STEP_PREV) {
            g_aac.stepPrevious();
            g_audio.playEarcon(EARCON_PREV);
          } else if (r.kind == TOUCH_STEP_NEXT) {
            g_aac.stepNext();
            g_audio.playEarcon(EARCON_NEXT);
          } else {
            // Check if Undo dock button is tapped so active audio stops silently
            MtScanTarget tmpTargets[MtAacStateMachine::MAX_TARGETS];
            const size_t cnt = g_aac.buildTargets(tmpTargets);
            const bool isUndo =
                (r.targetIdx < cnt && tmpTargets[r.targetIdx].kind == TGT_DOCK_UNDO);

            const char* spokenId = g_aac.activateTargetAt(r.targetIdx);
            if (isUndo) {
              g_audio.stopPlayback();
              g_audio.playEarcon(EARCON_UNDO);
            } else if (spokenId) {
              g_audio.speakPhraseClip(spokenId);
            } else {
              g_audio.playEarcon(EARCON_SELECT);
            }
          }
          g_lastAutoScanTickMs = nowMs;
          break;
        }
      }
    }
  }

  // 5. Binary Auto-Scanning Tick
  if (prof.controlMode == MODE_BINARY_SCAN && !g_aac.isPausedDisconnected()) {
    if ((nowMs - g_lastAutoScanTickMs) >= prof.scanIntervalMs) {
      g_lastAutoScanTickMs = nowMs;
      g_aac.stepNext();
      g_audio.playEarcon(EARCON_NEXT);
    }
  }

  renderScreen(nowMs);
  delay(20);
}
