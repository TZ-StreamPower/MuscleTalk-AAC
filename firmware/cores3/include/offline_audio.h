#pragma once
#include <stdint.h>

enum MtEarcon : uint8_t {
  EARCON_NEXT = 0,
  EARCON_SELECT = 1,
  EARCON_SPEAK = 2,
  EARCON_UNDO = 3,
  EARCON_REJECT = 4
};

/**
 * Lightweight CoreS3 Offline Audio Manager.
 * 1) Plays pre-rendered 16 kHz mono WAV clips from microSD or LittleFS (/aac/audio/<id>.wav)
 *    through the CoreS3 AW88298 I2S speaker via M5.Speaker when available.
 * 2) Provides zero-latency tactile tone earcons when operating without voice WAV assets.
 */
class MtOfflineAudio {
public:
  MtOfflineAudio();

  void begin();
  void playEarcon(MtEarcon earcon);
  bool speakPhraseClip(const char* phraseId);

  bool hasStorageMounted() const { return sdMounted_ || littleFsMounted_; }

private:
  bool sdMounted_;
  bool littleFsMounted_;
  uint8_t* wavBuffer_;
  uint32_t wavBufferCap_;
};
