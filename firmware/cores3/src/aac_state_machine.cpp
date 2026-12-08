#include "aac_state_machine.h"
#include <ctype.h>
#include <stdio.h>
#include <string.h>

namespace {
const char* pick(MtLangLocale loc, const char* en, const char* zh) {
  return (loc == LANG_ZH_HANS && zh && zh[0] != '\0') ? zh : en;
}

bool strContainsIgnoreCase(const char* haystack, const char* needle) {
  if (!haystack || !needle || needle[0] == '\0') return false;
  const size_t nLen = strlen(needle);
  for (size_t i = 0; haystack[i] != '\0'; ++i) {
    size_t j = 0;
    while (j < nLen && haystack[i + j] != '\0' &&
           tolower(static_cast<unsigned char>(haystack[i + j])) ==
               tolower(static_cast<unsigned char>(needle[j]))) {
      ++j;
    }
    if (j == nLen) return true;
  }
  return false;
}

bool isExplicitRefusalText(const char* text) {
  if (!text) return false;
  return strContainsIgnoreCase(text, "no,") ||
         strContainsIgnoreCase(text, "rather not") ||
         strContainsIgnoreCase(text, "do not") ||
         strContainsIgnoreCase(text, "don't") ||
         strContainsIgnoreCase(text, "stop") ||
         strstr(text, "不要") != nullptr ||
         strstr(text, "不想") != nullptr ||
         strstr(text, "不希望") != nullptr;
}

bool isAffirmativeText(const char* text) {
  if (!text) return false;
  return strContainsIgnoreCase(text, "yes") ||
         strContainsIgnoreCase(text, "definitely") ||
         strContainsIgnoreCase(text, "agree") ||
         strContainsIgnoreCase(text, "sounds good") ||
         strstr(text, "是的") != nullptr ||
         strstr(text, "同意") != nullptr ||
         strstr(text, "好的") != nullptr;
}

bool isDistressText(const char* text) {
  if (!text) return false;
  return strContainsIgnoreCase(text, "pain") ||
         strContainsIgnoreCase(text, "hurt") ||
         strContainsIgnoreCase(text, "emergency") ||
         strContainsIgnoreCase(text, "breath") ||
         strstr(text, "疼") != nullptr ||
         strstr(text, "痛") != nullptr ||
         strstr(text, "紧急") != nullptr;
}

void stripTrailingPunct(char* buf) {
  size_t len = strlen(buf);
  while (len > 0) {
    const unsigned char c = static_cast<unsigned char>(buf[len - 1]);
    if (c == '.' || c == '!' || c == '?' || c == ' ') {
      buf[--len] = '\0';
    } else if (len >= 3 &&
               static_cast<unsigned char>(buf[len - 3]) == 0xE3 &&
               static_cast<unsigned char>(buf[len - 2]) == 0x80 &&
               static_cast<unsigned char>(buf[len - 1]) == 0x82) {
      len -= 3;
      buf[len] = '\0';
    } else if (len >= 3 &&
               static_cast<unsigned char>(buf[len - 3]) == 0xEF &&
               static_cast<unsigned char>(buf[len - 2]) == 0xBC &&
               (static_cast<unsigned char>(buf[len - 1]) == 0x81 ||
                static_cast<unsigned char>(buf[len - 1]) == 0x9F)) {
      len -= 3;
      buf[len] = '\0';
    } else {
      break;
    }
  }
}

void formatLowerFirstEn(char* dst, size_t dstCap, const char* src) {
  if (!src || dstCap == 0) return;
  if (src[0] == 'I' && (src[1] == ' ' || src[1] == '\'' || src[1] == '\0')) {
    snprintf(dst, dstCap, "%s", src);
  } else if (src[0] != '\0') {
    snprintf(dst, dstCap, "%c%s",
             static_cast<char>(tolower(static_cast<unsigned char>(src[0]))),
             src + 1);
  } else {
    dst[0] = '\0';
  }
}
}  // namespace

MtAacStateMachine::MtAacStateMachine()
    : profileIndex_(2 < MT_PROFILE_COUNT ? 2 : 0),
      layoutOverride_(LAYOUT_INDUSTRIAL_LIST),
      darkTheme_(true),
      locale_(LANG_EN),
      researchMode_(false),
      defaultMood_(MOOD_NEUTRAL),
      defaultIntensity_(INTENSITY_NORMAL),
      resetMoodAfterSpeech_(true),
      sessionMood_(MOOD_NEUTRAL),
      sessionIntensity_(INTENSITY_NORMAL),
      hasSessionVoice_(false),
      lastSpokenMood_(MOOD_NEUTRAL),
      lastSpokenIntensity_(INTENSITY_NORMAL),
      enVoiceId_(VOICE_WILLOW),
      zhVoiceId_(VOICE_WILLOW),
      screen_(SCR_L1_CATEGORIES),
      returnScreen_(SCR_L1_CATEGORIES),
      activeL1Idx_(0),
      activeL2Idx_(0),
      pageIndex_(0),
      focusIndex_(0),
      activePhraseIdx_(0),
      l4Mode_(L4_REPHRASE),
      l4FragIndices_{0, 0},
      l4FragCount_(0),
      confirmPending_(false),
      confirmFocusIndex_(0),
      confirmAdjusting_(false),
      confirmAdjustFocus_(0),
      confirmRegenIndex_(0),
      reconfirmRequired_(false),
      pendingMood_(MOOD_NEUTRAL),
      pendingIntensity_(INTENSITY_NORMAL),
      pendingId_(nullptr),
      pendingLabel_(nullptr),
      pendingSpeech_(nullptr),
      pendingPhraseIdx_(-1),
      pendingIsL4_(false),
      pendingIsRepair_(false),
      pausedDisconnected_(false),
      historyCount_(0),
      statusMsg_("MuscleTalk v0.5.4") {
  titleBuf_[0] = '\0';
  pageLabelBuf_[0] = '\0';
  pendingBaseSpeechBuf_[0] = '\0';
  pendingSpeechBuf_[0] = '\0';
}

void MtAacStateMachine::setProfileIndex(uint8_t idx) {
  if (MT_PROFILE_COUNT == 0) return;
  profileIndex_ = static_cast<uint8_t>(idx % MT_PROFILE_COUNT);
  statusMsg_ = MT_PROFILES[profileIndex_].name;
}

void MtAacStateMachine::cycleLayout() {
  layoutOverride_ = static_cast<MtUiLayout>((layoutOverride_ + 1) % LAYOUT_COUNT);
  pageIndex_ = 0;
  focusIndex_ = 0;
}

void MtAacStateMachine::setPausedDisconnected(bool paused) {
  pausedDisconnected_ = paused;
  statusMsg_ = paused ? "Disconnected - Paused" : "Connected - Send REST";
}

const char* MtAacStateMachine::moodLabel(MtVoiceMood mood) const {
  static const char* kEn[MOOD_COUNT] = {
      "Neutral", "Warm", "Polite", "Requesting",
      "Assertive", "Emphatic", "Refusal", "Cheerful"};
  static const char* kZh[MOOD_COUNT] = {
      "平静中性", "温暖友善", "礼貌委婉", "恳切请求",
      "坚定明确", "强调重视", "明确拒绝", "开心轻松"};
  const uint8_t idx = static_cast<uint8_t>(mood) % MOOD_COUNT;
  return (locale_ == LANG_ZH_HANS) ? kZh[idx] : kEn[idx];
}

const char* MtAacStateMachine::intensityLabel(MtVoiceIntensity intensity) const {
  static const char* kEn[INTENSITY_COUNT] = {"Soft", "Normal", "Strong"};
  static const char* kZh[INTENSITY_COUNT] = {"轻柔", "正常", "强烈"};
  const uint8_t idx = static_cast<uint8_t>(intensity) % INTENSITY_COUNT;
  return (locale_ == LANG_ZH_HANS) ? kZh[idx] : kEn[idx];
}

const char* MtAacStateMachine::voiceSlug(MtVoiceId v) {
  static const char* kSlugs[VOICE_COUNT] = {"willow", "atlas", "reed", "nova"};
  return kSlugs[static_cast<uint8_t>(v) % VOICE_COUNT];
}

const char* MtAacStateMachine::voiceLabel(MtVoiceId v) {
  static const char* kLabels[VOICE_COUNT] = {"Willow", "Atlas", "Reed", "Nova"};
  return kLabels[static_cast<uint8_t>(v) % VOICE_COUNT];
}

void MtAacStateMachine::setVoiceForLocale(MtLangLocale loc, MtVoiceId v) {
  const MtVoiceId safe = static_cast<MtVoiceId>(static_cast<uint8_t>(v) % VOICE_COUNT);
  if (loc == LANG_ZH_HANS) {
    zhVoiceId_ = safe;
  } else {
    enVoiceId_ = safe;
  }
}

void MtAacStateMachine::cycleActiveVoice() {
  const MtVoiceId cur = activeVoiceId();
  const MtVoiceId next =
      static_cast<MtVoiceId>((static_cast<uint8_t>(cur) + 1) % VOICE_COUNT);
  setVoiceForLocale(locale_, next);
}

void MtAacStateMachine::rebuildPendingSpeech() {
  const char* base = pendingBaseSpeechBuf_;
  if (!base || base[0] == '\0') {
    pendingSpeechBuf_[0] = '\0';
    pendingSpeech_ = pendingSpeechBuf_;
    return;
  }

  // Intent-safety guard: never flip agreement into refusal or add cheerful framing to refusal/distress
  const bool refusalSrc = isExplicitRefusalText(base);
  const bool agreeSrc = isAffirmativeText(base);
  const bool distressSrc = isDistressText(base);
  if ((pendingMood_ == MOOD_REFUSAL && agreeSrc && !refusalSrc) ||
      (pendingMood_ == MOOD_CHEERFUL && (refusalSrc || distressSrc)) ||
      (pendingMood_ == MOOD_NEUTRAL && confirmRegenIndex_ == 0) ||
      (pendingMood_ == MOOD_WARM && pendingIntensity_ == INTENSITY_SOFT && confirmRegenIndex_ == 0) ||
      (pendingMood_ == MOOD_REFUSAL && pendingIntensity_ == INTENSITY_SOFT && confirmRegenIndex_ == 0) ||
      (pendingMood_ == MOOD_CHEERFUL && pendingIntensity_ == INTENSITY_SOFT && confirmRegenIndex_ == 0)) {
    snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%s", base);
    pendingSpeech_ = pendingSpeechBuf_;
    return;
  }

  const char* pfx = nullptr;
  const char* sfx = nullptr;
  if (confirmRegenIndex_ > 0 && pendingMood_ == MOOD_NEUTRAL) {
    if (locale_ == LANG_ZH_HANS) {
      if ((confirmRegenIndex_ % 2) == 1) pfx = "我想清楚表达：";
      else sfx = "，请知悉。";
    } else {
      if ((confirmRegenIndex_ % 2) == 1) pfx = "Just to share clearly - ";
      else sfx = " Please let me know.";
    }
  } else if (locale_ == LANG_ZH_HANS) {
    switch (pendingMood_) {
      case MOOD_WARM:
        sfx = (pendingIntensity_ == INTENSITY_STRONG) ? "，非常感谢你。" : "，谢谢。";
        break;
      case MOOD_POLITE:
        pfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? "打扰一下，"
                  : (pendingIntensity_ == INTENSITY_STRONG) ? "劳烦您，请听我说一下，" : "麻烦您，";
        break;
      case MOOD_REQUESTING:
        sfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? "，可以请你帮忙吗？"
                  : (pendingIntensity_ == INTENSITY_STRONG) ? "，我真的需要你的帮助。" : "，能请你帮我一下吗？";
        break;
      case MOOD_ASSERTIVE:
        pfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? "说清楚一点："
                  : (pendingIntensity_ == INTENSITY_STRONG) ? "我必须说得很清楚：" : "我想说清楚：";
        break;
      case MOOD_EMPHATIC:
        sfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? "，这很重要。"
                  : (pendingIntensity_ == INTENSITY_STRONG) ? "，这对我来说非常重要。" : "，这对我很重要。";
        break;
      case MOOD_REFUSAL:
        pfx = (pendingIntensity_ == INTENSITY_STRONG) ? "我的态度很坚定：" : "我想明确表示：";
        break;
      case MOOD_CHEERFUL:
        sfx = (pendingIntensity_ == INTENSITY_STRONG) ? "，谢谢你，太好了！" : "，谢谢！";
        break;
      default:
        break;
    }
  } else {
    switch (pendingMood_) {
      case MOOD_WARM:
        sfx = (pendingIntensity_ == INTENSITY_STRONG) ? " Thank you so much." : " Thank you.";
        break;
      case MOOD_POLITE:
        pfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? "Excuse me - "
                  : (pendingIntensity_ == INTENSITY_STRONG) ? "Excuse me, if I may ask politely - " : "Excuse me, when you can - ";
        break;
      case MOOD_REQUESTING:
        sfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? " Could you help, please?"
                  : (pendingIntensity_ == INTENSITY_STRONG) ? " I really need your help with this." : " Could you help me with this, please?";
        break;
      case MOOD_ASSERTIVE:
        pfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? "To be clear - "
                  : (pendingIntensity_ == INTENSITY_STRONG) ? "I need to be very clear - " : "I want to be clear - ";
        break;
      case MOOD_EMPHATIC:
        sfx = (pendingIntensity_ == INTENSITY_SOFT)
                  ? " It matters."
                  : (pendingIntensity_ == INTENSITY_STRONG) ? " This is really important to me." : " This is important.";
        break;
      case MOOD_REFUSAL:
        pfx = (pendingIntensity_ == INTENSITY_STRONG) ? "I am firm about this - " : "I want to be clear - ";
        break;
      case MOOD_CHEERFUL:
        sfx = (pendingIntensity_ == INTENSITY_STRONG) ? " Thanks, that is great!" : " Thanks!";
        break;
      default:
        break;
    }
  }

  if (pfx) {
    if (locale_ == LANG_EN) {
      char low[120];
      formatLowerFirstEn(low, sizeof(low), base);
      snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%.38s%.118s", pfx, low);
    } else {
      snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%.38s%.118s", pfx, base);
    }
  } else if (sfx) {
    char stem[116];
    snprintf(stem, sizeof(stem), "%.115s", base);
    stripTrailingPunct(stem);
    if (locale_ == LANG_ZH_HANS) {
      snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%s%.40s", stem, sfx);
    } else {
      snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%s.%.40s", stem, sfx);
    }
  } else {
    snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%.158s", base);
  }
  pendingSpeech_ = pendingSpeechBuf_;
}

void MtAacStateMachine::setConfirmMood(MtVoiceMood mood, MtVoiceIntensity intensity) {
  if (!confirmPending_) return;
  pendingMood_ = mood;
  pendingIntensity_ = intensity;
  rebuildPendingSpeech();
}

void MtAacStateMachine::regenerateConfirmWording() {
  if (!confirmPending_) return;
  confirmRegenIndex_ = static_cast<uint8_t>((confirmRegenIndex_ + 1) % 3);
  if (confirmRegenIndex_ == 0) confirmRegenIndex_ = 1;
  reconfirmRequired_ = true;
  confirmAdjusting_ = false;
  confirmAdjustFocus_ = 0;
  confirmFocusIndex_ = 0;  // Focus Speak for explicit reconfirmation
  if (pendingIsL4_ && activePhraseIdx_ >= 0 &&
      activePhraseIdx_ < static_cast<int32_t>(MT_L3_COUNT)) {
    MtScanTarget tmp[MAX_TARGETS];
    const size_t cnt = buildTargets(tmp);
    size_t slot = confirmRegenIndex_ % 3;
    if (slot < cnt && tmp[slot].kind == TGT_L4_CANDIDATE && tmp[slot].speech) {
      snprintf(pendingBaseSpeechBuf_, sizeof(pendingBaseSpeechBuf_), "%s",
               tmp[slot].speech);
    }
  }
  rebuildPendingSpeech();
  statusMsg_ = "Wording regenerated - reconfirm";
}

const char* MtAacStateMachine::statusLine() const {
  if (historyCount_ > 0) {
    return history_[historyCount_ - 1].speechBuf;
  }
  return statusMsg_;
}

const char* MtAacStateMachine::screenTitle() const {
  switch (screen_) {
    case SCR_L1_CATEGORIES:
      return pick(locale_, "MuscleTalk", "肌语 MuscleTalk");
    case SCR_L2_SUBCATEGORIES: {
      const MtL1Category& c = MT_L1_CATEGORIES[activeL1Idx_ % MT_L1_COUNT];
      return pick(locale_, c.labelEn, c.labelZh);
    }
    case SCR_L3_EXPRESSIONS: {
      const MtL2Subcategory& s = MT_L2_SUBCATEGORIES[activeL2Idx_ % MT_L2_COUNT];
      return pick(locale_, s.shortLabelEn, s.shortLabelZh);
    }
    case SCR_L4_EXTENDED:
      return pick(locale_, "L4 Extended", "L4 扩展表达");
    case SCR_FOLLOWUP_VIEW:
      return pick(locale_, "Follow-ups", "后续表达");
    case SCR_FAVOURITES_VIEW:
      return pick(locale_, "Favourites", "常用收藏");
    case SCR_REPAIR_VIEW:
      return pick(locale_, "Repair", "沟通澄清");
    case SCR_SETTINGS:
      return pick(locale_, "Settings", "系统设置");
  }
  return "MuscleTalk";
}

size_t MtAacStateMachine::buildTargets(MtScanTarget out[MAX_TARGETS]) const {
  MtScanTarget rawContent[MAX_CONTENT_TARGETS];
  size_t contentCount = 0;

  auto pushContent = [&](const MtScanTarget& t) {
    if (contentCount < MAX_CONTENT_TARGETS) {
      rawContent[contentCount++] = t;
    }
  };

  if (screen_ == SCR_L1_CATEGORIES) {
    for (size_t i = 0; i < MT_L1_COUNT; ++i) {
      const MtL1Category& c = MT_L1_CATEGORIES[i];
      pushContent({TGT_L1_ITEM,
                   static_cast<uint16_t>(i),
                   c.id,
                   pick(locale_, c.labelEn, c.labelZh),
                   pick(locale_, c.subtitleEn, c.subtitleZh),
                   nullptr,
                   nullptr,
                   "L1",
                   c.icon,
                   c.accent,
                   false});
    }
    pushContent({TGT_FAVOURITES_HUB,
                 0,
                 "favourites",
                 pick(locale_, "Favourites", "常用收藏"),
                 pick(locale_, "Starred expressions", "已收藏的常用词条"),
                 nullptr,
                 nullptr,
                 "FAV",
                 ICON_STAR,
                 ACCENT_SAGE,
                 false});
    pushContent({TGT_SETTINGS_OPEN,
                 0,
                 "settings-open",
                 pick(locale_, "Settings", "系统设置"),
                 pick(locale_, "Theme, Language & Mode", "主题、语言与交互模式"),
                 nullptr,
                 nullptr,
                 "SYS",
                 ICON_SETTINGS,
                 ACCENT_STONE,
                 false});
  } else if (screen_ == SCR_SETTINGS) {
    const char* themeVal = darkTheme_
                               ? pick(locale_, "Graphite", "石墨黑")
                               : pick(locale_, "Ceramic", "陶瓷白");
    const char* layoutVal =
        (layoutOverride_ == LAYOUT_INDUSTRIAL_LIST)
            ? pick(locale_, "List", "列表")
            : (layoutOverride_ == LAYOUT_CAROUSEL)
                  ? pick(locale_, "Carousel", "轮播")
                  : (layoutOverride_ == LAYOUT_SINGLE_FOCUS)
                        ? pick(locale_, "Single", "单卡")
                        : pick(locale_, "Grid", "宫格");
    const char* langVal = (locale_ == LANG_ZH_HANS) ? "简体中文" : "English";
    const char* modeVal =
        (activeProfile().controlMode == MODE_BINARY_SCAN)
            ? "SCAN"
            : (activeProfile().controlMode == MODE_TWO_COMMAND) ? "2-CMD" : "DIR";

    pushContent({TGT_SETTING_ACTION, SET_THEME, "set-theme",
                 pick(locale_, "Appearance", "界面主题"), nullptr, themeVal,
                 nullptr, "UI", ICON_SUN, ACCENT_TERRACOTTA, false});
    pushContent({TGT_SETTING_ACTION, SET_LAYOUT, "set-layout",
                 pick(locale_, "Layout", "屏幕布局"), nullptr, layoutVal,
                 nullptr, "UI", ICON_NOTE, ACCENT_MUTED_BLUE, false});
    pushContent({TGT_SETTING_ACTION, SET_LANG, "set-lang",
                 pick(locale_, "Language", "语言切换"), nullptr, langVal,
                 nullptr, "I18N", ICON_COMPASS, ACCENT_SAGE, false});
    pushContent({TGT_SETTING_ACTION, SET_PROFILE, "set-mode",
                 pick(locale_, "Input Mode", "控制模式"), nullptr, modeVal,
                 nullptr, "MODE", ICON_SENSOR, ACCENT_MUTED_BLUE, false});
    pushContent({TGT_SETTING_ACTION, SET_VOICE_ID, "set-voice-id",
                 pick(locale_, "Kokoro Voice", "Kokoro 音色"), nullptr,
                 voiceLabel(activeVoiceId()), nullptr, "TTS", ICON_SPEECH,
                 ACCENT_SAGE, false});
    pushContent({TGT_SETTING_ACTION, SET_MOOD, "set-voice-mood",
                 pick(locale_, "Default Mood", "默认语气"), nullptr,
                 moodLabel(defaultMood_), nullptr, "MOOD", ICON_HEART,
                 ACCENT_SAGE, false});
    pushContent({TGT_SETTING_ACTION, SET_INTENSITY, "set-voice-intensity",
                 pick(locale_, "Vocal Intensity", "声音强度"), nullptr,
                 intensityLabel(defaultIntensity_), nullptr, "VOL", ICON_EAR,
                 ACCENT_MUTED_BLUE, false});
    pushContent({TGT_SETTING_ACTION, SET_VOICE_RESET, "set-voice-reset",
                 pick(locale_, "Reset Mood", "播报后复位"), nullptr,
                 resetMoodAfterSpeech_ ? "ON" : "OFF", nullptr, "SAFE",
                 ICON_UNDO, ACCENT_STONE, false});
  } else if (screen_ == SCR_L2_SUBCATEGORIES) {
    const uint16_t safeL1 = static_cast<uint16_t>(activeL1Idx_ % MT_L1_COUNT);
    const MtAccent acc = MT_L1_CATEGORIES[safeL1].accent;
    for (size_t i = 0; i < MT_L2_COUNT; ++i) {
      const MtL2Subcategory& sub = MT_L2_SUBCATEGORIES[i];
      if (sub.l1Index == safeL1) {
        pushContent({TGT_L2_ITEM,
                     static_cast<uint16_t>(i),
                     sub.id,
                     pick(locale_, sub.shortLabelEn, sub.shortLabelZh),
                     pick(locale_, sub.labelEn, sub.labelZh),
                     nullptr,
                     nullptr,
                     "L2",
                     sub.icon,
                     acc,
                     false});
      }
    }
  } else if (screen_ == SCR_L3_EXPRESSIONS || screen_ == SCR_FAVOURITES_VIEW) {
    const uint16_t safeL2 = static_cast<uint16_t>(activeL2Idx_ % MT_L2_COUNT);
    int32_t firstMatchIdx = -1;
    bool activeMatches = false;

    for (size_t i = 0; i < MT_L3_COUNT; ++i) {
      const MtL3Phrase& ph = MT_L3_PHRASES[i];
      const bool ok = (screen_ == SCR_FAVOURITES_VIEW)
                          ? ph.defaultFavourite
                          : (ph.l2Index == safeL2);
      if (!ok) continue;
      if (firstMatchIdx < 0) firstMatchIdx = static_cast<int32_t>(i);
      if (static_cast<int32_t>(i) == activePhraseIdx_) activeMatches = true;

      const MtAccent acc =
          (screen_ == SCR_FAVOURITES_VIEW)
              ? ACCENT_SAGE
              : MT_L1_CATEGORIES[ph.l1Index % MT_L1_COUNT].accent;
      const char* sp = pick(locale_, ph.speechEn, ph.speechZh);
      pushContent({TGT_L3_ITEM,
                   static_cast<uint16_t>(i),
                   ph.id,
                   pick(locale_, ph.labelEn, ph.labelZh),
                   sp,
                   nullptr,
                   sp,
                   "L3",
                   ph.icon,
                   acc,
                   false});
    }

    const int32_t seedIdx = activeMatches ? activePhraseIdx_ : firstMatchIdx;
    if (seedIdx >= 0 && seedIdx < static_cast<int32_t>(MT_L3_COUNT) &&
        MT_L3_PHRASES[seedIdx].l4Extendable) {
      const MtL3Phrase& seed = MT_L3_PHRASES[seedIdx];
      if (l4Mode_ == L4_COMPOSE || l4FragCount_ > 0) {
        bool alreadyPinned = false;
        for (uint8_t f = 0; f < l4FragCount_; ++f) {
          if (l4FragIndices_[f] == static_cast<uint16_t>(seedIdx)) alreadyPinned = true;
        }
        pushContent({TGT_L4_FRAGMENT,
                     static_cast<uint16_t>(seedIdx),
                     "l4-frag",
                     alreadyPinned
                         ? pick(locale_, "Unpin Fragment", "取消片段")
                         : pick(locale_, "+ Fragment", "+ 组合片段"),
                     pick(locale_, seed.labelEn, seed.labelZh),
                     nullptr,
                     nullptr,
                     "FRAG",
                     alreadyPinned ? ICON_CHECK : ICON_NOTE,
                     alreadyPinned ? ACCENT_SAGE : ACCENT_STONE,
                     false});
      }
      pushContent({TGT_L4_OPEN,
                   static_cast<uint16_t>(seedIdx),
                   "l4-open",
                   pick(locale_, "Extend (L4)", "扩展表达 (L4)"),
                   pick(locale_, seed.labelEn, seed.labelZh),
                   nullptr,
                   nullptr,
                   "L4",
                   ICON_SPARK,
                   ACCENT_MUTED_BLUE,
                   false});
    }
  } else if (screen_ == SCR_L4_EXTENDED && activePhraseIdx_ >= 0 &&
             activePhraseIdx_ < static_cast<int32_t>(MT_L3_COUNT)) {
    const MtL3Phrase& seed = MT_L3_PHRASES[activePhraseIdx_];
    const char* baseSpeech = pick(locale_, seed.speechEn, seed.speechZh);

    // Collect up to 2 explicitly pinned companion fragments (3 fragments max)
    uint16_t compIdx[2] = {0, 0};
    uint8_t compCount = 0;
    for (uint8_t f = 0; f < l4FragCount_ && compCount < 2; ++f) {
      if (l4FragIndices_[f] < MT_L3_COUNT &&
          static_cast<int32_t>(l4FragIndices_[f]) != activePhraseIdx_) {
        compIdx[compCount++] = l4FragIndices_[f];
      }
    }
    const MtL4Mode activeMode =
        (l4Mode_ == L4_REPHRASE && compCount > 0) ? L4_COMPOSE : l4Mode_;

    char combinedBuf[160];
    if (compCount > 0) {
      char s0[48], s1[48], s2[48];
      snprintf(s0, sizeof(s0), "%.47s", baseSpeech);
      stripTrailingPunct(s0);
      const char* sp1 = pick(locale_, MT_L3_PHRASES[compIdx[0]].speechEn,
                             MT_L3_PHRASES[compIdx[0]].speechZh);
      snprintf(s1, sizeof(s1), "%.47s", sp1);
      stripTrailingPunct(s1);
      if (compCount == 2) {
        const char* sp2 = pick(locale_, MT_L3_PHRASES[compIdx[1]].speechEn,
                               MT_L3_PHRASES[compIdx[1]].speechZh);
        snprintf(s2, sizeof(s2), "%.47s", sp2);
        stripTrailingPunct(s2);
        if (locale_ == LANG_ZH_HANS) {
          snprintf(combinedBuf, sizeof(combinedBuf), "%.44s，%.44s，另外%.44s。", s0, s1, s2);
        } else {
          char l1[48], l2[48];
          formatLowerFirstEn(l1, sizeof(l1), s1);
          formatLowerFirstEn(l2, sizeof(l2), s2);
          snprintf(combinedBuf, sizeof(combinedBuf), "%.44s, %.44s, and %.44s.", s0, l1, l2);
        }
      } else {
        if (locale_ == LANG_ZH_HANS) {
          snprintf(combinedBuf, sizeof(combinedBuf), "%.68s，另外%.68s。", s0, s1);
        } else {
          char l1[48];
          formatLowerFirstEn(l1, sizeof(l1), s1);
          snprintf(combinedBuf, sizeof(combinedBuf), "%.68s, and %.68s.", s0, l1);
        }
      }
    } else {
      snprintf(combinedBuf, sizeof(combinedBuf), "%.158s", baseSpeech);
    }

    for (size_t i = 0; i < MT_L4_STUB_COUNT; ++i) {
      const MtL4StubTemplate& tpl = MT_L4_STUBS[i];
      if (activeMode == L4_COMPOSE && compCount > 0) {
        if (i == 0) {
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%.158s", combinedBuf);
        } else if (i == 1) {
          if (locale_ == LANG_ZH_HANS) {
            snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "麻烦您一下，%.140s", combinedBuf);
          } else {
            char low[144];
            formatLowerFirstEn(low, sizeof(low), combinedBuf);
            snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "When you can, %.140s", low);
          }
        } else {
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%.158s", combinedBuf);
        }
      } else if (activeMode == L4_CONTINUE) {
        if (locale_ == LANG_ZH_HANS) {
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]),
                   i == 0 ? "补充一下：%.135s" : (i == 1 ? "等您方便时，%.135s" : "%.158s"),
                   combinedBuf);
        } else {
          char low[144];
          formatLowerFirstEn(low, sizeof(low), combinedBuf);
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]),
                   i == 0 ? "Also, %.135s" : (i == 1 ? "When you have a moment, %.130s" : "%.158s"),
                   i == 2 ? combinedBuf : low);
        }
      } else {
        const char* pfx = pick(locale_, tpl.prefixEn, tpl.prefixZh);
        const char* sfx = pick(locale_, tpl.suffixEn, tpl.suffixZh);
        if (pfx && pfx[0] != '\0') {
          if (locale_ == LANG_EN) {
            char low[144];
            formatLowerFirstEn(low, sizeof(low), combinedBuf);
            snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%.38s%.118s", pfx, low);
          } else {
            snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%.38s%.118s", pfx, combinedBuf);
          }
        } else {
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%.118s%.38s",
                   combinedBuf, sfx ? sfx : "");
        }
      }
      pushContent({TGT_L4_CANDIDATE,
                   static_cast<uint16_t>(i),
                   tpl.id,
                   pick(locale_, tpl.labelEn, tpl.labelZh),
                   l4SpeechBufs_[i],
                   nullptr,
                   l4SpeechBufs_[i],
                   "L4",
                   tpl.icon,
                   ACCENT_MUTED_BLUE,
                   false});
    }
    pushContent({TGT_L4_ORIGINAL,
                 static_cast<uint16_t>(activePhraseIdx_),
                 seed.id,
                 pick(locale_, "Speak Original (L3)", "播报原句 (L3)"),
                 baseSpeech,
                 nullptr,
                 baseSpeech,
                 "L3",
                 seed.icon,
                 ACCENT_SAGE,
                 false});
    pushContent({TGT_L4_CANCEL,
                 0,
                 "l4-cancel",
                 pick(locale_, "Cancel L4", "取消扩展"),
                 pick(locale_, seed.labelEn, seed.labelZh),
                 nullptr,
                 nullptr,
                 "ESC",
                 ICON_BACK,
                 ACCENT_STONE,
                 false});
    const char* modeBadge =
        (activeMode == L4_COMPOSE)
            ? pick(locale_, "Compose", "组合")
            : (activeMode == L4_CONTINUE) ? pick(locale_, "Continue", "接续")
                                          : pick(locale_, "Rephrase", "重述");
    pushContent({TGT_L4_MODE,
                 0,
                 "l4-mode",
                 pick(locale_, "L4 Mode", "扩展模式"),
                 nullptr,
                 modeBadge,
                 nullptr,
                 "MODE",
                 ICON_COMPASS,
                 ACCENT_TERRACOTTA,
                 false});
    pushContent({TGT_L4_FRAGMENT,
                 static_cast<uint16_t>(activePhraseIdx_),
                 "l4-pin",
                 pick(locale_, "+ Fragment", "+ 组合片段"),
                 pick(locale_, seed.labelEn, seed.labelZh),
                 nullptr,
                 nullptr,
                 "FRAG",
                 ICON_NOTE,
                 ACCENT_STONE,
                 false});
  } else if (screen_ == SCR_FOLLOWUP_VIEW && activePhraseIdx_ >= 0 &&
             activePhraseIdx_ < static_cast<int32_t>(MT_L3_COUNT)) {
    const MtL3Phrase& seed = MT_L3_PHRASES[activePhraseIdx_];
    const MtAccent acc = MT_L1_CATEGORIES[seed.l1Index % MT_L1_COUNT].accent;
    for (uint8_t i = 0; i < seed.followUpCount && i < MT_MAX_FOLLOWUPS; ++i) {
      const MtFollowUp& fu = seed.followUps[i];
      const char* sp = pick(locale_, fu.speechEn, fu.speechZh);
      pushContent({TGT_FOLLOWUP_ITEM,
                   i,
                   fu.id,
                   pick(locale_, fu.labelEn, fu.labelZh),
                   sp,
                   nullptr,
                   sp,
                   "FU",
                   fu.icon,
                   acc,
                   false});
    }
    if (seed.l4Extendable) {
      pushContent({TGT_L4_OPEN,
                   static_cast<uint16_t>(activePhraseIdx_),
                   "l4-fu",
                   pick(locale_, "Extend (L4)", "扩展表达 (L4)"),
                   pick(locale_, "Offline templates", "离线句式扩展"),
                   nullptr,
                   nullptr,
                   "L4",
                   ICON_SPARK,
                   ACCENT_MUTED_BLUE,
                   false});
    }
    pushContent({TGT_DOCK_BACK,
                 0,
                 "same-topic",
                 pick(locale_, "Same Topic", "返回本组"),
                 nullptr,
                 nullptr,
                 nullptr,
                 "L3",
                 ICON_BACK,
                 ACCENT_STONE,
                 false});
  } else if (screen_ == SCR_REPAIR_VIEW) {
    for (uint8_t i = 0; i < MT_REPAIR_COUNT; ++i) {
      const MtFollowUp& rp = MT_REPAIR_PHRASES[i];
      const char* sp = pick(locale_, rp.speechEn, rp.speechZh);
      pushContent({TGT_REPAIR_ITEM,
                   i,
                   rp.id,
                   pick(locale_, rp.labelEn, rp.labelZh),
                   sp,
                   nullptr,
                   sp,
                   "REP",
                   rp.icon,
                   ACCENT_TERRACOTTA,
                   false});
    }
  }

  size_t n = 0;
  if (layoutOverride_ == LAYOUT_GRID_2X2 && contentCount > 4) {
    const size_t totalPages = (contentCount + 2) / 3;
    const size_t pg = pageIndex_ % totalPages;
    const size_t start = pg * 3;
    for (size_t i = start; i < start + 3 && i < contentCount; ++i) {
      out[n++] = rawContent[i];
    }
    snprintf(pageLabelBuf_, sizeof(pageLabelBuf_), "More (%u/%u)",
             static_cast<unsigned>(pg + 1), static_cast<unsigned>(totalPages));
    out[n++] = {TGT_PAGE_NEXT,
                static_cast<uint8_t>(totalPages),
                "page-next",
                pageLabelBuf_,
                nullptr,
                nullptr,
                nullptr,
                "PG",
                ICON_MORE,
                ACCENT_STONE,
                false};
  } else {
    for (size_t i = 0; i < contentCount; ++i) {
      out[n++] = rawContent[i];
    }
  }

  const char* lblBack = pick(locale_, "Back", "返回");
  const char* lblQuick = pick(locale_, "Quick", "快捷");
  const char* lblUndo = pick(locale_, "Undo", "撤销");
  const char* lblRepair = pick(locale_, "Repair", "澄清");
  const char* lblHome = pick(locale_, "Home", "主页");

  if (screen_ == SCR_L1_CATEGORIES) {
    out[n++] = {TGT_DOCK_QUICK, 0, "dock-quick", lblQuick, nullptr, nullptr, nullptr, nullptr, ICON_SPEECH, ACCENT_TERRACOTTA, true};
    out[n++] = {TGT_DOCK_UNDO, 0, "dock-undo", lblUndo, nullptr, nullptr, nullptr, nullptr, ICON_UNDO, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_REPAIR, 0, "dock-repair", lblRepair, nullptr, nullptr, nullptr, nullptr, ICON_QUESTION, ACCENT_TERRACOTTA, true};
  } else {
    out[n++] = {TGT_DOCK_BACK, 0, "dock-back", lblBack, nullptr, nullptr, nullptr, nullptr, ICON_BACK, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_QUICK, 0, "dock-quick", lblQuick, nullptr, nullptr, nullptr, nullptr, ICON_SPEECH, ACCENT_TERRACOTTA, true};
    out[n++] = {TGT_DOCK_UNDO, 0, "dock-undo", lblUndo, nullptr, nullptr, nullptr, nullptr, ICON_UNDO, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_REPAIR, 0, "dock-repair", lblRepair, nullptr, nullptr, nullptr, nullptr, ICON_QUESTION, ACCENT_TERRACOTTA, true};
    out[n++] = {TGT_DOCK_HOME, 0, "dock-home", lblHome, nullptr, nullptr, nullptr, nullptr, ICON_HOME, ACCENT_STONE, true};
  }
  return n;
}

void MtAacStateMachine::syncFocusedPhrase(
    const MtScanTarget targets[MAX_TARGETS],
    size_t count,
    uint8_t nextFocus) {
  if (nextFocus < count && targets[nextFocus].kind == TGT_L3_ITEM) {
    activePhraseIdx_ = static_cast<int32_t>(targets[nextFocus].refIndex);
  }
}

void MtAacStateMachine::stepNext() {
  if (pausedDisconnected_) return;

  if (confirmPending_) {
    if (confirmAdjusting_) {
      confirmAdjustFocus_ = static_cast<uint8_t>((confirmAdjustFocus_ + 1) % 4);
    } else {
      confirmFocusIndex_ = static_cast<uint8_t>((confirmFocusIndex_ + 1) % 3);
    }
    return;
  }

  MtScanTarget targets[MAX_TARGETS];
  const size_t count = buildTargets(targets);
  if (count == 0) return;
  focusIndex_ = static_cast<uint8_t>((focusIndex_ + 1) % count);
  syncFocusedPhrase(targets, count, focusIndex_);
}

void MtAacStateMachine::stepPrevious() {
  if (pausedDisconnected_) return;

  if (confirmPending_) {
    if (confirmAdjusting_) {
      confirmAdjustFocus_ = static_cast<uint8_t>((confirmAdjustFocus_ + 3) % 4);
    } else {
      confirmFocusIndex_ = static_cast<uint8_t>((confirmFocusIndex_ + 2) % 3);
    }
    return;
  }

  MtScanTarget targets[MAX_TARGETS];
  const size_t count = buildTargets(targets);
  if (count == 0) return;
  focusIndex_ = static_cast<uint8_t>((focusIndex_ + count - 1) % count);
  syncFocusedPhrase(targets, count, focusIndex_);
}

const char* MtAacStateMachine::selectFocused() {
  if (pausedDisconnected_) return nullptr;

  if (confirmPending_) {
    if (confirmAdjusting_) {
      if (confirmAdjustFocus_ == 0) {
        pendingMood_ = static_cast<MtVoiceMood>((pendingMood_ + 1) % MOOD_COUNT);
        rebuildPendingSpeech();
      } else if (confirmAdjustFocus_ == 1) {
        pendingIntensity_ =
            static_cast<MtVoiceIntensity>((pendingIntensity_ + 1) % INTENSITY_COUNT);
        rebuildPendingSpeech();
      } else if (confirmAdjustFocus_ == 3) {
        regenerateConfirmWording();
      } else {
        confirmAdjusting_ = false;
        confirmFocusIndex_ = 0;  // Return focus to Speak Now after previewing mood
      }
      return nullptr;
    }
    if (confirmFocusIndex_ == 2) {
      confirmAdjusting_ = true;
      confirmAdjustFocus_ = 0;
      return nullptr;
    }
    return confirmModalDirect(confirmFocusIndex_ == 0);
  }

  MtScanTarget targets[MAX_TARGETS];
  const size_t count = buildTargets(targets);
  if (count == 0) return nullptr;
  return activateTarget(targets[focusIndex_ % count]);
}

const char* MtAacStateMachine::activateTargetAt(uint8_t targetIdx) {
  if (confirmPending_) return nullptr;

  MtScanTarget targets[MAX_TARGETS];
  const size_t count = buildTargets(targets);
  if (targetIdx >= count) return nullptr;
  focusIndex_ = targetIdx;
  syncFocusedPhrase(targets, count, focusIndex_);
  return activateTarget(targets[targetIdx]);
}

const char* MtAacStateMachine::confirmModalDirect(bool confirm) {
  if (!confirmPending_) return nullptr;
  confirmPending_ = false;
  confirmAdjusting_ = false;
  reconfirmRequired_ = false;
  confirmRegenIndex_ = 0;
  if (!confirm) {
    statusMsg_ = "Selection cancelled";
    return nullptr;
  }
  return commitUtterance(pendingId_, pendingLabel_, pendingSpeechBuf_,
                         pendingPhraseIdx_, pendingIsL4_, pendingIsRepair_);
}

const char* MtAacStateMachine::commitUtterance(const char* id,
                                               const char* label,
                                               const char* speech,
                                               int32_t sourcePhraseIdx,
                                               bool isL4,
                                               bool isRepair) {
  lastSpokenMood_ = confirmPending_ ? defaultMood_ : pendingMood_;
  lastSpokenIntensity_ = confirmPending_ ? defaultIntensity_ : pendingIntensity_;
  if (resetMoodAfterSpeech_) {
    hasSessionVoice_ = false;
  } else {
    hasSessionVoice_ = true;
    sessionMood_ = pendingMood_;
    sessionIntensity_ = pendingIntensity_;
  }

  HistoryItem item{};
  item.id = id;
  item.label = label;
  snprintf(item.speechBuf, sizeof(item.speechBuf), "%s", speech ? speech : label);

  if (historyCount_ < MAX_HISTORY) {
    history_[historyCount_++] = item;
  } else {
    for (uint8_t i = 1; i < MAX_HISTORY; ++i) {
      history_[i - 1] = history_[i];
    }
    history_[MAX_HISTORY - 1] = item;
  }

  if (sourcePhraseIdx >= 0 && sourcePhraseIdx < static_cast<int32_t>(MT_L3_COUNT) &&
      (MT_L3_PHRASES[sourcePhraseIdx].followUpCount > 0 ||
       MT_L3_PHRASES[sourcePhraseIdx].l4Extendable)) {
    activePhraseIdx_ = sourcePhraseIdx;
    l4FragCount_ = 0;
    screen_ = SCR_FOLLOWUP_VIEW;
    pageIndex_ = 0;
    focusIndex_ = 0;
  } else if (isRepair) {
    screen_ = returnScreen_;
    pageIndex_ = 0;
    focusIndex_ = 0;
  } else if (isL4) {
    l4FragCount_ = 0;
    screen_ = SCR_L3_EXPRESSIONS;
    pageIndex_ = 0;
    focusIndex_ = 0;
  } else {
    focusIndex_ = 0;
  }
  return id;
}

const char* MtAacStateMachine::activateTarget(const MtScanTarget& tgt) {
  switch (tgt.kind) {
    case TGT_L1_ITEM:
      activeL1Idx_ = static_cast<uint16_t>(tgt.refIndex % MT_L1_COUNT);
      for (size_t i = 0; i < MT_L2_COUNT; ++i) {
        if (MT_L2_SUBCATEGORIES[i].l1Index == activeL1Idx_) {
          activeL2Idx_ = static_cast<uint16_t>(i);
          break;
        }
      }
      screen_ = SCR_L2_SUBCATEGORIES;
      pageIndex_ = 0;
      focusIndex_ = 0;
      return nullptr;

    case TGT_L2_ITEM:
      activeL2Idx_ = static_cast<uint16_t>(tgt.refIndex % MT_L2_COUNT);
      for (size_t i = 0; i < MT_L3_COUNT; ++i) {
        if (MT_L3_PHRASES[i].l2Index == activeL2Idx_) {
          activePhraseIdx_ = static_cast<int32_t>(i);
          break;
        }
      }
      screen_ = SCR_L3_EXPRESSIONS;
      pageIndex_ = 0;
      focusIndex_ = 0;
      return nullptr;

    case TGT_FAVOURITES_HUB:
      screen_ = SCR_FAVOURITES_VIEW;
      pageIndex_ = 0;
      focusIndex_ = 0;
      return nullptr;

    case TGT_SETTINGS_OPEN:
      openSettings();
      return nullptr;

    case TGT_SETTING_ACTION:
      if (tgt.refIndex == SET_THEME) {
        toggleTheme();
      } else if (tgt.refIndex == SET_LAYOUT) {
        cycleLayout();
      } else if (tgt.refIndex == SET_LANG) {
        cycleLocale();
      } else if (tgt.refIndex == SET_PROFILE) {
        setProfileIndex(profileIndex_ + 1);
      } else if (tgt.refIndex == SET_VOICE_ID) {
        cycleActiveVoice();
      } else if (tgt.refIndex == SET_MOOD) {
        defaultMood_ = static_cast<MtVoiceMood>((defaultMood_ + 1) % MOOD_COUNT);
      } else if (tgt.refIndex == SET_INTENSITY) {
        defaultIntensity_ =
            static_cast<MtVoiceIntensity>((defaultIntensity_ + 1) % INTENSITY_COUNT);
      } else if (tgt.refIndex == SET_VOICE_RESET) {
        resetMoodAfterSpeech_ = !resetMoodAfterSpeech_;
      }
      return nullptr;

    case TGT_L4_OPEN:
      if (tgt.refIndex < MT_L3_COUNT) {
        activePhraseIdx_ = static_cast<int32_t>(tgt.refIndex);
        if (l4FragCount_ > 0 && l4Mode_ == L4_REPHRASE) {
          l4Mode_ = L4_COMPOSE;
        }
        screen_ = SCR_L4_EXTENDED;
        pageIndex_ = 0;
        focusIndex_ = 0;
      }
      return nullptr;

    case TGT_L4_MODE:
      l4Mode_ = static_cast<MtL4Mode>((l4Mode_ + 1) % 3);
      pageIndex_ = 0;
      focusIndex_ = 0;
      return nullptr;

    case TGT_L4_FRAGMENT:
      if (tgt.refIndex < MT_L3_COUNT) {
        int existingPos = -1;
        for (uint8_t f = 0; f < l4FragCount_; ++f) {
          if (l4FragIndices_[f] == tgt.refIndex) {
            existingPos = static_cast<int>(f);
            break;
          }
        }
        if (existingPos >= 0) {
          if (existingPos == 0 && l4FragCount_ == 2) {
            l4FragIndices_[0] = l4FragIndices_[1];
          }
          --l4FragCount_;
        } else {
          if (l4FragCount_ < 2) {
            l4FragIndices_[l4FragCount_++] = tgt.refIndex;
          } else {
            l4FragIndices_[0] = l4FragIndices_[1];
            l4FragIndices_[1] = tgt.refIndex;
          }
          l4Mode_ = L4_COMPOSE;
          if (screen_ == SCR_L4_EXTENDED) {
            screen_ = SCR_L3_EXPRESSIONS;
            pageIndex_ = 0;
            focusIndex_ = 0;
          }
        }
      }
      return nullptr;

    case TGT_L4_CANCEL:
      screen_ = SCR_L3_EXPRESSIONS;
      pageIndex_ = 0;
      focusIndex_ = 0;
      statusMsg_ = "Cancelled L4";
      return nullptr;

    case TGT_PAGE_NEXT:
      pageIndex_ = static_cast<uint8_t>(
          (pageIndex_ + 1) % (tgt.refIndex > 0 ? tgt.refIndex : 1));
      focusIndex_ = 0;
      return nullptr;

    case TGT_L3_ITEM:
    case TGT_L4_CANDIDATE:
    case TGT_L4_ORIGINAL:
    case TGT_FOLLOWUP_ITEM:
    case TGT_REPAIR_ITEM: {
      const int32_t srcPhrase =
          (tgt.kind == TGT_L3_ITEM || tgt.kind == TGT_L4_ORIGINAL)
              ? static_cast<int32_t>(tgt.refIndex)
              : -1;
      const bool isL4 = (tgt.kind == TGT_L4_CANDIDATE);
      const bool isRep = (tgt.kind == TGT_REPAIR_ITEM);

      pendingMood_ = hasSessionVoice_ ? sessionMood_ : defaultMood_;
      pendingIntensity_ = hasSessionVoice_ ? sessionIntensity_ : defaultIntensity_;

      // L4 candidates and original fallback from L4 ALWAYS require confirmation before speech
      if (isL4 || tgt.kind == TGT_L4_ORIGINAL || requiresConfirmation()) {
        confirmPending_ = true;
        confirmAdjusting_ = false;
        confirmAdjustFocus_ = 0;
        confirmRegenIndex_ = 0;
        reconfirmRequired_ = false;
        confirmFocusIndex_ = 0;
        pendingId_ = tgt.id;
        pendingLabel_ = tgt.label;
        snprintf(pendingBaseSpeechBuf_, sizeof(pendingBaseSpeechBuf_), "%s",
                 tgt.speech ? tgt.speech : tgt.label);
        rebuildPendingSpeech();
        pendingPhraseIdx_ = srcPhrase;
        pendingIsL4_ = isL4;
        pendingIsRepair_ = isRep;
        return nullptr;
      }
      snprintf(pendingBaseSpeechBuf_, sizeof(pendingBaseSpeechBuf_), "%s",
               tgt.speech ? tgt.speech : tgt.label);
      rebuildPendingSpeech();
      return commitUtterance(tgt.id, tgt.label, pendingSpeechBuf_, srcPhrase, isL4, isRep);
    }

    case TGT_DOCK_BACK:
      goBack();
      return nullptr;

    case TGT_DOCK_QUICK:
      jumpQuickTalk();
      return nullptr;

    case TGT_DOCK_UNDO:
      undoLast();
      return nullptr;

    case TGT_DOCK_REPAIR:
      openRepair();
      return nullptr;

    case TGT_DOCK_HOME:
      goHome();
      return nullptr;
  }
  return nullptr;
}

void MtAacStateMachine::goBack() {
  if (confirmPending_) {
    confirmPending_ = false;
    return;
  }
  switch (screen_) {
    case SCR_REPAIR_VIEW:
      screen_ = returnScreen_;
      break;
    case SCR_L4_EXTENDED:
    case SCR_FOLLOWUP_VIEW:
      screen_ = SCR_L3_EXPRESSIONS;
      break;
    case SCR_L3_EXPRESSIONS:
      screen_ = SCR_L2_SUBCATEGORIES;
      break;
    case SCR_SETTINGS:
    case SCR_L2_SUBCATEGORIES:
    case SCR_FAVOURITES_VIEW:
    case SCR_L1_CATEGORIES:
    default:
      screen_ = SCR_L1_CATEGORIES;
      break;
  }
  pageIndex_ = 0;
  focusIndex_ = 0;
}

void MtAacStateMachine::jumpQuickTalk() {
  confirmPending_ = false;
  activeL1Idx_ = 0;
  activeL2Idx_ = 0;
  activePhraseIdx_ = 0;
  screen_ = SCR_L3_EXPRESSIONS;
  pageIndex_ = 0;
  focusIndex_ = 0;
}

void MtAacStateMachine::undoLast() {
  if (confirmPending_) {
    confirmPending_ = false;
    return;
  }
  if (historyCount_ > 0) {
    --historyCount_;
    statusMsg_ = "Undid last utterance";
    if (screen_ == SCR_FOLLOWUP_VIEW) {
      screen_ = SCR_L3_EXPRESSIONS;
      pageIndex_ = 0;
      focusIndex_ = 0;
    }
  } else {
    statusMsg_ = "Nothing to undo";
  }
}

void MtAacStateMachine::openRepair() {
  if (screen_ != SCR_REPAIR_VIEW) {
    returnScreen_ = screen_;
  }
  confirmPending_ = false;
  screen_ = SCR_REPAIR_VIEW;
  pageIndex_ = 0;
  focusIndex_ = 0;
}

void MtAacStateMachine::openSettings() {
  confirmPending_ = false;
  screen_ = SCR_SETTINGS;
  pageIndex_ = 0;
  focusIndex_ = 0;
}

void MtAacStateMachine::goHome() {
  confirmPending_ = false;
  screen_ = SCR_L1_CATEGORIES;
  pageIndex_ = 0;
  focusIndex_ = 0;
}
