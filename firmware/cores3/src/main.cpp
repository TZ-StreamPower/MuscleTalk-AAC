#include <M5Unified.h>
#include <Preferences.h>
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

void selectFont(bool primary) {
  g_canvas.setTextSize(1);
  if (g_aac.locale() == LANG_ZH_HANS) {
    if (primary && g_aac.largeText()) g_canvas.setFont(&fonts::efontCN_24);
    else g_canvas.setFont(&fonts::efontCN_16);
  } else if (primary && g_aac.largeText()) {
    g_canvas.setFont(&fonts::Font4);
  } else {
    g_canvas.setFont(&fonts::FreeSansBold9pt7b);
  }
}

// Measure whole UTF-8 glyphs. Prefer word breaks, allowing Chinese to wrap between glyphs.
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
             bool primary = true, bool centered = false) {
  if (!text || !*text || w <= 0 || h <= 0) return;
  selectFont(primary);
  char line[192];
  int rows, lineH;
  float scale = 1;
  do {
    g_canvas.setTextSize(scale);
    lineH = g_canvas.fontHeight();
    rows = 0;
    for (const char* p = text; *p; ++rows) p = nextLine(p, w, line);
    if (rows * lineH <= h || scale <= 0.5f) break;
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

uint32_t readableInk(uint32_t bg) {
  const int lum = (int((bg >> 16) & 255) * 30 + int((bg >> 8) & 255) * 59 + int(bg & 255) * 11) / 100;
  return lum > 140 ? 0x000000 : 0xffffff;
}

// Focus is a high-contrast double ring (black+white) that stays visible on any block colour,
// independent of the colour itself.
uint32_t panel(int x,int y,int w,int h,bool focus,bool system,int32_t block = -1) {
  const auto& t = g_aac.theme();
  uint32_t bg = block >= 0 ? uint32_t(block) : focus ? t.focusBg : system ? t.rowAlt : t.row;
  uint32_t ink = block >= 0 ? readableInk(bg) : focus ? t.focusInk : t.ink;
  g_canvas.fillRoundRect(x,y,w,h,5,bg);
  if (focus) {
    const int strokes = g_aac.boldFocus() ? 4 : 2;
    const uint32_t ring = g_aac.isDarkTheme() ? 0xffffff : 0x000000;
    for (int i=0;i<strokes;++i)
      g_canvas.drawRoundRect(x+i,y+i,w-2*i,h-2*i,5-(i>4?4:i),i%2==0 ? ring : (ring ^ 0xffffff));
    if (strokes == 2) g_canvas.drawRoundRect(x+2,y+2,w-4,h-4,3,ring);
  } else {
    g_canvas.drawRoundRect(x,y,w,h,5,block >= 0 ? ink : t.borderStrong);
  }
  return ink;
}

// 24x24 line pictograms from M5GFX primitives, drawn at (x,y) with size s.
void drawIcon(MtIconId id,int x,int y,int s,uint32_t c) {
  const int u = s/8 ? s/8 : 1, cx = x+s/2, cy = y+s/2, r = s/2-1;
  auto& g = g_canvas;
  auto line = [&](int x1,int y1,int x2,int y2){ g.drawLine(x1,y1,x2,y2,c); g.drawLine(x1+1,y1,x2+1,y2,c); };
  g.setColor(c);
  switch (id) {
    case ICON_SPEECH: g.drawRoundRect(x,y+u,s,s-3*u,u,c); g.fillTriangle(x+u*2,y+s-2*u,x+u*4,y+s-2*u,x+u*2,y+s,c); break;
    case ICON_CUP: g.drawRect(x+u,y+u*2,s-3*u,s-3*u,c); g.drawCircle(x+s-u,cy,u*2,c); line(x,y+s-u,x+s-u*2,y+s-u); break;
    case ICON_MEDICAL: g.fillRect(cx-u,y,u*2+1,s,c); g.fillRect(x,cy-u,s,u*2+1,c); break;
    case ICON_WAVE: for (int i=0;i<3;++i) g.drawArc(cx-u*2,cy,r-i*u*2,r-i*u*2-1,-45,45,c); g.fillCircle(x+u,cy,u,c); break;
    case ICON_COMPASS: g.drawCircle(cx,cy,r,c); g.fillTriangle(cx,y+u*2,cx-u,cy,cx+u,cy,c); g.drawTriangle(cx,y+s-u*2,cx-u,cy,cx+u,cy,c); break;
    case ICON_CLOCK: g.drawCircle(cx,cy,r,c); line(cx,cy,cx,y+u*2); line(cx,cy,cx+u*2,cy); break;
    case ICON_UNDO: g.drawArc(cx,cy+u,r-u,r-u-1,180,360,c); g.fillTriangle(x,cy+u,x+u*3,cy+u,x+u*1,cy-u*2,c); break;
    case ICON_QUESTION: g.drawArc(cx,y+u*3,u*3,u*3-1,180,450,c); line(cx,cy,cx,cy+u); g.fillCircle(cx,y+s-u,u,c); break;
    case ICON_EAR: g.drawArc(cx,cy-u,r-u,r-u-1,150,390,c); g.drawArc(cx,cy-u,u*2,u*2-1,180,360,c); g.fillCircle(cx-u,y+s-u,u,c); break;
    case ICON_CHECK: line(x+u,cy,cx-u,y+s-u*2); line(cx-u,y+s-u*2,x+s-u,y+u*2); break;
    case ICON_STOP: g.fillRect(x+u,y+u,s-2*u,s-2*u,c); break;
    case ICON_REST: g.drawCircle(cx,cy,r,c); line(cx-u*2,cy-u,cx-u*2,cy+u); line(cx+u*2,cy-u,cx+u*2,cy+u); break;
    case ICON_HAND: for (int i=0;i<4;++i) g.drawRect(x+u+i*u*2,y+u*(i%3==1?0:1),u*2-1,u*4,c); g.drawRoundRect(x+u,cy,u*7-1,u*4,u,c); break;
    case ICON_CHAIR: line(x+u*2,y+u,x+u*2,y+s-u); line(x+u*2,cy,x+s-u,cy); line(x+s-u,cy,x+s-u,y+s-u); break;
    case ICON_SENSOR: g.drawRoundRect(x+u,y+u*2,s-2*u,s-u*4,u,c); g.fillCircle(cx,cy,u,c); line(x,y+u,x+u,y+u*2); break;
    case ICON_HEART: g.fillCircle(cx-u*2,cy-u,u*2,c); g.fillCircle(cx+u*2,cy-u,u*2,c); g.fillTriangle(x+u/2,cy,x+s-u/2,cy,cx,y+s-u,c); break;
    case ICON_NOTE: g.drawRect(x+u,y+u,s-2*u,s-2*u,c); for (int i=1;i<4;++i) line(x+u*2,y+u+i*u*2,x+s-u*2,y+u+i*u*2); break;
    case ICON_PLATE: g.drawCircle(cx,cy,r,c); g.drawCircle(cx,cy,r-u*2,c); break;
    case ICON_DOOR: g.drawRect(x+u*2,y+u,s-u*4,s-u,c); g.fillCircle(x+s-u*3,cy,u/2+1,c); break;
    case ICON_SUN: g.drawCircle(cx,cy,u*2,c); for (int i=0;i<8;++i){ float a=i*0.785398f; line(cx+cosf(a)*u*3,cy+sinf(a)*u*3,cx+cosf(a)*r,cy+sinf(a)*r);} break;
    case ICON_GLASSES: g.drawCircle(x+u*2,cy,u*2,c); g.drawCircle(x+s-u*2,cy,u*2,c); line(x+u*4,cy,x+s-u*4,cy); break;
    case ICON_PILL: g.drawRoundRect(x,cy-u*2,s,u*4,u*2,c); line(cx,cy-u*2,cx,cy+u*2); break;
    case ICON_ALERT: g.drawTriangle(cx,y,x,y+s-1,x+s-1,y+s-1,c); line(cx,y+u*3,cx,y+s-u*3); g.fillCircle(cx,y+s-u*2,u/2+1,c); break;
    case ICON_BELL: g.drawArc(cx,cy,r-u,r-u-1,180,360,c); line(x+u,cy,x+u,y+s-u*2); line(x+s-u,cy,x+s-u,y+s-u*2); line(x,y+s-u*2,x+s,y+s-u*2); g.fillCircle(cx,y+s-u,u,c); break;
    case ICON_MUSIC: g.fillCircle(x+u*2,y+s-u*2,u*2,c); g.fillCircle(x+s-u*2,y+s-u*3,u*2,c); line(x+u*4,y+u,x+u*4,y+s-u*2); line(x+s-u*1,y+u,x+s-u*1,y+s-u*3); line(x+u*4,y+u,x+s-u,y+u); break;
    case ICON_STAR: for (int i=0;i<5;++i){ float a=-1.5708f+i*1.2566f, b=a+2.5133f; g.drawLine(cx+cosf(a)*r,cy+sinf(a)*r,cx+cosf(b)*r,cy+sinf(b)*r,c);} break;
    case ICON_BACK: case ICON_PREV: line(x+s-u*2,y+u,x+u*2,cy); line(x+u*2,cy,x+s-u*2,y+s-u); break;
    case ICON_HOME: g.drawTriangle(cx,y+u,x,cy,x+s-1,cy,c); g.drawRect(x+u*2,cy,s-u*4,s/2-u,c); break;
    case ICON_MORE: for (int i=0;i<3;++i) g.fillCircle(x+u*2+i*u*2,cy,u/2+1,c); break;
    case ICON_SPARK: line(cx,y,cx,y+s-1); line(x,cy,x+s-1,cy); line(x+u*2,y+u*2,x+s-u*2,y+s-u*2); line(x+s-u*2,y+u*2,x+u*2,y+s-u*2); break;
    case ICON_SETTINGS: g.drawCircle(cx,cy,r-u,c); g.drawCircle(cx,cy,u*2,c); for (int i=0;i<4;++i){ float a=i*1.5708f; line(cx+cosf(a)*(r-u),cy+sinf(a)*(r-u),cx+cosf(a)*r,cy+sinf(a)*r);} break;
    default: g.drawCircle(cx,cy,r,c); break;
  }
}

void card(const MtScanTarget& item, size_t idx, int x,int y,int w,int h,bool focus) {
  const auto& t = g_aac.theme();
  bool system = item.kind == TGT_SETTINGS_OPEN || item.kind == TGT_SETTINGS_GROUP || item.kind == TGT_SETTING_ACTION;
  int category = -1;
  switch (item.kind) {
    case TGT_L1_ITEM: category = item.refIndex; break;
    case TGT_L2_ITEM: category = MT_L2_SUBCATEGORIES[item.refIndex].l1Index; break;
    case TGT_L3_ITEM: category = MT_L3_PHRASES[item.refIndex].l1Index; break;
    default: break;
  }
  int32_t block = -1;
  if (category >= 0 && g_aac.categoryColors() && g_aac.appearance() != MONOCHROME)
    block = int32_t(g_aac.categoryColor(category));
  uint32_t ink = panel(x,y,w,h,focus,system,block);
  int left = x + 8;
  if (g_aac.pictograms() && h >= 60) {
    const int s = h >= 100 ? 40 : 28;
    drawIcon(item.icon,left+2,y+(h-s)/2,s,ink);
    left += s + 8;
  }
  int width = x+w-left-8;
  const char* detail = item.valueBadge;
  if (!detail && (item.kind == TGT_L4_CANDIDATE || (g_aac.activeLayout() == LAYOUT_CAROUSEL && !system)))
    detail = item.sublabel;
  if (detail) {
    int split = h >= 100 ? 45 : h / 2;
    textBox(item.label,left,y+4,width,split-4,ink);
    textBox(detail,left,y+split,width,h-split-4,focus || block >= 0 ? ink : t.inkSecondary,false);
  } else {
    textBox(item.label,left,y+5,width,h-10,ink);
  }
  hit(x,y,w,h,TOUCH_TARGET,idx);
}

void navButton(int x,int y,int w,int h,const char* label,TouchActionKind kind,size_t idx) {
  auto ink = panel(x,y,w,h,false,true);
  textBox(label,x+4,y+4,w-8,h-8,ink,true,true);
  hit(x,y,w,h,kind,idx);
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
    int x = i*320/count+2, w = 320/count-4;
    bool focus = i == (adjust ? g_aac.confirmAdjustFocus() : g_aac.confirmFocusIndex());
    auto ink = panel(x,178,w,59,focus,true);
    textBox(adjust ? editing[i] : normal[i],x+5,182,w-10,51,ink,true,true);
    hit(x,178,w,59,TOUCH_CONFIRM,i);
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
    const char* mode = prof.controlMode == MODE_BINARY_SCAN ? "SCAN" : prof.controlMode == MODE_TWO_COMMAND ? "2CMD" : "DIR";
    const char* link = g_aac.isPausedDisconnected() ? "PAUSED" : g_ble.isLinkActive() ? "BLE" : "SIM";
    char status[24];
    snprintf(status,sizeof(status),"%s %s",mode,link);
    textBox(g_aac.screenTitle(),6,0,202,32,t.ink);
    textBox(status,210,0,105,32,t.inkSecondary,false,true);
    if (!g_aac.reducedMotion() && prof.controlMode == MODE_BINARY_SCAN && !g_aac.isPausedDisconnected()) {
      unsigned width = (nowMs-g_lastAutoScanTickMs)*320UL / (prof.scanIntervalMs ? prof.scanIntervalMs : 1800);
      g_canvas.fillRect(0,31,width > 320 ? 320 : width,2,t.focusBorder);
    }

    MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
    const size_t count = g_aac.buildTargets(targets);
    size_t cards = 0;
    while (cards < count && !targets[cards].isDock) ++cards;
    size_t focus = g_aac.focusIndex() % (count ? count : 1);
    if (focus < cards) g_lastCardOrdinal = focus;
    size_t current = cards ? g_lastCardOrdinal % cards : 0;
    MtUiLayout layout = g_aac.screen() == SCR_SETTINGS ? LAYOUT_INDUSTRIAL_LIST : g_aac.activeLayout();
    if (cards && layout == LAYOUT_CAROUSEL) {
      navButton(3,36,48,144,"<",TOUCH_STEP_PREV,0);
      card(targets[current],current,55,36,210,144,current==focus);
      navButton(269,36,48,144,">",TOUCH_STEP_NEXT,0);
    } else if (layout == LAYOUT_GRID_2X2) {
      for (size_t i=0;i<cards;++i)
        card(targets[i],i,4+(i%2)*158,35+(i/2)*76,154,72,focus==i);
    } else {
      size_t start = current - current%2;
      int w = cards > 2 ? 259 : 312;
      for (size_t i=start;i<cards && i<start+2;++i)
        card(targets[i],i,4,35+(i-start)*76,w,72,focus==i);
      if (cards > 2) {
        navButton(268,35,48,72,"<",TOUCH_FOCUS,start ? start-2 : (cards-1)/2*2);
        navButton(268,111,48,72,">",TOUCH_FOCUS,start+2 < cards ? start+2 : 0);
      }
    }
    const size_t dock = count-cards;
    for (size_t i=0;i<dock;++i) {
      size_t idx = cards+i;
      int x = i*320/dock+2, w = (i+1)*320/dock-x-2;
      auto ink = panel(x,188,w,50,idx==focus,true);
      textBox(targets[idx].label,x+3,192,w-6,42,ink,false,true);
      hit(x,188,w,50,TOUCH_TARGET,idx);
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
    g_aac.restoreSettings(g_preferences.getULong64("ui", 0));
    g_aac.setSettingsListener([](uint64_t packed) {
      if (g_preferences.putULong64("ui", packed) != sizeof(uint64_t))
        Serial.println("[SETTINGS] Could not save preferences");
    });
  }
  g_audio.begin(muted);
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

  renderScreen(nowMs);
  delay(20);
}
