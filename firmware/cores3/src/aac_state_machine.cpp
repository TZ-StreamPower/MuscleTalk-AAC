#include "aac_state_machine.h"
#include <ctype.h>
#include <stdio.h>
#include <string.h>

MtAacStateMachine::MtAacStateMachine()
    : profileIndex_(1 < MT_PROFILE_COUNT ? 1 : 0),
      layoutOverride_(MT_PROFILES[1 < MT_PROFILE_COUNT ? 1 : 0].uiLayout),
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
      statusMsg_("L1 Categories - Select a domain") {
  titleBuf_[0] = '\0';
  pageLabelBuf_[0] = '\0';
  pendingSpeechBuf_[0] = '\0';
}

void MtAacStateMachine::setProfileIndex(uint8_t idx) {
  if (MT_PROFILE_COUNT == 0) return;
  profileIndex_ = static_cast<uint8_t>(idx % MT_PROFILE_COUNT);
  layoutOverride_ = MT_PROFILES[profileIndex_].uiLayout;
  statusMsg_ = MT_PROFILES[profileIndex_].name;
}

void MtAacStateMachine::cycleLayout() {
  layoutOverride_ = static_cast<MtUiLayout>((layoutOverride_ + 1) % LAYOUT_COUNT);
  statusMsg_ = (layoutOverride_ == LAYOUT_CAROUSEL)
                   ? "Layout: Carousel"
                   : (layoutOverride_ == LAYOUT_SINGLE_FOCUS)
                         ? "Layout: Single Focus"
                         : "Layout: 2x2 Grid";
  pageIndex_ = 0;
  focusIndex_ = 0;
}

void MtAacStateMachine::setPausedDisconnected(bool paused) {
  pausedDisconnected_ = paused;
  statusMsg_ = paused ? "Disconnected - Paused safely" : "Connected - Send REST to re-arm";
}

const char* MtAacStateMachine::statusLine() const {
  if (screen_ == SCR_L4_EXTENDED) {
    return "L4 Offline Stub (LLM Reserved)";
  }
  if (historyCount_ > 0) {
    return history_[historyCount_ - 1].speechBuf;
  }
  return statusMsg_;
}

const char* MtAacStateMachine::screenTitle() const {
  switch (screen_) {
    case SCR_L1_CATEGORIES:
      return "L1 . Categories";
    case SCR_L2_SUBCATEGORIES:
      snprintf(titleBuf_, sizeof(titleBuf_), "L2 . %s",
               MT_L1_CATEGORIES[activeL1Idx_ % MT_L1_COUNT].label);
      return titleBuf_;
    case SCR_L3_EXPRESSIONS:
      snprintf(titleBuf_, sizeof(titleBuf_), "L3 . %s",
               MT_L2_SUBCATEGORIES[activeL2Idx_ % MT_L2_COUNT].shortLabel);
      return titleBuf_;
    case SCR_L4_EXTENDED:
      return "L4 . Extended";
    case SCR_FOLLOWUP_VIEW:
      return "Follow-ups";
    case SCR_FAVOURITES_VIEW:
      return "* Favourites";
    case SCR_REPAIR_VIEW:
      return "Conversation Repair";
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
      pushContent({TGT_L1_ITEM,
                   static_cast<uint8_t>(i),
                   MT_L1_CATEGORIES[i].id,
                   MT_L1_CATEGORIES[i].label,
                   MT_L1_CATEGORIES[i].subtitle,
                   nullptr,
                   "L1",
                   MT_L1_CATEGORIES[i].icon,
                   MT_L1_CATEGORIES[i].accent,
                   false});
    }
    pushContent({TGT_FAVOURITES_HUB,
                 0,
                 "favourites",
                 "Favourites",
                 "Starred expressions",
                 nullptr,
                 "FAV",
                 ICON_STAR,
                 ACCENT_TERRACOTTA,
                 false});
  } else if (screen_ == SCR_L2_SUBCATEGORIES) {
    const uint8_t safeL1 = static_cast<uint8_t>(activeL1Idx_ % MT_L1_COUNT);
    const MtAccent acc = MT_L1_CATEGORIES[safeL1].accent;
    for (size_t i = 0; i < MT_L2_COUNT; ++i) {
      if (MT_L2_SUBCATEGORIES[i].l1Index == safeL1) {
        pushContent({TGT_L2_ITEM,
                     static_cast<uint8_t>(i),
                     MT_L2_SUBCATEGORIES[i].id,
                     MT_L2_SUBCATEGORIES[i].shortLabel,
                     MT_L2_SUBCATEGORIES[i].label,
                     nullptr,
                     "L2",
                     MT_L2_SUBCATEGORIES[i].icon,
                     acc,
                     false});
      }
    }
  } else if (screen_ == SCR_L3_EXPRESSIONS || screen_ == SCR_FAVOURITES_VIEW) {
    const uint8_t safeL2 = static_cast<uint8_t>(activeL2Idx_ % MT_L2_COUNT);
    int16_t firstMatchIdx = -1;
    bool activeMatches = false;

    for (size_t i = 0; i < MT_L3_COUNT; ++i) {
      const bool ok = (screen_ == SCR_FAVOURITES_VIEW)
                          ? MT_L3_PHRASES[i].defaultFavourite
                          : (MT_L3_PHRASES[i].l2Index == safeL2);
      if (!ok) continue;
      if (firstMatchIdx < 0) firstMatchIdx = static_cast<int16_t>(i);
      if (static_cast<int16_t>(i) == activePhraseIdx_) activeMatches = true;

      const MtAccent acc =
          (screen_ == SCR_FAVOURITES_VIEW)
              ? ACCENT_TERRACOTTA
              : MT_L1_CATEGORIES[MT_L3_PHRASES[i].l1Index % MT_L1_COUNT].accent;
      pushContent({TGT_L3_ITEM,
                   static_cast<uint8_t>(i),
                   MT_L3_PHRASES[i].id,
                   MT_L3_PHRASES[i].label,
                   MT_L3_PHRASES[i].speech,
                   MT_L3_PHRASES[i].speech,
                   "L3",
                   MT_L3_PHRASES[i].icon,
                   acc,
                   false});
    }

    const int16_t seedIdx = activeMatches ? activePhraseIdx_ : firstMatchIdx;
    if (seedIdx >= 0 && seedIdx < static_cast<int16_t>(MT_L3_COUNT) &&
        MT_L3_PHRASES[seedIdx].l4Extendable) {
      pushContent({TGT_L4_OPEN,
                   static_cast<uint8_t>(seedIdx),
                   "l4-open",
                   "Extend (L4)",
                   MT_L3_PHRASES[seedIdx].label,
                   nullptr,
                   "L4",
                   ICON_SPARK,
                   ACCENT_MUTED_BLUE,
                   false});
    }
  } else if (screen_ == SCR_L4_EXTENDED && activePhraseIdx_ >= 0 &&
             activePhraseIdx_ < static_cast<int16_t>(MT_L3_COUNT)) {
    const MtL3Phrase& seed = MT_L3_PHRASES[activePhraseIdx_];
    for (size_t i = 0; i < MT_L4_STUB_COUNT; ++i) {
      const MtL4StubTemplate& tpl = MT_L4_STUBS[i];
      if (tpl.prefix && tpl.prefix[0] != '\0') {
        char lowered = seed.speech[0];
        if (!(seed.speech[0] == 'I' &&
              (seed.speech[1] == ' ' || seed.speech[1] == '\''))) {
          lowered = static_cast<char>(tolower(static_cast<unsigned char>(seed.speech[0])));
        }
        snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%s%c%s",
                 tpl.prefix, lowered, seed.speech + 1);
      } else {
        snprintf(l4SpeechBufs_[i], sizeof(l4SpeechBufs_[i]), "%s%s",
                 seed.speech, tpl.suffix ? tpl.suffix : "");
      }
      pushContent({TGT_L4_CANDIDATE,
                   static_cast<uint8_t>(i),
                   tpl.id,
                   tpl.label,
                   l4SpeechBufs_[i],
                   l4SpeechBufs_[i],
                   "L4",
                   tpl.icon,
                   ACCENT_MUTED_BLUE,
                   false});
    }
  } else if (screen_ == SCR_FOLLOWUP_VIEW && activePhraseIdx_ >= 0 &&
             activePhraseIdx_ < static_cast<int16_t>(MT_L3_COUNT)) {
    const MtL3Phrase& seed = MT_L3_PHRASES[activePhraseIdx_];
    const MtAccent acc = MT_L1_CATEGORIES[seed.l1Index % MT_L1_COUNT].accent;
    for (uint8_t i = 0; i < seed.followUpCount && i < MT_MAX_FOLLOWUPS; ++i) {
      pushContent({TGT_FOLLOWUP_ITEM,
                   i,
                   seed.followUps[i].id,
                   seed.followUps[i].label,
                   seed.followUps[i].speech,
                   seed.followUps[i].speech,
                   "L3",
                   seed.followUps[i].icon,
                   acc,
                   false});
    }
    if (seed.l4Extendable) {
      pushContent({TGT_L4_OPEN,
                   static_cast<uint8_t>(activePhraseIdx_),
                   "l4-fu",
                   "Extend (L4)",
                   "Offline L4 variations",
                   nullptr,
                   "L4",
                   ICON_SPARK,
                   ACCENT_MUTED_BLUE,
                   false});
    }
    pushContent({TGT_DOCK_BACK,
                 0,
                 "same-topic",
                 "Same topic",
                 "Back to L3 board",
                 nullptr,
                 "L3",
                 ICON_BACK,
                 ACCENT_STONE,
                 false});
  } else if (screen_ == SCR_REPAIR_VIEW) {
    for (uint8_t i = 0; i < MT_REPAIR_COUNT; ++i) {
      pushContent({TGT_REPAIR_ITEM,
                   i,
                   MT_REPAIR_PHRASES[i].id,
                   MT_REPAIR_PHRASES[i].label,
                   MT_REPAIR_PHRASES[i].speech,
                   MT_REPAIR_PHRASES[i].speech,
                   "REP",
                   MT_REPAIR_PHRASES[i].icon,
                   ACCENT_TERRACOTTA,
                   false});
    }
  }

  // Apply 2x2 Grid pagination when activeLayout == LAYOUT_GRID_2X2 and contentCount > 4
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
                "Next page",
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

  // Persistent Bottom Utility Dock (Quick Talk, Back, Undo, Repair, Home)
  if (screen_ == SCR_L1_CATEGORIES) {
    out[n++] = {TGT_DOCK_QUICK, 0, "dock-quick", "Quick", nullptr, nullptr, nullptr, ICON_SPEECH, ACCENT_TERRACOTTA, true};
    out[n++] = {TGT_DOCK_UNDO, 0, "dock-undo", "Undo", nullptr, nullptr, nullptr, ICON_UNDO, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_REPAIR, 0, "dock-repair", "Repair", nullptr, nullptr, nullptr, ICON_QUESTION, ACCENT_TERRACOTTA, true};
  } else {
    out[n++] = {TGT_DOCK_BACK, 0, "dock-back", "Back", nullptr, nullptr, nullptr, ICON_BACK, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_QUICK, 0, "dock-quick", "Quick", nullptr, nullptr, nullptr, ICON_SPEECH, ACCENT_TERRACOTTA, true};
    out[n++] = {TGT_DOCK_UNDO, 0, "dock-undo", "Undo", nullptr, nullptr, nullptr, ICON_UNDO, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_REPAIR, 0, "dock-repair", "Repair", nullptr, nullptr, nullptr, ICON_QUESTION, ACCENT_TERRACOTTA, true};
    out[n++] = {TGT_DOCK_HOME, 0, "dock-home", "Home", nullptr, nullptr, nullptr, ICON_HOME, ACCENT_STONE, true};
  }
  return n;
}

void MtAacStateMachine::syncFocusedPhrase(
    const MtScanTarget targets[MAX_TARGETS],
    size_t count,
    uint8_t nextFocus) {
  if (nextFocus < count && targets[nextFocus].kind == TGT_L3_ITEM) {
    activePhraseIdx_ = static_cast<int16_t>(targets[nextFocus].refIndex);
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
  // Reliability Fix #4: Never allow direct background activation while confirm modal is open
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
                                               int16_t sourcePhraseIdx,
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

  if (sourcePhraseIdx >= 0 && sourcePhraseIdx < static_cast<int16_t>(MT_L3_COUNT) &&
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
      activeL1Idx_ = static_cast<uint8_t>(tgt.refIndex % MT_L1_COUNT);
      for (size_t i = 0; i < MT_L2_COUNT; ++i) {
        if (MT_L2_SUBCATEGORIES[i].l1Index == activeL1Idx_) {
          activeL2Idx_ = static_cast<uint8_t>(i);
          break;
        }
      }
      screen_ = SCR_L2_SUBCATEGORIES;
      pageIndex_ = 0;
      focusIndex_ = 0;
      statusMsg_ = "L2 Subcategories";
      return nullptr;

    case TGT_L2_ITEM:
      activeL2Idx_ = static_cast<uint8_t>(tgt.refIndex % MT_L2_COUNT);
      for (size_t i = 0; i < MT_L3_COUNT; ++i) {
        if (MT_L3_PHRASES[i].l2Index == activeL2Idx_) {
          activePhraseIdx_ = static_cast<int16_t>(i);
          break;
        }
      }
      screen_ = SCR_L3_EXPRESSIONS;
      pageIndex_ = 0;
      focusIndex_ = 0;
      statusMsg_ = "L3 Expressions";
      return nullptr;

    case TGT_FAVOURITES_HUB:
      screen_ = SCR_FAVOURITES_VIEW;
      pageIndex_ = 0;
      focusIndex_ = 0;
      statusMsg_ = "Starred favourites";
      return nullptr;

    case TGT_L4_OPEN:
      if (tgt.refIndex < MT_L3_COUNT) {
        activePhraseIdx_ = static_cast<int16_t>(tgt.refIndex);
        screen_ = SCR_L4_EXTENDED;
        pageIndex_ = 0;
        focusIndex_ = 0;
      }
      return nullptr;

    case TGT_PAGE_NEXT:
      pageIndex_ = static_cast<uint8_t>(
          (pageIndex_ + 1) % (tgt.refIndex > 0 ? tgt.refIndex : 1));
      focusIndex_ = 0;
      return nullptr;

    case TGT_L3_ITEM:
    case TGT_L4_CANDIDATE:
    case TGT_FOLLOWUP_ITEM:
    case TGT_REPAIR_ITEM: {
      const int16_t srcPhrase =
          (tgt.kind == TGT_L3_ITEM) ? static_cast<int16_t>(tgt.refIndex) : -1;
      const bool isL4 = (tgt.kind == TGT_L4_CANDIDATE);
      const bool isRep = (tgt.kind == TGT_REPAIR_ITEM);

      if (requiresConfirmation()) {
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
    statusMsg_ = "Cancelled";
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
  statusMsg_ = "Quick Talk - Immediate replies";
}

void MtAacStateMachine::undoLast() {
  if (confirmPending_) {
    confirmPending_ = false;
    statusMsg_ = "Cancelled pending phrase";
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
  statusMsg_ = "Conversation Repair";
}

void MtAacStateMachine::goHome() {
  confirmPending_ = false;
  screen_ = SCR_L1_CATEGORIES;
  pageIndex_ = 0;
  focusIndex_ = 0;
  statusMsg_ = "L1 Categories";
}
