#pragma once
#include <stdio.h>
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
  TGT_L4_MODE = 10,
  TGT_L4_FRAGMENT = 11,
  TGT_FOLLOWUP_ITEM = 12,
  TGT_REPAIR_ITEM = 13,
  TGT_PAGE_NEXT = 14,
  TGT_DOCK_BACK = 15,
  TGT_DOCK_QUICK = 16,
  TGT_DOCK_UNDO = 17,
  TGT_DOCK_REPAIR = 18,
  TGT_DOCK_HOME = 19,
  TGT_SETTINGS_GROUP
};

enum MtSettingItem : uint8_t {
  SET_THEME = 0,
  SET_LAYOUT = 1,
  SET_LANG = 2,
  SET_PROFILE = 3,
  SET_VOICE_ID = 4,
  SET_MOOD = 5,
  SET_INTENSITY = 6,
  SET_VOICE_RESET = 7,
  SET_SILENT_MODE = 8,
  SET_FONT, SET_PICTOGRAMS, SET_MOTION, SET_FOCUS, SET_SATURATION, SET_COLORS, SET_BENCH,
  SET_CONTRAST, SET_BRIGHTNESS, SET_CALIBRATION, SET_BATTERY, SET_BLE, SET_VERSION, SET_VOICE_INFO,
  SET_VOICE_EN, SET_VOICE_ZH, SET_AUDITION_EN, SET_AUDITION_ZH, SET_VOLUME, SET_STORAGE,
  SET_ASSETS, SET_ASSET_DETAIL, SET_RESCAN, SET_NAVSOUND
};

// v0.5.5: five centralised, muscle-navigable groups (Graphite / Ceramic only).
enum MtSettingsGroup : uint8_t { GROUP_DISPLAY, GROUP_ACCESS, GROUP_VOICE_LIB, GROUP_COMM, GROUP_DEVICE, GROUP_COUNT };
enum MtAppearance : uint8_t { DARK, LIGHT, MONOCHROME, GREYSCALE, HIGH_CONTRAST, APPEARANCE_COUNT };

enum MtVoiceId : uint8_t {
  VOICE_WILLOW = 0,
  VOICE_ATLAS = 1,
  VOICE_REED = 2,
  VOICE_NOVA = 3,
  VOICE_COUNT = 4
};

enum MtL4Mode : uint8_t {
  L4_REPHRASE = 0,
  L4_COMPOSE = 1,
  L4_CONTINUE = 2
};

enum MtVoiceMood : uint8_t {
  MOOD_NEUTRAL = 0,
  MOOD_WARM = 1,
  MOOD_POLITE = 2,
  MOOD_REQUESTING = 3,
  MOOD_ASSERTIVE = 4,
  MOOD_EMPHATIC = 5,
  MOOD_REFUSAL = 6,
  MOOD_CHEERFUL = 7,
  MOOD_COUNT = 8
};

enum MtVoiceIntensity : uint8_t {
  INTENSITY_SOFT = 0,
  INTENSITY_NORMAL = 1,
  INTENSITY_STRONG = 2,
  INTENSITY_COUNT = 3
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

  // Graphite (dark) <-> Ceramic (light); High Contrast is an independent overlay that remembers the base theme.
  void toggleTheme() {
    baseAppearance_ = baseAppearance_ == DARK ? LIGHT : DARK;
    if (appearance_ != HIGH_CONTRAST) appearance_ = baseAppearance_;
  }
  void toggleContrast() { appearance_ = appearance_ == HIGH_CONTRAST ? baseAppearance_ : HIGH_CONTRAST; }
  uint8_t brightnessLevel() const { return brightness_; }
  // Voice Library: master volume level 0-4 (persisted) and one-shot audition requests (consumed by the firmware loop).
  uint8_t volumeLevel() const { return volume_; }
  bool takeAuditionRequest(MtLangLocale& loc) {
    if (auditionLoc_ < 0) return false;
    loc = static_cast<MtLangLocale>(auditionLoc_);
    auditionLoc_ = -1;
    return true;
  }
  // Storage status pushed by firmware: bit0 = microSD mounted, bit1 = LittleFS mounted, bit2 = SD voice pack present
  void setStorageStatus(uint8_t flags) { storageFlags_ = flags; }
  static uint8_t brightnessValue(uint8_t level) { return level == 0 ? 40 : level == 1 ? 90 : level == 2 ? 150 : 255; }
  // Live device status pushed by the firmware (battery 0-100 or 255 = unknown; ble 0 SIM, 1 BLE, 2 PAUSED)
  void setDeviceStatus(uint8_t batteryPct, uint8_t bleState) { batteryPct_ = batteryPct; bleState_ = bleState; }
  bool isDarkTheme() const { return appearance_ == DARK || appearance_ == HIGH_CONTRAST; }
  const MtThemePalette& theme() const;
  MtAppearance appearance() const { return appearance_; }
  bool largeText() const { return textLevel_ >= 1; }
  uint8_t textLevel() const { return textLevel_; }  // 0 Standard, 1 Large (default), 2 Extra large
  bool navSounds() const { return navSounds_; }     // optional auditory navigation (OFF by default)
  bool takeRescanRequest() { const bool r = rescanRequested_; rescanRequested_ = false; return r; }
  // Asset Library status pushed by the firmware after each scan
  void setAssetStatus(bool sd, bool manifest, const char* version, uint8_t fonts, uint8_t icons, uint16_t clips) {
    assetSd_ = sd; assetManifest_ = manifest; assetFonts_ = fonts; assetIcons_ = icons; assetClips_ = clips;
    snprintf(assetVersion_, sizeof(assetVersion_), "%s", version ? version : "");
  }
  bool reducedMotion() const { return reducedMotion_; }
  bool boldFocus() const { return boldFocus_; }
  uint32_t categoryColor(uint16_t index) const;
  bool categoryColors() const { return categoryColors_; }
  bool pictograms() const { return pictograms_; }
  // Persisted preferences (Silent Mode is stored separately). Unknown/legacy layout values (incl. removed Single) migrate to List.
  uint64_t packSettings() const;
  void restoreSettings(uint64_t packed);
  void setSettingsListener(void (*cb)(uint64_t)) { onSettingsChanged_ = cb; }
  void focusTargetAt(uint8_t index);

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
  bool isConfirmAdjusting() const { return confirmAdjusting_; }
  uint8_t confirmAdjustFocus() const { return confirmAdjustFocus_; }
  bool isReconfirmRequired() const { return reconfirmRequired_; }
  uint8_t confirmRegenIndex() const { return confirmRegenIndex_; }
  MtVoiceMood pendingMood() const { return pendingMood_; }
  MtVoiceIntensity pendingIntensity() const { return pendingIntensity_; }
  MtVoiceMood defaultMood() const { return defaultMood_; }
  MtVoiceIntensity defaultIntensity() const { return defaultIntensity_; }
  bool resetMoodAfterSpeech() const { return resetMoodAfterSpeech_; }
  bool silentMode() const { return silentMode_; }
  void initializeSilentMode(bool muted, void (*onChange)(bool)) {
    silentMode_ = muted;
    onSilentModeChanged_ = onChange;
  }
  MtVoiceMood lastSpokenMood() const { return lastSpokenMood_; }
  MtVoiceIntensity lastSpokenIntensity() const { return lastSpokenIntensity_; }
  MtVoiceId voiceForLocale(MtLangLocale loc) const {
    return (loc == LANG_ZH_HANS) ? zhVoiceId_ : enVoiceId_;
  }
  MtVoiceId activeVoiceId() const { return voiceForLocale(locale_); }
  void setVoiceForLocale(MtLangLocale loc, MtVoiceId v);
  void cycleActiveVoice();
  static const char* voiceSlug(MtVoiceId v);
  static const char* voiceLabel(MtVoiceId v);
  MtL4Mode l4Mode() const { return l4Mode_; }
  uint8_t l4FragmentCount() const { return l4FragCount_; }
  const char* moodLabel(MtVoiceMood mood) const;
  const char* intensityLabel(MtVoiceIntensity intensity) const;
  const char* pendingConfirmSpeech() const { return pendingSpeech_; }
  const char* statusLine() const;
  const char* screenTitle() const;

  size_t buildTargets(MtScanTarget outTargets[MAX_TARGETS]) const;

  void stepNext();
  void stepPrevious();
  const char* selectFocused();
  const char* activateTargetAt(uint8_t targetIdx);
  const char* confirmModalDirect(bool confirm);
  void setConfirmMood(MtVoiceMood mood, MtVoiceIntensity intensity);
  void regenerateConfirmWording();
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
  void rebuildPendingSpeech();

  uint8_t profileIndex_;
  MtUiLayout layoutOverride_;
  MtAppearance appearance_ = DARK;
  MtSettingsGroup group_ = GROUP_COUNT;
  uint8_t textLevel_ = 1;
  bool navSounds_ = false;
  bool rescanRequested_ = false;
  bool assetSd_ = false, assetManifest_ = false;
  uint8_t assetFonts_ = 0, assetIcons_ = 0;
  uint16_t assetClips_ = 0;
  char assetVersion_[12] = "";
  mutable char assetBuf_[2][28];
  uint8_t brightness_ = 2;
  uint8_t volume_ = 3;
  int8_t auditionLoc_ = -1;
  uint8_t storageFlags_ = 0;
  MtAppearance baseAppearance_ = DARK;
  uint8_t batteryPct_ = 255;
  uint8_t bleState_ = 0;
  mutable char infoBuf_[16];
  bool largeText_ = true;
  bool reducedMotion_ = true;
  bool boldFocus_ = true;
  bool categoryColors_ = true;
  bool pictograms_ = true;
  void (*onSettingsChanged_)(uint64_t) = nullptr;
  uint8_t saturation_ = 1;
  MtLangLocale locale_;
  bool researchMode_;
  MtVoiceMood defaultMood_;
  MtVoiceIntensity defaultIntensity_;
  bool resetMoodAfterSpeech_;
  bool silentMode_ = true;
  void (*onSilentModeChanged_)(bool) = nullptr;
  MtVoiceMood sessionMood_;
  MtVoiceIntensity sessionIntensity_;
  bool hasSessionVoice_;
  MtVoiceMood lastSpokenMood_;
  MtVoiceIntensity lastSpokenIntensity_;
  MtVoiceId enVoiceId_;
  MtVoiceId zhVoiceId_;

  MtScreenId screen_;
  MtScreenId returnScreen_;
  uint16_t activeL1Idx_;
  uint16_t activeL2Idx_;
  uint8_t pageIndex_;
  uint8_t focusIndex_;
  int32_t activePhraseIdx_;
  MtL4Mode l4Mode_;
  uint16_t l4FragIndices_[2];
  uint8_t l4FragCount_;

  bool confirmPending_;
  uint8_t confirmFocusIndex_;
  bool confirmAdjusting_;
  uint8_t confirmAdjustFocus_;
  uint8_t confirmRegenIndex_;
  bool reconfirmRequired_;
  MtVoiceMood pendingMood_;
  MtVoiceIntensity pendingIntensity_;
  const char* pendingId_;
  const char* pendingLabel_;
  const char* pendingSpeech_;
  char pendingBaseSpeechBuf_[160];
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
