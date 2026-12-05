#pragma once
#include <stdint.h>
#ifdef MT_TEST_OVER_256
#include "../test/over_256_fixture/shared_aac_data.h"
#else
#include "shared_aac_data.h"
#endif

enum MtScreenId : uint8_t {
  SCR_L1_CATEGORIES = 0,
  SCR_L2_SUBCATEGORIES = 1,
  SCR_L3_EXPRESSIONS = 2,
  SCR_L4_EXTENDED = 3,
  SCR_FOLLOWUP_VIEW = 4,
  SCR_REPAIR_VIEW = 5,
  SCR_FAVOURITES_VIEW = 6,
  SCR_SETTINGS = 7
};

enum MtTargetKind : uint8_t {
  TGT_L1_ITEM = 0,
  TGT_FAVOURITES_HUB = 1,
  TGT_SETTINGS_OPEN = 2,
  TGT_SETTING_ACTION = 3,
  TGT_L2_ITEM = 4,
  TGT_L3_ITEM = 5,
  TGT_L4_OPEN = 6,
  TGT_L4_CANDIDATE = 7,
  TGT_L4_ORIGINAL = 8,
  TGT_L4_CANCEL = 9,
  TGT_FOLLOWUP_ITEM = 10,
  TGT_REPAIR_ITEM = 11,
  TGT_PAGE_NEXT = 12,
  TGT_DOCK_BACK = 13,
  TGT_DOCK_QUICK = 14,
  TGT_DOCK_UNDO = 15,
  TGT_DOCK_REPAIR = 16,
  TGT_DOCK_HOME = 17
};

enum MtSettingItem : uint8_t {
  SET_THEME = 0,
  SET_LAYOUT = 1,
  SET_LANG = 2,
  SET_PROFILE = 3
};

struct MtScanTarget {
  MtTargetKind kind;
  uint16_t refIndex;
  const char* id;
  const char* label;
  const char* sublabel;
  const char* valueBadge;
  const char* speech;
  const char* levelTag;
  MtIconId icon;
  MtAccent accent;
  bool isDock;
};

class MtAacStateMachine {
public:
  static constexpr size_t MAX_TARGETS = 24;
  static constexpr size_t MAX_DOCK_SLOTS = 5;
  static constexpr size_t MAX_CONTENT_TARGETS = MAX_TARGETS - MAX_DOCK_SLOTS;
  static constexpr size_t MAX_HISTORY = 12;

  MtAacStateMachine();

  void setProfileIndex(uint8_t idx);
  uint8_t profileIndex() const { return profileIndex_; }
  const MtProfilePreset& activeProfile() const { return MT_PROFILES[profileIndex_]; }

  void toggleTheme() { darkTheme_ = !darkTheme_; }
  bool isDarkTheme() const { return darkTheme_; }
  const MtThemePalette& theme() const {
    return darkTheme_ ? MT_THEME_DARK : MT_THEME_LIGHT;
  }

  void cycleLocale() {
    locale_ = static_cast<MtLangLocale>((locale_ + 1) % LANG_COUNT);
  }
  void setLocale(MtLangLocale loc) { locale_ = loc; }
  MtLangLocale locale() const { return locale_; }

  void cycleLayout();
  MtUiLayout activeLayout() const { return layoutOverride_; }

  void setResearchMode(bool enabled) { researchMode_ = enabled; }
  bool isResearchMode() const { return researchMode_; }
  bool requiresConfirmation() const {
    return activeProfile().explicitConfirmation || researchMode_;
  }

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

  void stepNext();
  void stepPrevious();
  const char* selectFocused();
  const char* activateTargetAt(uint8_t targetIdx);
  const char* confirmModalDirect(bool confirm);
  void goBack();
  void jumpQuickTalk();
  void undoLast();
  void openRepair();
  void openSettings();
  void goHome();

private:
  const char* activateTarget(const MtScanTarget& tgt);
  const char* commitUtterance(const char* id,
                              const char* label,
                              const char* speech,
                              int32_t sourcePhraseIdx,
                              bool isL4,
                              bool isRepair);
  void syncFocusedPhrase(const MtScanTarget targets[MAX_TARGETS],
                         size_t count,
                         uint8_t nextFocus);

  uint8_t profileIndex_;
  MtUiLayout layoutOverride_;
  bool darkTheme_;
  MtLangLocale locale_;
  bool researchMode_;

  MtScreenId screen_;
  MtScreenId returnScreen_;
  uint16_t activeL1Idx_;
  uint16_t activeL2Idx_;
  uint8_t pageIndex_;
  uint8_t focusIndex_;
  int32_t activePhraseIdx_;

  bool confirmPending_;
  uint8_t confirmFocusIndex_;
  const char* pendingId_;
  const char* pendingLabel_;
  const char* pendingSpeech_;
  int32_t pendingPhraseIdx_;
  bool pendingIsL4_;
  bool pendingIsRepair_;

  bool pausedDisconnected_;

  struct HistoryItem {
    const char* id;
    const char* label;
    char speechBuf[160];
  };
  HistoryItem history_[MAX_HISTORY];
  uint8_t historyCount_;
  const char* statusMsg_;

  mutable char titleBuf_[48];
  mutable char pageLabelBuf_[32];
  mutable char l4SpeechBufs_[MT_L4_STUB_COUNT][160];
  char pendingSpeechBuf_[160];
};
