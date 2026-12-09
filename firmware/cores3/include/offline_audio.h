#pragma once
#include <stdint.h>
#include "shared_aac_data.h"
#include "aac_state_machine.h"

enum MtEarcon : uint8_t {
  EARCON_NEXT = 0,
  EARCON_PREV = 1,
  EARCON_SELECT = 2,
  EARCON_SPEAK = 3,
  EARCON_UNDO = 4,
  EARCON_REJECT = 5
};

class MtOfflineAudio {
public:
  static constexpr uint32_t MAX_WAV_BYTES = 320 * 1024; // 10.24s @ 16kHz 16-bit mono in 8MB PSRAM

  MtOfflineAudio();

  void begin(bool muted);
  void setMuted(bool muted);
  void playEarcon(MtEarcon earcon);
  void stopPlayback();
  void service();  // call every loop: powers the speaker down again once playback has finished
  // Master volume level 0-4 (40/60/80/100/125 % of the intensity-based gain).
  void setVolumeLevel(uint8_t level);
  uint8_t scaledVolume(uint8_t base) const;
  uint8_t volumeLevel() const { return volumeLevel_; }
  void setNavSounds(bool on) { navSounds_ = on; }
  bool navSounds() const { return navSounds_; }
  bool speakPhraseClip(const char* phraseId,
                       MtLangLocale locale = LANG_EN,
                       MtVoiceMood mood = MOOD_NEUTRAL,
                       MtVoiceIntensity intensity = INTENSITY_NORMAL,
                       MtVoiceId voiceId = VOICE_WILLOW);

  bool hasStorageMounted() const { return sdMounted_ || littleFsMounted_; }
  bool sdMounted() const { return sdMounted_; }
  bool littleFsMounted() const { return littleFsMounted_; }
  bool sdVoicePackPresent() const;
  bool remountSd();  // retry the TF card (used by Asset Library > Rescan)
  // Voice audition: plays /aac/voices/<voice>/<locale>/preview.wav (respects Mute).
  bool audition(MtLangLocale locale, MtVoiceId voiceId);

private:
  bool muted_ = true;
  uint8_t volumeLevel_ = 3;
  uint32_t lastActivityMs_ = 0;
  void wake();
  bool navSounds_ = false;  // auditory navigation tones: OFF by default
  uint32_t lastSpeakMs_ = 0;
  char lastSpeakKey_[64] = "";
  bool sdMounted_;
  bool littleFsMounted_;
  uint8_t* wavBuffer_;
  uint32_t wavBufferCap_;
};
