#include <M5Unified.h>
#include <Preferences.h>
#include "shared_aac_data.h"
#include "aac_state_machine.h"
#include "input_arbiter.h"
#include "ble_input_adapter.h"
#include "offline_audio.h"
#include "haptic_adapter.h"
#include "l4_audio_bridge.h"
#include "cores3_icons.h"

namespace {
M5Canvas g_canvas(&M5.Display);
MtAacStateMachine g_aac;
MtInputArbiter g_arbiter;
MtBleInputAdapter g_ble;
MtOfflineAudio g_audio;
Preferences g_preferences;
MtHapticAdapter g_haptics;

enum TouchActionKind : uint8_t {
  TOUCH_TARGET = 0,
  TOUCH_STEP_PREV = 1,
  TOUCH_STEP_NEXT = 2,
  TOUCH_FOCUS,
  TOUCH_CONFIRM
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

const char* localized(const char* en, const char* zh) {
  return g_aac.locale() == LANG_ZH_HANS ? zh : en;
}

// ---- Approved v0.5.4 visual language (colour-blocked tiles, pictograms, dual-ring focus) ----
uint32_t mix(uint32_t a, uint32_t b, int pctB) {
  auto ch = [&](int sh) { return ((int((a >> sh) & 255) * (100 - pctB) + int((b >> sh) & 255) * pctB) / 100) & 255; };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
int lum(uint32_t c) { return (int((c >> 16) & 255) * 30 + int((c >> 8) & 255) * 59 + int(c & 255) * 11) / 100; }

struct Tile { uint32_t bg, ink, sub, well, border; };

Tile tileOf(uint32_t bg) {
  const uint32_t ink = lum(bg) >= 100 ? 0x120F0C : 0xFAF8F3;
  return {bg, ink, mix(bg, ink, 78), mix(bg, ink, 13), mix(bg, ink, 22)};
}

Tile neutralTile() {
  const auto& t = g_aac.theme();
  if (g_aac.appearance() == DARK) return tileOf(0x22262E);
  if (g_aac.appearance() == LIGHT) return tileOf(0xF6F3EB);
  Tile n = {t.row, t.ink, t.inkSecondary, mix(t.row, t.ink, 13), t.borderStrong};
  return n;
}

Tile tileFor(const MtScanTarget& item) {
  int block = -1;
  switch (item.kind) {
    case TGT_L1_ITEM: block = item.refIndex; break;
    case TGT_L2_ITEM: block = MT_L2_SUBCATEGORIES[item.refIndex].l1Index; break;
    case TGT_L3_ITEM: block = MT_L3_PHRASES[item.refIndex].l1Index; break;
    case TGT_SETTINGS_OPEN: case TGT_SETTINGS_GROUP: case TGT_SETTING_ACTION: case TGT_FAVOURITES_HUB: break;
    default:
      if (!item.isDock) block = item.accent == ACCENT_TERRACOTTA ? 0 : item.accent == ACCENT_MUTED_BLUE ? 1 : item.accent == ACCENT_SAGE ? 2 : -1;
  }
  const auto appear = g_aac.appearance();
  if (block < 0 || !g_aac.categoryColors() || appear == MONOCHROME || appear == HIGH_CONTRAST) return neutralTile();
  return tileOf(g_aac.categoryColor(block));
}

void selectFont(bool primary, bool hero = false) {
  g_canvas.setTextSize(1);
  if (g_aac.locale() == LANG_ZH_HANS) g_canvas.setFont(primary && g_aac.largeText() ? &fonts::efontCN_24 : &fonts::efontCN_16);
  else if (primary && hero && g_aac.largeText()) g_canvas.setFont(&fonts::FreeSansBold18pt7b);
  else if (primary) g_canvas.setFont(g_aac.largeText() ? &fonts::FreeSansBold12pt7b : &fonts::FreeSansBold9pt7b);
  else g_canvas.setFont(g_aac.largeText() ? &fonts::FreeSansBold9pt7b : &fonts::FreeSans9pt7b);
}

const char* nextLine(const char* src, int width, char (&line)[192]) {
  size_t len = 0, space = 0;
  while (src[len] && len + 4 < sizeof(line)) {
    size_t end = len + 1;
    while ((static_cast<unsigned char>(src[end]) & 0xc0) == 0x80) ++end;
    memcpy(line + len, src + len, end - len);
    line[end] = 0;
    if (len && g_canvas.textWidth(line) > width) break;
    if (src[len] == ' ') space = len;
    len = end;
  }
  if (src[len] && src[len] != ' ' && space) len = space;
  line[len] = 0;
  src += len;
  while (*src == ' ') ++src;
  return src;
}

void textBox(const char* text, int x, int y, int w, int h, uint32_t ink,
             bool primary = true, bool centered = false, bool shrink = true, bool hero = false) {
  if (!text || !*text || w <= 0 || h <= 0) return;
  selectFont(primary, hero);
  char line[192];
  int rows, lineH;
  float scale = 1;
  do {
    g_canvas.setTextSize(scale);
    lineH = g_canvas.fontHeight();
    rows = 0;
    for (const char* p = text; *p; ++rows) p = nextLine(p, w, line);
    if (rows * lineH <= h || scale <= 0.5f || !shrink) break;
    scale -= 0.1f;
  } while (true);
  g_canvas.setClipRect(x,y,w,h);
  g_canvas.setTextColor(ink);
  g_canvas.setTextDatum(centered ? middle_center : middle_left);
  int cy = y + (h - rows * lineH + lineH) / 2;
  for (const char* p = text; *p; cy += lineH) {
    p = nextLine(p,w,line);
    g_canvas.drawString(line, centered ? x + w / 2 : x, cy);
  }
  g_canvas.clearClipRect();
  g_canvas.setTextSize(1);
}

void hit(int x,int y,int w,int h,TouchActionKind kind,size_t idx) {
  g_touchRects[g_touchRectCount++] = {int16_t(x),int16_t(y),int16_t(w),int16_t(h),kind,uint8_t(idx)};
}

// Anti-aliased line pictogram (alpha mask rasterised from the approved LineIcon SVGs).
void drawIcon(MtIconId id,int x,int y,int s,uint32_t bg,uint32_t fg) {
  const uint8_t* m = s <= 16 ? MtIcons::MASK16[id % 32] : s <= 24 ? MtIcons::MASK24[id % 32] : MtIcons::MASK32[id % 32];
  const int n = s <= 16 ? 16 : s <= 24 ? 24 : 32;
  for (int py = 0; py < n; ++py)
    for (int px = 0; px < n; ++px) {
      const int a = m[py * n + px];
      if (a > 10) g_canvas.drawPixel(x + px, y + py, a > 245 ? fg : mix(bg, fg, a * 100 / 255));
    }
}

// Focus: outer high-contrast halo + inner contrast ring, independent of tile colour.
void focusRing(int x,int y,int w,int h,int r) {
  const bool hc = g_aac.appearance() == HIGH_CONTRAST;
  const bool light = g_aac.appearance() == LIGHT;
  const uint32_t outer = hc ? 0xFFD60A : light ? 0x141210 : 0xFFF8E7;
  const uint32_t inner = hc ? 0x000000 : light ? 0xFFFFFF : 0x101113;
  const int o = g_aac.boldFocus() ? 3 : 2;
  for (int i=1;i<=o;++i) g_canvas.drawRoundRect(x-i,y-i,w+2*i,h+2*i,r+i,outer);
  g_canvas.drawRoundRect(x,y,w,h,r,inner);
  g_canvas.drawRoundRect(x+1,y+1,w-2,h-2,r>1?r-1:r,inner);
}

void tileBase(const Tile& t,int x,int y,int w,int h,int r,bool focus) {
  g_canvas.fillRoundRect(x,y,w,h,r,t.bg);
  g_canvas.drawRoundRect(x,y,w,h,r,t.border);
  if (focus) focusRing(x,y,w,h,r);
}

// Generic panel for confirmation / paging buttons.
uint32_t panel(int x,int y,int w,int h,bool focus,bool) {
  const auto& t = g_aac.theme();
  g_canvas.fillRoundRect(x,y,w,h,6,focus ? t.focusBg : t.row);
  g_canvas.drawRoundRect(x,y,w,h,6,t.borderStrong);
  if (focus) focusRing(x,y,w,h,6);
  return focus ? t.focusInk : t.ink;
}

void chevron(int x,int cy,uint32_t c,bool left = false) {
  const int a = left ? x + 6 : x, b = left ? x : x + 6;
  for (int i=0;i<2;++i) { g_canvas.drawLine(a+i,cy-6,b+i,cy,c); g_canvas.drawLine(b+i,cy,a+i,cy+6,c); }
}

int pill(const char* text,int rightX,int cy,uint32_t bg,uint32_t fg) {
  g_canvas.setFont(&fonts::Font2); g_canvas.setTextSize(1);
  const int w = g_canvas.textWidth(text) + 10, x = rightX - w;
  g_canvas.fillRoundRect(x,cy-8,w,16,8,bg);
  g_canvas.setTextColor(fg); g_canvas.setTextDatum(middle_center);
  g_canvas.drawString(text,x+w/2,cy+1);
  return x;
}

bool wantsSub(const MtScanTarget& i) {
  return !g_aac.largeText() && i.sublabel && i.sublabel[0] && !i.valueBadge && strcmp(i.sublabel,i.label) != 0 &&
         i.kind != TGT_L1_ITEM && i.kind != TGT_L2_ITEM;
}

void listRow(const MtScanTarget& item,size_t idx,int x,int y,int w,int h,bool focus) {
  const Tile t = tileFor(item);
  tileBase(t,x,y,w,h,8,focus);
  int left = x + 8, right = x + w - 10;
  if (g_aac.pictograms()) {
    const int well = g_aac.largeText() ? 32 : 28, icon = g_aac.largeText() ? 24 : 16;
    g_canvas.fillRoundRect(left,y+(h-well)/2,well,well,7,t.well);
    drawIcon(item.icon,left+(well-icon)/2,y+(h-icon)/2,icon,t.well,t.ink);
    left += well + 8;
  } else left += 2;
  if (item.valueBadge) {
    right = pill(item.valueBadge,right,y+h/2,t.well,t.ink) - 6;
  } else if (item.kind == TGT_L1_ITEM || item.kind == TGT_L2_ITEM || item.kind == TGT_SETTINGS_GROUP) {
    chevron(right-8,y+h/2,t.ink); right -= 14;
  }
  if (wantsSub(item)) {
    textBox(item.label,left,y+2,right-left,h/2,t.ink);
    textBox(item.sublabel,left,y+h/2-1,right-left,h/2-1,t.sub,false);
  } else {
    textBox(item.label,left,y+1,right-left,h-2,t.ink);
  }
  hit(x,y,w,h,TOUCH_TARGET,idx);
}

void gridCard(const MtScanTarget& item,size_t idx,int x,int y,int w,int h,bool focus) {
  const Tile t = tileFor(item);
  tileBase(t,x,y,w,h,10,focus);
  int top = y + 6;
  if (item.valueBadge) {
    g_canvas.setFont(&fonts::Font2);
    pill(item.valueBadge,x+w-5,y+13,t.well,t.ink);
  }
  if (g_aac.pictograms()) { drawIcon(item.icon,x+(w-32)/2,top,32,t.bg,t.ink); top += 36; }
  textBox(item.label,x+6,top,w-12,y+h-top-4,t.ink,true,true);
  hit(x,y,w,h,TOUCH_TARGET,idx);
}

void peekCard(const MtScanTarget& item,int x,int y,int w,int h,bool next) {
  const Tile t = tileOf(mix(tileFor(item).bg,g_aac.theme().canvas,10));
  tileBase(t,x,y,w,h,10,false);
  chevron(x+w/2-3,y+14,t.ink,!next);
  int top = y + 28;
  if (g_aac.pictograms()) { drawIcon(item.icon,x+(w-24)/2,top,24,t.bg,t.ink); top += 28; }
  textBox(item.label,x+2,top,w-4,y+h-top-4,t.ink,false,true);
  hit(x,y,w,h,next ? TOUCH_STEP_NEXT : TOUCH_STEP_PREV,0);
}

void heroCard(const MtScanTarget& item,size_t idx,size_t ordinal,size_t total,int x,int y,int w,int h,bool focus) {
  const Tile t = tileFor(item);
  tileBase(t,x,y,w,h,12,focus);
  char pos[16];
  snprintf(pos,sizeof(pos),"%u/%u",unsigned(ordinal+1),unsigned(total));
  g_canvas.setFont(&fonts::Font2); g_canvas.setTextColor(t.sub); g_canvas.setTextSize(1);
  g_canvas.setTextDatum(middle_left);
  g_canvas.drawString(item.levelTag ? item.levelTag : "AAC",x+10,y+12);
  g_canvas.setTextDatum(middle_right);
  g_canvas.drawString(pos,x+w-10,y+12);
  int tx = x + 10;
  const int mid = y + 24, mh = 96;
  if (g_aac.pictograms()) {
    g_canvas.fillRoundRect(tx,mid+(mh-48)/2,48,48,11,t.well);
    drawIcon(item.icon,tx+8,mid+(mh-48)/2+8,32,t.well,t.ink);
    tx += 56;
  }
  textBox(item.label,tx,mid,x+w-10-tx,mh,t.ink,true,false,true,true);
  const char* sub = item.valueBadge ? item.valueBadge : item.speech ? item.speech : item.sublabel;
  textBox(sub,x+10,y+h-82,w-20,76,t.sub,true);
  hit(x,y,w,h,TOUCH_TARGET,idx);
}

void drawConfirmation() {
  const auto& t = g_aac.theme();
  const bool adjust = g_aac.isConfirmAdjusting();
  const bool reconfirm = g_aac.isReconfirmRequired();
  const char* title = reconfirm ? localized("Review wording","再次确认") :
      g_aac.isResearchMode() ? localized("Research confirmation","研究模式确认") : localized("Confirm phrase","确认表达");
  textBox(title,8,2,304,30,t.ink);
  char info[96];
  snprintf(info,sizeof(info),"%s / %s",g_aac.moodLabel(g_aac.pendingMood()),g_aac.intensityLabel(g_aac.pendingIntensity()));
  textBox(info,10,34,300,23,t.inkSecondary,false);
  textBox(g_aac.pendingConfirmSpeech(),10,60,300,110,t.ink);
  const char* normal[] = {reconfirm ? localized("Reconfirm","再次确认") : localized("Confirm","确认"),
                          localized("Cancel","取消"),localized("Mood","语气")};
  const char* editing[] = {g_aac.moodLabel(g_aac.pendingMood()),g_aac.intensityLabel(g_aac.pendingIntensity()),
                           localized("Done","完成"),localized("Reword","改写")};
  const int count = adjust ? 4 : 3;
  for (int i=0;i<count;++i) {
    int x = i*320/count+3, w = 320/count-6;
    bool focus = i == (adjust ? g_aac.confirmAdjustFocus() : g_aac.confirmFocusIndex());
    auto ink = panel(x,180,w,56,focus,true);
    textBox(adjust ? editing[i] : normal[i],x+5,184,w-10,48,ink,true,true);
    hit(x,180,w,56,TOUCH_CONFIRM,i);
  }
}

void renderScreen(uint32_t nowMs) {
  const auto& t = g_aac.theme();
  g_canvas.fillSprite(t.canvas);
  g_touchRectCount = 0;
  if (g_aac.hasPendingConfirm()) {
    drawConfirmation();
  } else {
    const auto& prof = g_aac.activeProfile();
    MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
    const size_t count = g_aac.buildTargets(targets);
    const size_t cards = count;  // Actions are carousel cards; there is no dock

    size_t focus = g_aac.focusIndex() % (count ? count : 1);
    if (focus < cards) g_lastCardOrdinal = focus;
    size_t current = cards ? g_lastCardOrdinal % cards : 0;

    // Header (26px): prompt glyph, title, ordinal, mode + honest link pills
    g_canvas.fillRect(0,0,320,26,t.surface);
    g_canvas.drawFastHLine(0,25,320,t.border);
    const char* mode = prof.controlMode == MODE_BINARY_SCAN ? "SCAN" : prof.controlMode == MODE_TWO_COMMAND ? "2CMD" : "DIR";
    const bool paused = g_aac.isPausedDisconnected(), ble = g_ble.isLinkActive();
    const bool light = g_aac.appearance() == LIGHT;
    const char* link = paused ? "PAUSED" : ble ? "BLE" : "SIM";
    int rx = 316;
    rx = pill(link,rx,13,paused ? (light ? 0xF6E2DA : 0x331710) : ble ? (light ? 0xDFECE5 : 0x102B20) : (light ? 0xE6E1D6 : 0x20232A),
              paused ? (light ? 0xD94A1E : 0xE55B30) : ble ? (light ? 0x116244 : 0x23B574) : t.inkSecondary) - 4;
    rx = pill(mode,rx,13,light ? 0xE1EBF2 : 0x142633,light ? 0x346B8E : 0x5E97BC) - 5;
    if (cards) {
      char pos[12]; snprintf(pos,sizeof(pos),"%u/%u",unsigned(current+1),unsigned(cards));
      g_canvas.setFont(&fonts::Font2); g_canvas.setTextColor(t.inkMuted); g_canvas.setTextDatum(middle_right);
      g_canvas.drawString(pos,rx,14); rx -= g_canvas.textWidth(pos) + 5;
    }
    g_canvas.setFont(&fonts::Font2); g_canvas.setTextColor(t.focusBorder); g_canvas.setTextDatum(middle_left);
    g_canvas.drawString(">_",6,14);
    textBox(g_aac.screenTitle(),26,0,rx-28,26,t.ink,false);
    if (!g_aac.reducedMotion() && prof.controlMode == MODE_BINARY_SCAN && !paused) {
      unsigned width = (nowMs-g_lastAutoScanTickMs)*320UL / (prof.scanIntervalMs ? prof.scanIntervalMs : 1800);
      g_canvas.fillRect(0,24,width > 320 ? 320 : width,2,t.focusBorder);
    }

    // Stage (180px)
    const MtUiLayout layout = g_aac.activeLayout();
    if (cards && layout == LAYOUT_CAROUSEL) {
      const size_t prev = (current + cards - 1) % cards, next = (current + 1) % cards;
      peekCard(targets[prev],8,58,56,150,false);
      heroCard(targets[current],current,current,cards,71,31,178,204,current==focus);
      peekCard(targets[next],256,58,56,150,true);
    } else if (cards && layout == LAYOUT_GRID_2X2) {
      const size_t gs = current / 4 * 4;
      for (size_t i=gs;i<cards && i<gs+4;++i)
        gridCard(targets[i],i,8+((i-gs)%2)*155,30+((i-gs)/2)*105,149,99,focus==i);
    } else if (cards) {
      size_t start = cards > 4 ? (current > 0 ? current - 1 : 0) : 0;
      if (cards > 4 && start > cards - 4) start = cards - 4;
      const int w = cards > 4 ? 270 : 304;
      for (size_t i=start;i<cards && i<start+4;++i)
        listRow(targets[i],i,8,30+int(i-start)*52,w,48,focus==i);
      if (cards > 4) {  // touch scrolling (scan/button focus follows automatically)
        const Tile n = neutralTile();
        for (int d=0;d<2;++d) {
          const int by = d ? 134 : 30;
          tileBase(n,282,by,30,d ? 100 : 98,8,false);
          const int cy = by + (d ? 50 : 49);
          for (int i=0;i<2;++i) {
            g_canvas.drawLine(291+i,cy+(d?-3:3),297+i,cy+(d?3:-3),n.ink);
            g_canvas.drawLine(297+i,cy+(d?3:-3),303+i,cy+(d?-3:3),n.ink);
          }
          hit(282,by,30,d?100:98,TOUCH_FOCUS,d ? (current+4 < cards ? current+4 : 0) : (current >= 4 ? current-4 : (cards-1)/4*4));
        }
      }
    }

  }
  if (g_aac.isPausedDisconnected()) {
    g_canvas.fillRoundRect(6,66,308,98,6,t.surface);
    g_canvas.drawRoundRect(6,66,308,98,6,t.ink);
    textBox(localized("Disconnected","连接已断开"),12,70,296,38,t.ink,true,true);
    textBox(localized("Scanning paused. Reconnect and send REST.","扫描已暂停。重新连接并发送 REST。"),14,108,292,52,t.inkSecondary,false,true);
  }
  g_canvas.pushSprite(0,0);
}

void emitSpokenOutput(const char* spokenId) {
  if (g_aac.silentMode()) return;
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
  } else if (res.command == CMD_BACK) {
    g_aac.goBack();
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
        MtInputPacket pkt{};
        if (MtBleInputAdapter::parsePayload(reinterpret_cast<const uint8_t*>(g_serialLine),
                                            g_serialLen, nowMs, SRC_SERIAL_SIM, pkt)) {
          dispatchPacket(pkt, nowMs);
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

  const bool prefsReady = g_preferences.begin("muscletalk", false);
  const bool muted = !prefsReady || g_preferences.getBool("silent", true);
  g_aac.initializeSilentMode(muted, [](bool enabled) {
    g_audio.setMuted(enabled);
    if (g_preferences.putBool("silent", enabled) != 1) {
      Serial.println("[SETTINGS] Could not save Silent Mode");
    }
  });
  if (prefsReady) {
    // Migration: layouts persisted before Single was removed (or unknown formats) fall back to List.
    g_aac.restoreSettings(g_preferences.getULong64("ui2", 0));
    g_aac.setSettingsListener([](uint64_t packed) {
      if (g_preferences.putULong64("ui2", packed) != sizeof(uint64_t))
        Serial.println("[SETTINGS] Could not save preferences");
    });
  }
  g_audio.begin(muted);
  g_audio.setVolumeLevel(g_aac.volumeLevel());
  g_aac.setStorageStatus((g_audio.sdMounted() ? 1 : 0) | (g_audio.littleFsMounted() ? 2 : 0) | (g_audio.sdVoicePackPresent() ? 4 : 0));
  Serial.printf("[VOICE] SD=%d pack=%d LittleFS=%d en=%s zh=%s vol=%u\n", g_audio.sdMounted(), g_audio.sdVoicePackPresent(), g_audio.littleFsMounted(),
                MtAacStateMachine::voiceSlug(g_aac.voiceForLocale(LANG_EN)), MtAacStateMachine::voiceSlug(g_aac.voiceForLocale(LANG_ZH_HANS)), unsigned(g_aac.volumeLevel()));
  g_ble.begin();
  g_lastAutoScanTickMs = millis();

  Serial.println("MuscleTalk-AAC v" MT_SPEC_VERSION " Industrial CoreS3 Firmware Ready.");
  Serial.printf("[SETTINGS] Silent Mode %s\n", muted ? "ON" : "OFF");
  Serial.println("Commands: SIM:CLENCH | SIM:LEFT | SIM:RIGHT | SIM:REST");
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
  if (touch.wasPressed() && !g_aac.isPausedDisconnected()) {
    for (size_t i = 0; i < g_touchRectCount; ++i) {
      const TouchRect& r = g_touchRects[i];
      if (touch.x < r.x || touch.x >= r.x+r.w || touch.y < r.y || touch.y >= r.y+r.h) continue;
      const char* spokenId = nullptr;
      MtEarcon feedback = EARCON_SELECT;
      if (r.kind == TOUCH_CONFIRM && g_aac.hasPendingConfirm()) {
        const bool adjusting = g_aac.isConfirmAdjusting();
        while ((adjusting ? g_aac.confirmAdjustFocus() : g_aac.confirmFocusIndex()) != r.targetIdx)
          g_aac.stepNext();
        spokenId = g_aac.selectFocused();
        if (!adjusting && r.targetIdx == 1) feedback = EARCON_UNDO;
      } else if (g_aac.hasPendingConfirm() || r.kind == TOUCH_CONFIRM) {
        break;
      } else if (r.kind == TOUCH_FOCUS) {
        g_aac.focusTargetAt(r.targetIdx);
      } else if (r.kind == TOUCH_STEP_PREV) {
        g_aac.stepPrevious();
        feedback = EARCON_PREV;
      } else if (r.kind == TOUCH_STEP_NEXT) {
        g_aac.stepNext();
        feedback = EARCON_NEXT;
      } else {
        MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
        const size_t count = g_aac.buildTargets(targets);
        if (r.targetIdx < count && targets[r.targetIdx].kind == TGT_DOCK_UNDO) {
          g_audio.stopPlayback();
          feedback = EARCON_UNDO;
        }
        spokenId = g_aac.activateTargetAt(r.targetIdx);
      }
      if (spokenId) emitSpokenOutput(spokenId);
      else g_audio.playEarcon(feedback);
      g_lastAutoScanTickMs = nowMs;
      break;
    }
  }

  if (prof.controlMode == MODE_BINARY_SCAN && !g_aac.isPausedDisconnected()) {
    if ((nowMs - g_lastAutoScanTickMs) >= prof.scanIntervalMs) {
      g_lastAutoScanTickMs = nowMs;
      g_aac.stepNext();
      g_audio.playEarcon(EARCON_NEXT);
    }
  }

  MtLangLocale auditionLoc;
  if (g_aac.takeAuditionRequest(auditionLoc)) {
    const MtVoiceId v = g_aac.voiceForLocale(auditionLoc);
    if (!g_aac.silentMode()) {
      const bool ok = g_audio.audition(auditionLoc, v);
      Serial.printf("[AUDITION] %s %s %s\n", MtAacStateMachine::voiceSlug(v), auditionLoc == LANG_ZH_HANS ? "zh-Hans" : "en", ok ? "ok" : "MISSING");
    }
  }
  if (g_aac.volumeLevel() != g_audio.volumeLevel()) g_audio.setVolumeLevel(g_aac.volumeLevel());
  static uint32_t lastStatusMs = 0;
  static uint8_t lastBright = 255;
  if (nowMs - lastStatusMs > 2000 || lastStatusMs == 0) {
    lastStatusMs = nowMs;
    const int32_t lvl = M5.Power.getBatteryLevel();
    g_aac.setDeviceStatus(lvl < 0 ? 255 : uint8_t(lvl > 100 ? 100 : lvl), g_aac.isPausedDisconnected() ? 2 : g_ble.isLinkActive() ? 1 : 0);
  }
  if (g_aac.brightnessLevel() != lastBright) {
    lastBright = g_aac.brightnessLevel();
    M5.Display.setBrightness(MtAacStateMachine::brightnessValue(lastBright));
  }
  renderScreen(nowMs);
  delay(20);
}
