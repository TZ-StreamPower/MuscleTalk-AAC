#include "aac_state_machine.h"
#include <ctype.h>
#include <stdio.h>
#include <string.h>

namespace {
const char* pick(MtLangLocale loc, const char* en, const char* zh) {
  return (loc == LANG_ZH_HANS && zh && zh[0] != '\0') ? zh : en;
}
}  // namespace

MtAacStateMachine::MtAacStateMachine()
    : profileIndex_(2 < MT_PROFILE_COUNT ? 2 : 0),
      layoutOverride_(LAYOUT_INDUSTRIAL_LIST),
      darkTheme_(true),
      locale_(LANG_EN),
      researchMode_(false),
      screen_(SCR_L1_CATEGORIES),
      returnScreen_(SCR_L1_CATEGORIES),
      activeL1Idx_(0),
      activeL2Idx_(0),
      pageIndex_(0),
      focusIndex_(0),
      activePhraseIdx_(0),
      confirmPending_(false),
      confirmFocusIndex_(0),
      pendingId_(nullptr),
      pendingLabel_(nullptr),
      pendingSpeech_(nullptr),
      pendingPhraseIdx_(-1),
      pendingIsL4_(false),
      pendingIsRepair_(false),
      pausedDisconnected_(false),
      historyCount_(0),
      statusMsg_("MuscleTalk v0.5.0") {
  titleBuf_[0] = '\0';
  pageLabelBuf_[0] = '\0';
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
    for (size_t i = 0; i < MT_L4_STUB_COUNT; ++i) {
      const MtL4StubTemplate& tpl = MT_L4_STUBS[i];
      const char* pfx = pick(locale_, tpl.prefixEn, tpl.prefixZh);
      const char* sfx = pick(locale_, tpl.suffixEn, tpl.suffixZh);
      if (pfx && pfx[0] != '\0') {
        if (locale_ == LANG_EN &&
            !(baseSpeech[0] == 'I' &&
              (baseSpeech[1] == ' ' || baseSpeech[1] == '\''))) {
          const char lowered =
              static_cast<char>(tolower(static_cast<unsigned char>(baseSpeech[0])));
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%s%c%s",
                   pfx, lowered, baseSpeech + 1);
        } else {
          snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%s%s",
                   pfx, baseSpeech);
        }
      } else {
        snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%s%s",
                 baseSpeech, sfx ? sfx : "");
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
    confirmFocusIndex_ = (confirmFocusIndex_ == 0) ? 1 : 0;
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
    confirmFocusIndex_ = (confirmFocusIndex_ == 0) ? 1 : 0;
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
    screen_ = SCR_FOLLOWUP_VIEW;
    pageIndex_ = 0;
    focusIndex_ = 0;
  } else if (isRepair) {
    screen_ = returnScreen_;
    pageIndex_ = 0;
    focusIndex_ = 0;
  } else if (isL4) {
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
      }
      return nullptr;

    case TGT_L4_OPEN:
      if (tgt.refIndex < MT_L3_COUNT) {
        activePhraseIdx_ = static_cast<int32_t>(tgt.refIndex);
        screen_ = SCR_L4_EXTENDED;
        pageIndex_ = 0;
        focusIndex_ = 0;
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

      // L4 candidates and original fallback from L4 ALWAYS require confirmation before speech
      if (isL4 || tgt.kind == TGT_L4_ORIGINAL || requiresConfirmation()) {
        confirmPending_ = true;
        confirmFocusIndex_ = 0;
        pendingId_ = tgt.id;
        pendingLabel_ = tgt.label;
        snprintf(pendingSpeechBuf_, sizeof(pendingSpeechBuf_), "%s",
                 tgt.speech ? tgt.speech : tgt.label);
        pendingSpeech_ = pendingSpeechBuf_;
        pendingPhraseIdx_ = srcPhrase;
        pendingIsL4_ = isL4;
        pendingIsRepair_ = isRep;
        return nullptr;
      }
      return commitUtterance(tgt.id, tgt.label, tgt.speech, srcPhrase, isL4, isRep);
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
