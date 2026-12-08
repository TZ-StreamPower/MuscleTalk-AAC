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
  bool speakPhraseClip(const char* phraseId,
                       MtLangLocale locale = LANG_EN,
                       MtVoiceMood mood = MOOD_NEUTRAL,
                       MtVoiceIntensity intensity = INTENSITY_NORMAL,
                       MtVoiceId voiceId = VOICE_WILLOW);

  bool hasStorageMounted() const { return sdMounted_ || littleFsMounted_; }

private:
  bool muted_ = true;
  bool sdMounted_;
  bool littleFsMounted_;
  uint8_t* wavBuffer_;
  uint32_t wavBufferCap_;
};
