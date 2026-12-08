#include <M5Unified.h>
#include "shared_aac_data.h"
#include "aac_state_machine.h"
#include "input_arbiter.h"
#include "ble_input_adapter.h"
#include "offline_audio.h"
#include "haptic_adapter.h"
#include "l4_audio_bridge.h"

namespace {
M5Canvas g_canvas(&M5.Display);
MtAacStateMachine g_aac;
MtInputArbiter g_arbiter;
MtBleInputAdapter g_ble;
MtOfflineAudio g_audio;
MtHapticAdapter g_haptics;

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

uint32_t semanticColor(MtAccent acc) {
  switch (acc) {
    case ACCENT_TERRACOTTA:
      return COL_SEM_CORAL;
    case ACCENT_MUTED_BLUE:
      return COL_SEM_BLUE;
    case ACCENT_SAGE:
      return COL_SEM_EMERALD;
    case ACCENT_STONE:
    default:
      return COL_SEM_SLATE;
  }
}

void applyLocaleFont(M5Canvas& cv) {
  if (g_aac.locale() == LANG_ZH_HANS) {
    cv.setFont(&fonts::efontCN_12);
  } else {
    cv.setFont(&fonts::Font2);
  }
}

void drawFocusBorder(M5Canvas& cv, int x, int y, int w, int h, int r, uint32_t col) {
  cv.drawRoundRect(x, y, w, h, r, col);
  cv.drawRoundRect(x + 1, y + 1, w - 2, h - 2, r, col);
}

void renderScreen(uint32_t nowMs) {
  const MtThemePalette& th = g_aac.theme();
  const MtProfilePreset& prof = g_aac.activeProfile();
  const bool isDark = g_aac.isDarkTheme();

  g_canvas.fillSprite(th.canvas);
  g_touchRectCount = 0;

  // 1. Industrial Header Bar (0..26)
  g_canvas.fillRect(0, 0, 320, 26, th.surface);
  g_canvas.drawFastHLine(0, 25, 320, th.border);

  g_canvas.setFont(&fonts::Font2);
  g_canvas.setTextColor(th.focusBorder, th.surface);
  g_canvas.setTextDatum(middle_left);
  g_canvas.drawString(">_", 7, 13);

  applyLocaleFont(g_canvas);
  g_canvas.setTextColor(th.ink, th.surface);
  g_canvas.drawString(g_aac.screenTitle(), 26, 13);

  // Mode & Link Micro-Pills
  g_canvas.setFont(&fonts::Font0);
  const char* modeTxt = (prof.controlMode == MODE_BINARY_SCAN)
                            ? "SCAN"
                            : (prof.controlMode == MODE_TWO_COMMAND) ? "2CMD" : "DIR";
  g_canvas.fillRoundRect(226, 5, 40, 15, 3, th.rowAlt);
  g_canvas.setTextColor(COL_SEM_BLUE, th.rowAlt);
  g_canvas.setTextDatum(middle_center);
  g_canvas.drawString(modeTxt, 246, 12);

  const uint32_t linkCol = g_aac.isPausedDisconnected()
                               ? COL_SEM_CORAL
                               : (g_ble.isLinkActive() ? COL_SEM_EMERALD : th.inkSecondary);
  const char* linkTxt = g_aac.isPausedDisconnected()
                            ? "PAUS"
                            : (g_ble.isLinkActive() ? "BLE" : "SIM");
  g_canvas.fillRoundRect(270, 5, 44, 15, 3, th.rowAlt);
  g_canvas.setTextColor(linkCol, th.rowAlt);
  g_canvas.drawString(linkTxt, 292, 12);

  if (prof.controlMode == MODE_BINARY_SCAN && !g_aac.isPausedDisconnected()) {
    const uint32_t elapsed = nowMs - g_lastAutoScanTickMs;
    const int barW = static_cast<int>(
        (elapsed * 320UL) / (prof.scanIntervalMs > 0 ? prof.scanIntervalMs : 1800));
    g_canvas.fillRect(0, 24, (barW > 320 ? 320 : barW), 2, th.focusBorder);
  }

  // 2. Partition Content vs Bottom Dock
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

  // 3. Stage Rendering (y = 28 .. 204, height = 176px)
  if (cardCount > 0 && layout == LAYOUT_INDUSTRIAL_LIST) {
    const size_t visibleRows = 4;
    size_t winStart = 0;
    if (cardCount > visibleRows) {
      const size_t maxStart = cardCount - visibleRows;
      const size_t ideal = (displayOrdinal > 1) ? (displayOrdinal - 1) : 0;
      winStart = (ideal > maxStart) ? maxStart : ideal;
    }

    for (size_t r = 0; r < visibleRows && (winStart + r) < cardCount; ++r) {
      const size_t tIdx = cardIndices[winStart + r];
      const MtScanTarget& item = targets[tIdx];
      const int rx = 6;
      const int ry = 31 + static_cast<int>(r) * 43;
      const int rw = 308;
      const int rh = 39;
      const bool focused = (!g_aac.hasPendingConfirm() && safeFocus == tIdx);

      const uint32_t rowBg = focused ? th.focusBg : th.row;
      g_canvas.fillRoundRect(rx, ry, rw, rh, 5, rowBg);
      if (focused) {
        drawFocusBorder(g_canvas, rx, ry, rw, rh, 5, th.focusBorder);
      } else {
        g_canvas.drawRoundRect(rx, ry, rw, rh, 5, th.border);
      }

      const uint32_t dotCol = focused ? th.focusTag : semanticColor(item.accent);
      if (isDark) {
        g_canvas.fillCircle(rx + 11, ry + rh / 2, 3, dotCol);
        g_canvas.setFont(&fonts::Font0);
        g_canvas.setTextColor(focused ? th.focusTag : th.inkMuted, rowBg);
        g_canvas.setTextDatum(middle_left);
        g_canvas.drawString(item.levelTag ? item.levelTag : "AAC", rx + 19, ry + rh / 2);
        g_canvas.drawFastVLine(rx + 52, ry + 6, rh - 12, th.border);
      } else {
        // Ceramic Light hollow ring indicator (Reference Image 3)
        g_canvas.drawCircle(rx + 14, ry + rh / 2, 4, dotCol);
      }

      const int textX = isDark ? (rx + 60) : (rx + 26);
      applyLocaleFont(g_canvas);
      g_canvas.setTextColor(focused ? th.focusInk : th.ink, rowBg);
      g_canvas.setTextDatum(middle_left);
      g_canvas.drawString(item.label, textX, ry + rh / 2);

      if (item.valueBadge) {
        g_canvas.setTextColor(th.inkSecondary, rowBg);
        g_canvas.setTextDatum(middle_right);
        g_canvas.drawString(item.valueBadge, rx + rw - 8, ry + rh / 2);
      }

      g_touchRects[g_touchRectCount++] = {
          static_cast<int16_t>(rx), static_cast<int16_t>(ry),
          static_cast<int16_t>(rw), static_cast<int16_t>(rh),
          TOUCH_TARGET, static_cast<uint8_t>(tIdx)};
    }
  } else if (cardCount > 0 && layout == LAYOUT_GRID_2X2) {
    const int pad = 6, gap = 6;
    const int cardW = (320 - pad * 2 - gap) / 2;
    const int cardH = (176 - pad * 2 - gap) / 2;
    const size_t visibleCards = (cardCount > 4) ? 4 : cardCount;

    for (size_t c = 0; c < visibleCards; ++c) {
      const size_t tIdx = cardIndices[c];
      const MtScanTarget& tgt = targets[tIdx];
      const int x = pad + static_cast<int>(c % 2) * (cardW + gap);
      const int y = 28 + pad + static_cast<int>(c / 2) * (cardH + gap);
      const bool focused = (!g_aac.hasPendingConfirm() && safeFocus == tIdx);
      const uint32_t bg = focused ? th.focusBg : th.row;

      g_canvas.fillRoundRect(x, y, cardW, cardH, 6, bg);
      if (focused) {
        drawFocusBorder(g_canvas, x, y, cardW, cardH, 6, th.focusBorder);
      } else {
        g_canvas.drawRoundRect(x, y, cardW, cardH, 6, th.border);
      }

      g_canvas.fillCircle(x + cardW - 10, y + 12, 3, semanticColor(tgt.accent));
      applyLocaleFont(g_canvas);
      g_canvas.setTextColor(focused ? th.focusInk : th.ink, bg);
      g_canvas.setTextDatum(bottom_left);
      g_canvas.drawString(tgt.label, x + 8, y + cardH - 8);

      g_touchRects[g_touchRectCount++] = {
          static_cast<int16_t>(x), static_cast<int16_t>(y),
          static_cast<int16_t>(cardW), static_cast<int16_t>(cardH),
          TOUCH_TARGET, static_cast<uint8_t>(tIdx)};
    }
  } else if (cardCount > 0 && layout == LAYOUT_SINGLE_FOCUS) {
    const size_t centerTIdx = cardIndices[displayOrdinal];
    const MtScanTarget& center = targets[centerTIdx];
    const int x = 12, y = 38, w = 296, h = 156;
    const uint32_t bg = cardFocused ? th.focusBg : th.row;

    g_canvas.fillRoundRect(x, y, w, h, 8, bg);
    if (cardFocused) {
      drawFocusBorder(g_canvas, x, y, w, h, 8, th.focusBorder);
    } else {
      g_canvas.drawRoundRect(x, y, w, h, 8, th.borderStrong);
    }

    char posBuf[32];
    snprintf(posBuf, sizeof(posBuf), "%u / %u",
             static_cast<unsigned>(displayOrdinal + 1),
             static_cast<unsigned>(cardCount));
    g_canvas.setFont(&fonts::Font0);
    g_canvas.setTextColor(th.inkMuted, bg);
    g_canvas.setTextDatum(top_right);
    g_canvas.drawString(posBuf, x + w - 10, y + 10);

    applyLocaleFont(g_canvas);
    g_canvas.setTextColor(cardFocused ? th.focusInk : th.ink, bg);
    g_canvas.setTextDatum(middle_left);
    g_canvas.drawString(center.label, x + 16, y + 72);

    if (center.sublabel) {
      g_canvas.setTextColor(th.inkSecondary, bg);
      g_canvas.setTextDatum(bottom_left);
      g_canvas.drawString(center.sublabel, x + 16, y + h - 12);
    }

    g_touchRects[g_touchRectCount++] = {
        static_cast<int16_t>(x), static_cast<int16_t>(y),
        static_cast<int16_t>(w), static_cast<int16_t>(h),
        TOUCH_TARGET, static_cast<uint8_t>(centerTIdx)};
  } else if (cardCount > 0) {
    // CAROUSEL
    const size_t centerTIdx = cardIndices[displayOrdinal];
    const MtScanTarget& centerItem = targets[centerTIdx];

    g_canvas.fillRoundRect(6, 52, 52, 128, 6, th.rowAlt);
    g_canvas.drawRoundRect(6, 52, 52, 128, 6, th.border);
    g_canvas.setFont(&fonts::Font2);
    g_canvas.setTextColor(th.inkSecondary, th.rowAlt);
    g_canvas.setTextDatum(middle_center);
    g_canvas.drawString("<", 32, 116);
    g_touchRects[g_touchRectCount++] = {6, 52, 52, 128, TOUCH_STEP_PREV, 0};

    const uint32_t heroBg = cardFocused ? th.focusBg : th.row;
    g_canvas.fillRoundRect(64, 40, 192, 152, 7, heroBg);
    if (cardFocused) {
      drawFocusBorder(g_canvas, 64, 40, 192, 152, 7, th.focusBorder);
    } else {
      g_canvas.drawRoundRect(64, 40, 192, 152, 7, th.borderStrong);
    }

    char countBuf[32];
    snprintf(countBuf, sizeof(countBuf), "%u/%u",
             static_cast<unsigned>(displayOrdinal + 1),
             static_cast<unsigned>(cardCount));
    g_canvas.setFont(&fonts::Font0);
    g_canvas.setTextColor(th.inkMuted, heroBg);
    g_canvas.setTextDatum(top_right);
    g_canvas.drawString(countBuf, 246, 50);

    applyLocaleFont(g_canvas);
    g_canvas.setTextColor(cardFocused ? th.focusInk : th.ink, heroBg);
    g_canvas.setTextDatum(middle_left);
    g_canvas.drawString(centerItem.label, 76, 108);

    if (centerItem.sublabel) {
      g_canvas.setTextColor(th.inkSecondary, heroBg);
      g_canvas.setTextDatum(bottom_left);
      g_canvas.drawString(centerItem.sublabel, 76, 180);
    }

    g_touchRects[g_touchRectCount++] = {
        64, 40, 192, 152, TOUCH_TARGET, static_cast<uint8_t>(centerTIdx)};

    g_canvas.fillRoundRect(262, 52, 52, 128, 6, th.rowAlt);
    g_canvas.drawRoundRect(262, 52, 52, 128, 6, th.border);
    g_canvas.setFont(&fonts::Font2);
    g_canvas.setTextColor(th.inkSecondary, th.rowAlt);
    g_canvas.setTextDatum(middle_center);
    g_canvas.drawString(">", 288, 116);
    g_touchRects[g_touchRectCount++] = {262, 52, 52, 128, TOUCH_STEP_NEXT, 0};
  }

  // 4. Precision Bottom Dock (206..240)
  g_canvas.fillRect(0, 206, 320, 34, th.rowAlt);
  g_canvas.drawFastHLine(0, 206, 320, th.border);
  if (dockCount > 0) {
    const int dockW = (320 - 10 - static_cast<int>(dockCount - 1) * 4) /
                      static_cast<int>(dockCount);
    applyLocaleFont(g_canvas);
    for (size_t d = 0; d < dockCount; ++d) {
      const size_t tIdx = dockIndices[d];
      const MtScanTarget& dt = targets[tIdx];
      const int dx = 5 + static_cast<int>(d) * (dockW + 4);
      const int dy = 210;
      const int dh = 26;
      const bool focused = (!g_aac.hasPendingConfirm() && safeFocus == tIdx);

      const uint32_t bg = focused ? th.focusBg : th.row;
      g_canvas.fillRoundRect(dx, dy, dockW, dh, 4, bg);
      if (focused) {
        drawFocusBorder(g_canvas, dx, dy, dockW, dh, 4, th.focusBorder);
      } else {
        g_canvas.drawRoundRect(dx, dy, dockW, dh, 4, th.border);
      }

      g_canvas.setTextColor(focused ? th.focusInk : th.inkSecondary, bg);
      g_canvas.setTextDatum(middle_center);
      g_canvas.drawString(dt.label, dx + dockW / 2, dy + dh / 2);

      g_touchRects[g_touchRectCount++] = {
          static_cast<int16_t>(dx), static_cast<int16_t>(dy),
          static_cast<int16_t>(dockW), static_cast<int16_t>(dh),
          TOUCH_TARGET, static_cast<uint8_t>(tIdx)};
    }
  }

  // 5. Explicit Confirmation Modal (with optional Mood & Intensity adjustment)
  if (g_aac.hasPendingConfirm()) {
    g_canvas.fillRect(0, 26, 320, 214, th.surface);
    g_canvas.fillRoundRect(12, 34, 296, 114, 6, th.row);
    g_canvas.drawRoundRect(12, 34, 296, 114, 6, th.borderStrong);

    char hdrBuf[64];
    snprintf(hdrBuf, sizeof(hdrBuf), "%s · %s · %s",
             g_aac.isReconfirmRequired()
                 ? "RECONFIRM WORDING"
                 : (g_aac.isResearchMode() ? "RESEARCH LOCK" : "CONFIRM SPEECH"),
             g_aac.moodLabel(g_aac.pendingMood()),
             g_aac.intensityLabel(g_aac.pendingIntensity()));
    g_canvas.setFont(&fonts::Font0);
    g_canvas.setTextColor(th.focusTag, th.row);
    g_canvas.setTextDatum(top_left);
    g_canvas.drawString(hdrBuf, 20, 42);

    applyLocaleFont(g_canvas);
    g_canvas.setTextColor(th.ink, th.row);
    g_canvas.drawString(g_aac.pendingConfirmSpeech(), 20, 72);

    if (g_aac.isConfirmAdjusting()) {
      const char* adjLabels[4] = {
          g_aac.moodLabel(g_aac.pendingMood()),
          g_aac.intensityLabel(g_aac.pendingIntensity()),
          g_aac.locale() == LANG_ZH_HANS ? "完成" : "Done",
          g_aac.locale() == LANG_ZH_HANS ? "重写" : "Regen"};
      const uint8_t curAdj = g_aac.confirmAdjustFocus();
      const int adjX[4] = {10, 86, 162, 236};
      const int adjW = 72;
      for (int b = 0; b < 4; ++b) {
        const bool foc = (curAdj == b);
        const uint32_t bg = foc ? th.focusBg : th.row;
        g_canvas.fillRoundRect(adjX[b], 160, adjW, 58, 6, bg);
        if (foc) {
          drawFocusBorder(g_canvas, adjX[b], 160, adjW, 58, 6, th.focusBorder);
        } else {
          g_canvas.drawRoundRect(adjX[b], 160, adjW, 58, 6, th.border);
        }
        g_canvas.setTextColor(foc ? th.focusInk : th.ink, bg);
        g_canvas.setTextDatum(middle_center);
        g_canvas.drawString(adjLabels[b], adjX[b] + adjW / 2, 189);
      }
    } else {
      const char* btnLabels[3] = {
          g_aac.isReconfirmRequired()
              ? (g_aac.locale() == LANG_ZH_HANS ? "再次确认" : "Reconfirm")
              : (g_aac.locale() == LANG_ZH_HANS ? "确认播报" : "Speak"),
          g_aac.locale() == LANG_ZH_HANS ? "取消" : "Cancel",
          g_aac.locale() == LANG_ZH_HANS ? "语气" : "Mood"};
      const uint8_t curFocus = g_aac.confirmFocusIndex();
      const int btnX[3] = {12, 112, 212};
      const int btnW = 96;
      for (int b = 0; b < 3; ++b) {
        const bool foc = (curFocus == b);
        const uint32_t bg = foc ? th.focusBg : th.row;
        g_canvas.fillRoundRect(btnX[b], 160, btnW, 58, 6, bg);
        if (foc) {
          drawFocusBorder(g_canvas, btnX[b], 160, btnW, 58, 6, th.focusBorder);
        } else {
          g_canvas.drawRoundRect(btnX[b], 160, btnW, 58, 6, th.border);
        }
        g_canvas.setTextColor(foc ? th.focusInk : th.ink, bg);
        g_canvas.setTextDatum(middle_center);
        g_canvas.drawString(btnLabels[b], btnX[b] + btnW / 2, 189);
      }
    }
  }

  // 6. Disconnection Pause Banner
  if (g_aac.isPausedDisconnected()) {
    g_canvas.fillRoundRect(14, 72, 292, 66, 6, th.surface);
    drawFocusBorder(g_canvas, 14, 72, 292, 66, 6, COL_SEM_CORAL);
    g_canvas.setFont(&fonts::Font2);
    g_canvas.setTextColor(th.ink, th.surface);
    g_canvas.setTextDatum(middle_center);
    g_canvas.drawString("Disconnected - Scanning Paused", 160, 94);
    g_canvas.setTextColor(th.inkSecondary, th.surface);
    g_canvas.drawString("Send REST after reconnect to re-arm.", 160, 118);
  }

  g_canvas.pushSprite(0, 0);
}

void emitSpokenOutput(const char* spokenId) {
  const MtVoiceMood mood = g_aac.lastSpokenMood();
  const MtVoiceIntensity intensity = g_aac.lastSpokenIntensity();
  const MtVoiceId voiceId = g_aac.activeVoiceId();
  if (!g_audio.speakPhraseClip(spokenId, g_aac.locale(), mood, intensity, voiceId)) {
    char bridgeBuf[320];
    if (MtL4AudioBridge::formatTtsHandoffFrame(
            bridgeBuf, sizeof(bridgeBuf), spokenId, g_aac.locale(),
            g_aac.statusLine(), g_aac.moodLabel(mood),
            g_aac.intensityLabel(intensity)) > 0) {
      Serial.println(bridgeBuf);
    }
  }
}

void dispatchPacket(const MtInputPacket& pkt, uint32_t nowMs) {
  const MtProfilePreset& prof = g_aac.activeProfile();
  const MtArbiterResult res = g_arbiter.evaluate(pkt, prof);

  if (!res.accepted) {
    g_haptics.trigger(HAPTIC_REJECT);
    g_audio.playEarcon(EARCON_REJECT);
    Serial.printf("[ARBITER] REJECTED reason=%u\n", res.rejectReason);
    return;
  }

  if (res.command == CMD_NEXT) {
    g_aac.stepNext();
    g_lastAutoScanTickMs = nowMs;
    g_haptics.trigger(HAPTIC_TICK);
    g_audio.playEarcon(EARCON_NEXT);
  } else if (res.command == CMD_PREVIOUS) {
    g_aac.stepPrevious();
    g_lastAutoScanTickMs = nowMs;
    g_haptics.trigger(HAPTIC_TICK);
    g_audio.playEarcon(EARCON_PREV);
  } else if (res.command == CMD_SELECT) {
    const char* spokenId = g_aac.selectFocused();
    g_lastAutoScanTickMs = nowMs;
    if (spokenId != nullptr) {
      g_haptics.trigger(HAPTIC_CONFIRM);
      emitSpokenOutput(spokenId);
      Serial.printf("[SPEAK] id=%s text=\"%s\"\n", spokenId, g_aac.statusLine());
    } else {
      g_haptics.trigger(HAPTIC_SELECT);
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
        } else if (strcasecmp(g_serialLine, "THEME") == 0) {
          g_aac.toggleTheme();
          g_audio.playEarcon(EARCON_SELECT);
        } else if (strcasecmp(g_serialLine, "LANG") == 0) {
          g_aac.cycleLocale();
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

  Serial.println("MuscleTalk-AAC v" MT_SPEC_VERSION " Industrial CoreS3 Firmware Ready.");
  Serial.println("Commands: SIM:CLENCH | SIM:LEFT | SIM:RIGHT | SIM:REST | THEME | LANG | LAYOUT | PROFILE | BENCH");
  renderScreen(millis());
}

void loop() {
  M5.update();
  const uint32_t nowMs = millis();
  const MtProfilePreset& prof = g_aac.activeProfile();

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

  pollSerialSim(nowMs);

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
      emitSpokenOutput(spokenId);
    } else {
      g_audio.playEarcon(EARCON_SELECT);
    }
  }
  if (M5.BtnC.pressedFor(700)) {
    g_aac.openSettings();
    g_audio.playEarcon(EARCON_SELECT);
    delay(250);
  } else if (M5.BtnC.wasReleased()) {
    g_aac.openRepair();
    g_audio.playEarcon(EARCON_SELECT);
  }

  const auto touch = M5.Touch.getDetail();
  if (touch.wasPressed() && touch.y < 240) {
    if (g_aac.hasPendingConfirm()) {
      if (touch.y >= 156) {
        if (g_aac.isConfirmAdjusting()) {
          if (touch.x < 84) {
            g_aac.setConfirmMood(
                static_cast<MtVoiceMood>((g_aac.pendingMood() + 1) % MOOD_COUNT),
                g_aac.pendingIntensity());
          } else if (touch.x < 160) {
            g_aac.setConfirmMood(
                g_aac.pendingMood(),
                static_cast<MtVoiceIntensity>((g_aac.pendingIntensity() + 1) % INTENSITY_COUNT));
          } else if (touch.x < 235) {
            // Done: step to Done and select to return focus to Speak
            while (g_aac.confirmAdjustFocus() != 2) g_aac.stepNext();
            g_aac.selectFocused();
          } else {
            g_aac.regenerateConfirmWording();
          }
          g_audio.playEarcon(EARCON_SELECT);
        } else if (touch.x >= 210) {
          while (g_aac.confirmFocusIndex() != 2) g_aac.stepNext();
          g_aac.selectFocused();
          g_audio.playEarcon(EARCON_SELECT);
        } else {
          const bool confirm = (touch.x < 110);
          const char* spokenId = g_aac.confirmModalDirect(confirm);
          if (spokenId) {
            emitSpokenOutput(spokenId);
          } else {
            g_audio.playEarcon(EARCON_UNDO);
          }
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
            MtScanTarget tmpTargets[MtAacStateMachine::MAX_TARGETS];
            const size_t cnt = g_aac.buildTargets(tmpTargets);
            const bool isUndo =
                (r.targetIdx < cnt && tmpTargets[r.targetIdx].kind == TGT_DOCK_UNDO);

            const char* spokenId = g_aac.activateTargetAt(r.targetIdx);
            if (isUndo) {
              g_audio.stopPlayback();
              g_audio.playEarcon(EARCON_UNDO);
            } else if (spokenId) {
              emitSpokenOutput(spokenId);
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
