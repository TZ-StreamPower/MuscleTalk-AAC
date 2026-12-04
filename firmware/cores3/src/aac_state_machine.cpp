#include "aac_state_machine.h"
#include <stdio.h>

MtAacStateMachine::MtAacStateMachine()
    : profileIndex_(0),
      screen_(SCR_HOME_HUB),
      returnScreen_(SCR_HOME_HUB),
      activeScenarioIdx_(0),
      pageIndex_(0),
      focusIndex_(0),
      activePhraseIdx_(-1),
      confirmPending_(false),
      confirmFocusIndex_(0),
      pendingId_(nullptr),
      pendingLabel_(nullptr),
      pendingSpeech_(nullptr),
      pendingPhraseIdx_(-1),
      pendingIsRepair_(false),
      pausedDisconnected_(false),
      historyCount_(0),
      statusMsg_("OPEN: Next  |  CLOSE: Select") {
  pageLabelBuf_[0] = '\0';
}

void MtAacStateMachine::setProfileIndex(uint8_t idx) {
  profileIndex_ = static_cast<uint8_t>(idx % MT_PROFILE_COUNT);
  statusMsg_ = MT_PROFILES[profileIndex_].name;
}

void MtAacStateMachine::setPausedDisconnected(bool paused) {
  pausedDisconnected_ = paused;
  statusMsg_ = paused ? "BLE link lost - Scanning paused" : "BLE connected - Resumed";
}

const char* MtAacStateMachine::statusLine() const {
  if (historyCount_ > 0) {
    return history_[historyCount_ - 1].speech;
  }
  return statusMsg_;
}

const char* MtAacStateMachine::screenTitle() const {
  switch (screen_) {
    case SCR_HOME_HUB:
      return "MuscleTalk Scenarios";
    case SCR_FAVOURITES_GRID:
      return "* Favourites";
    case SCR_REPAIR_GRID:
      return "Conversation Repair";
    case SCR_FOLLOWUP_GRID:
      return (activePhraseIdx_ >= 0) ? MT_PHRASES[activePhraseIdx_].label : "Follow-up";
    case SCR_CATEGORY_GRID:
      return MT_SCENARIOS[activeScenarioIdx_ % MT_SCENARIO_COUNT].label;
  }
  return "MuscleTalk";
}

size_t MtAacStateMachine::buildTargets(MtScanTarget out[MAX_TARGETS]) const {
  size_t n = 0;

  if (screen_ == SCR_HOME_HUB) {
    for (size_t i = 0; i < MT_SCENARIO_COUNT; ++i) {
      out[n++] = {TGT_SCENARIO,
                  static_cast<uint8_t>(i),
                  MT_SCENARIOS[i].id,
                  MT_SCENARIOS[i].label,
                  nullptr,
                  MT_SCENARIOS[i].icon,
                  MT_SCENARIOS[i].accent,
                  false};
    }
    out[n++] = {TGT_FAVOURITES_HUB,
                0,
                "favourites",
                "Favourites",
                nullptr,
                ICON_HEART,
                ACCENT_TERRACOTTA,
                false};
    out[n++] = {TGT_DOCK_UNDO, 0, "dock-undo", "Undo", nullptr, ICON_UNDO, ACCENT_STONE, true};
    out[n++] = {TGT_DOCK_REPAIR, 0, "dock-repair", "Repair", nullptr, ICON_QUESTION, ACCENT_TERRACOTTA, true};
    return n;
  }

  if (screen_ == SCR_CATEGORY_GRID || screen_ == SCR_FAVOURITES_GRID) {
    uint8_t matching[MT_PHRASE_COUNT];
    size_t matchCount = 0;
    for (size_t i = 0; i < MT_PHRASE_COUNT; ++i) {
      const bool ok = (screen_ == SCR_FAVOURITES_GRID)
                          ? MT_PHRASES[i].defaultFavourite
                          : (MT_PHRASES[i].scenarioIndex == activeScenarioIdx_);
      if (ok) {
        matching[matchCount++] = static_cast<uint8_t>(i);
      }
    }

    const MtAccent acc = (screen_ == SCR_FAVOURITES_GRID)
                             ? ACCENT_TERRACOTTA
                             : MT_SCENARIOS[activeScenarioIdx_].accent;

    if (matchCount <= 4) {
      for (size_t i = 0; i < matchCount; ++i) {
        const uint8_t pIdx = matching[i];
        out[n++] = {TGT_PHRASE,
                    pIdx,
                    MT_PHRASES[pIdx].id,
                    MT_PHRASES[pIdx].label,
                    MT_PHRASES[pIdx].speech,
                    MT_PHRASES[pIdx].icon,
                    acc,
                    false};
      }
    } else {
      const size_t totalPages = (matchCount + 2) / 3;
      const size_t pg = pageIndex_ % totalPages;
      const size_t start = pg * 3;
      for (size_t i = start; i < start + 3 && i < matchCount; ++i) {
        const uint8_t pIdx = matching[i];
        out[n++] = {TGT_PHRASE,
                    pIdx,
                    MT_PHRASES[pIdx].id,
                    MT_PHRASES[pIdx].label,
                    MT_PHRASES[pIdx].speech,
                    MT_PHRASES[pIdx].icon,
                    acc,
                    false};
      }
      snprintf(pageLabelBuf_, sizeof(pageLabelBuf_), "More (%u/%u)",
               static_cast<unsigned>(pg + 1), static_cast<unsigned>(totalPages));
      out[n++] = {TGT_PAGE_NEXT,
                  static_cast<uint8_t>(totalPages),
                  "page-next",
                  pageLabelBuf_,
                  nullptr,
                  ICON_COMPASS,
                  ACCENT_STONE,
                  false};
    }
  } else if (screen_ == SCR_FOLLOWUP_GRID && activePhraseIdx_ >= 0) {
    const MtPhrase& ph = MT_PHRASES[activePhraseIdx_];
    const MtAccent acc = MT_SCENARIOS[ph.scenarioIndex].accent;
    for (uint8_t i = 0; i < 3; ++i) {
      out[n++] = {TGT_FOLLOWUP,
                  i,
                  ph.followUps[i].id,
                  ph.followUps[i].label,
                  ph.followUps[i].speech,
                  ph.followUps[i].icon,
                  acc,
                  false};
    }
    out[n++] = {TGT_DOCK_BACK,
                0,
                "same-topic",
                "Same topic",
                nullptr,
                ICON_UNDO,
                ACCENT_STONE,
                false};
  } else if (screen_ == SCR_REPAIR_GRID) {
    for (uint8_t i = 0; i < MT_REPAIR_COUNT && i < 4; ++i) {
      out[n++] = {TGT_REPAIR_ITEM,
                  i,
                  MT_REPAIR_PHRASES[i].id,
                  MT_REPAIR_PHRASES[i].label,
                  MT_REPAIR_PHRASES[i].speech,
                  MT_REPAIR_PHRASES[i].icon,
                  ACCENT_TERRACOTTA,
                  false};
    }
  }

  out[n++] = {TGT_DOCK_BACK, 0, "dock-back", "Back", nullptr, ICON_UNDO, ACCENT_STONE, true};
  out[n++] = {TGT_DOCK_UNDO, 0, "dock-undo", "Undo", nullptr, ICON_CLOCK, ACCENT_STONE, true};
  out[n++] = {TGT_DOCK_REPAIR, 0, "dock-repair", "Repair", nullptr, ICON_QUESTION, ACCENT_TERRACOTTA, true};
  out[n++] = {TGT_DOCK_HOME, 0, "dock-home", "Home", nullptr, ICON_SPEECH, ACCENT_STONE, true};
  return n;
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
}

const char* MtAacStateMachine::selectFocused() {
  if (confirmPending_) {
    return confirmModalDirect(confirmFocusIndex_ == 0);
  }

  MtScanTarget targets[MAX_TARGETS];
  const size_t count = buildTargets(targets);
  if (count == 0) return nullptr;
  return activateTarget(targets[focusIndex_ % count]);
}

const char* MtAacStateMachine::activateTargetAt(uint8_t targetIdx) {
  MtScanTarget targets[MAX_TARGETS];
  const size_t count = buildTargets(targets);
  if (targetIdx >= count) return nullptr;
  focusIndex_ = targetIdx;
  return activateTarget(targets[targetIdx]);
}

const char* MtAacStateMachine::confirmModalDirect(bool confirm) {
  if (!confirmPending_) return nullptr;
  confirmPending_ = false;
  if (!confirm) {
    statusMsg_ = "Selection cancelled";
    return nullptr;
  }
  return commitUtterance(pendingId_, pendingLabel_, pendingSpeech_,
                         pendingPhraseIdx_, pendingIsRepair_);
}

const char* MtAacStateMachine::commitUtterance(const char* id,
                                               const char* label,
                                               const char* speech,
                                               int16_t sourcePhraseIdx,
                                               bool isRepair) {
  if (historyCount_ < MAX_HISTORY) {
    history_[historyCount_++] = {id, label, speech};
  } else {
    for (uint8_t i = 1; i < MAX_HISTORY; ++i) {
      history_[i - 1] = history_[i];
    }
    history_[MAX_HISTORY - 1] = {id, label, speech};
  }

  if (sourcePhraseIdx >= 0) {
    activePhraseIdx_ = sourcePhraseIdx;
    screen_ = SCR_FOLLOWUP_GRID;
    focusIndex_ = 0;
  } else if (isRepair) {
    screen_ = returnScreen_;
    focusIndex_ = 0;
  } else {
    focusIndex_ = 0;
  }
  return id;
}

const char* MtAacStateMachine::activateTarget(const MtScanTarget& tgt) {
  switch (tgt.kind) {
    case TGT_SCENARIO:
      activeScenarioIdx_ = tgt.refIndex;
      screen_ = SCR_CATEGORY_GRID;
      pageIndex_ = 0;
      focusIndex_ = 0;
      statusMsg_ = "Select a phrase";
      return nullptr;

    case TGT_FAVOURITES_HUB:
      screen_ = SCR_FAVOURITES_GRID;
      pageIndex_ = 0;
      focusIndex_ = 0;
      statusMsg_ = "Starred favourites";
      return nullptr;

    case TGT_PAGE_NEXT:
      pageIndex_ = static_cast<uint8_t>((pageIndex_ + 1) %
                                        (tgt.refIndex > 0 ? tgt.refIndex : 1));
      focusIndex_ = 0;
      return nullptr;

    case TGT_PHRASE:
    case TGT_FOLLOWUP:
    case TGT_REPAIR_ITEM: {
      const int16_t srcPhrase =
          (tgt.kind == TGT_PHRASE) ? static_cast<int16_t>(tgt.refIndex) : -1;
      const bool isRep = (tgt.kind == TGT_REPAIR_ITEM);

      if (activeProfile().explicitConfirmation) {
        confirmPending_ = true;
        confirmFocusIndex_ = 0;
        pendingId_ = tgt.id;
        pendingLabel_ = tgt.label;
        pendingSpeech_ = tgt.speech;
        pendingPhraseIdx_ = srcPhrase;
        pendingIsRepair_ = isRep;
        return nullptr;
      }
      return commitUtterance(tgt.id, tgt.label, tgt.speech, srcPhrase, isRep);
    }

    case TGT_DOCK_BACK:
      goBack();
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
  if (screen_ == SCR_REPAIR_GRID) {
    screen_ = returnScreen_;
    focusIndex_ = 0;
    return;
  }
  if (screen_ == SCR_FOLLOWUP_GRID) {
    screen_ = SCR_CATEGORY_GRID;
    focusIndex_ = 0;
    return;
  }
  screen_ = SCR_HOME_HUB;
  pageIndex_ = 0;
  focusIndex_ = 0;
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
    if (screen_ == SCR_FOLLOWUP_GRID) {
      screen_ = SCR_CATEGORY_GRID;
      focusIndex_ = 0;
    }
  } else {
    statusMsg_ = "Nothing to undo";
  }
}

void MtAacStateMachine::openRepair() {
  if (screen_ != SCR_REPAIR_GRID) {
    returnScreen_ = screen_;
  }
  confirmPending_ = false;
  screen_ = SCR_REPAIR_GRID;
  focusIndex_ = 0;
  statusMsg_ = "Conversation Repair";
}

void MtAacStateMachine::goHome() {
  confirmPending_ = false;
  screen_ = SCR_HOME_HUB;
  pageIndex_ = 0;
  focusIndex_ = 0;
  statusMsg_ = "OPEN: Next  |  CLOSE: Select";
}
