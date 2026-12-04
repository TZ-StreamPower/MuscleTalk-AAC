#pragma once
#include <stdint.h>
#include "shared_aac_data.h"

enum MtScreenId : uint8_t {
  SCR_HOME_HUB = 0,
  SCR_CATEGORY_GRID = 1,
  SCR_FOLLOWUP_GRID = 2,
  SCR_REPAIR_GRID = 3,
  SCR_FAVOURITES_GRID = 4
};

enum MtTargetKind : uint8_t {
  TGT_SCENARIO = 0,
  TGT_FAVOURITES_HUB = 1,
  TGT_PHRASE = 2,
  TGT_FOLLOWUP = 3,
  TGT_REPAIR_ITEM = 4,
  TGT_PAGE_NEXT = 5,
  TGT_DOCK_BACK = 6,
  TGT_DOCK_UNDO = 7,
  TGT_DOCK_REPAIR = 8,
  TGT_DOCK_HOME = 9
};

struct MtScanTarget {
  MtTargetKind kind;
  uint8_t refIndex;
  const char* id;
  const char* label;
  const char* speech;
  MtIconId icon;
  MtAccent accent;
  bool isDock;
};

class MtAacStateMachine {
public:
  static constexpr size_t MAX_TARGETS = 10;
  static constexpr size_t MAX_HISTORY = 12;

  MtAacStateMachine();

  void setProfileIndex(uint8_t idx);
  uint8_t profileIndex() const { return profileIndex_; }
  const MtProfilePreset& activeProfile() const { return MT_PROFILES[profileIndex_]; }

  void setPausedDisconnected(bool paused);
  bool isPausedDisconnected() const { return pausedDisconnected_; }

  MtScreenId screen() const { return screen_; }
  uint8_t focusIndex() const { return focusIndex_; }
  bool hasPendingConfirm() const { return confirmPending_; }
  uint8_t confirmFocusIndex() const { return confirmFocusIndex_; }
  const char* pendingConfirmSpeech() const { return pendingSpeech_; }
  const char* statusLine() const;
  const char* screenTitle() const;

  size_t buildTargets(MtScanTarget outTargets[MAX_TARGETS]) const;

  // Deterministic transitions; returns phrase ID if an utterance was committed to speak
  void stepNext();
  const char* selectFocused();
  const char* activateTargetAt(uint8_t targetIdx);
  const char* confirmModalDirect(bool confirm);
  void goBack();
  void undoLast();
  void openRepair();
  void goHome();

private:
  const char* activateTarget(const MtScanTarget& tgt);
  const char* commitUtterance(const char* id,
                              const char* label,
                              const char* speech,
                              int16_t sourcePhraseIdx,
                              bool isRepair);

  uint8_t profileIndex_;
  MtScreenId screen_;
  MtScreenId returnScreen_;
  uint8_t activeScenarioIdx_;
  uint8_t pageIndex_;
  uint8_t focusIndex_;
  int16_t activePhraseIdx_;

  bool confirmPending_;
  uint8_t confirmFocusIndex_;
  const char* pendingId_;
  const char* pendingLabel_;
  const char* pendingSpeech_;
  int16_t pendingPhraseIdx_;
  bool pendingIsRepair_;

  bool pausedDisconnected_;

  struct HistoryItem {
    const char* id;
    const char* label;
    const char* speech;
  };
  HistoryItem history_[MAX_HISTORY];
  uint8_t historyCount_;
  const char* statusMsg_;
  mutable char pageLabelBuf_[20];
};
