#include "offline_audio.h"
#include <M5Unified.h>
#include <FS.h>
#include <LittleFS.h>
#include <SD.h>
#include <esp_heap_caps.h>
#include <stdio.h>

MtOfflineAudio::MtOfflineAudio()
    : sdMounted_(false),
      littleFsMounted_(false),
      wavBuffer_(nullptr),
      wavBufferCap_(0) {}

void MtOfflineAudio::begin(bool muted) {
  auto spkCfg = M5.Speaker.config();
  spkCfg.sample_rate = 16000;
  M5.Speaker.config(spkCfg);
  M5.Speaker.begin();
  setMuted(muted);

  littleFsMounted_ = LittleFS.begin(false);
  sdMounted_ = SD.begin(GPIO_NUM_4, SPI, 25000000);

  wavBufferCap_ = MAX_WAV_BYTES;
  wavBuffer_ = static_cast<uint8_t*>(
      heap_caps_malloc(wavBufferCap_, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
}

void MtOfflineAudio::setMuted(bool muted) {
  muted_ = muted;
  M5.Speaker.setVolume(muted ? 0 : 150);
  if (muted) stopPlayback();
}

void MtOfflineAudio::stopPlayback() {
  if (M5.Speaker.isEnabled()) {
    M5.Speaker.stop();
  }
}

void MtOfflineAudio::playEarcon(MtEarcon earcon) {
  if (muted_ || !M5.Speaker.isEnabled()) return;

  switch (earcon) {
    case EARCON_NEXT:
      M5.Speaker.tone(520.0f, 35);
      break;
    case EARCON_PREV:
      M5.Speaker.tone(466.16f, 35);
      break;
    case EARCON_SELECT:
      M5.Speaker.tone(660.0f, 45);
      break;
    case EARCON_SPEAK:
      M5.Speaker.tone(659.25f, 55, 0, true);
      M5.Speaker.tone(783.99f, 75, 0, false);
      break;
    case EARCON_UNDO:
      M5.Speaker.tone(392.0f, 60);
      break;
    case EARCON_REJECT:
      M5.Speaker.tone(240.0f, 50);
      break;
  }
}

bool MtOfflineAudio::speakPhraseClip(const char* phraseId,
                                     MtLangLocale locale,
                                     MtVoiceMood mood,
                                     MtVoiceIntensity intensity,
                                     MtVoiceId voiceId) {
  if (muted_) return false;
  // Apply bounded hardware speaker volume for Soft / Normal / Strong (30%-100% of 255)
  const uint8_t vol = (intensity == INTENSITY_SOFT)
                          ? 105u
                          : (intensity == INTENSITY_STRONG) ? 195u : 150u;
  if (M5.Speaker.isEnabled()) {
    M5.Speaker.setVolume(vol);
  }

  if (!phraseId || !wavBuffer_) {
    playEarcon(EARCON_SPEAK);
    return false;
  }

  const char* locDir = (locale == LANG_ZH_HANS) ? "zh-Hans" : "en";
  const char* voiceSlug = MtAacStateMachine::voiceSlug(voiceId);
  static const char* kMoodSlugs[MOOD_COUNT] = {
      "neutral", "warm", "polite", "requesting",
      "assertive", "emphatic", "refusal", "cheerful"};
  static const char* kIntSlugs[INTENSITY_COUNT] = {"soft", "normal", "strong"};
  const char* moodSlug = kMoodSlugs[static_cast<uint8_t>(mood) % MOOD_COUNT];
  const char* intSlug = kIntSlugs[static_cast<uint8_t>(intensity) % INTENSITY_COUNT];

  char voiceExprPath[128];
  char voiceBasePath[104];
  char pilotPath[96];
  char emergPath[96];
  char locPath[80];
  char legacyPath[64];
  snprintf(voiceExprPath, sizeof(voiceExprPath),
           "/aac/voices/%s/expressive/%s/%s--%s-%s.wav",
           voiceSlug, locDir, phraseId, moodSlug, intSlug);
  snprintf(voiceBasePath, sizeof(voiceBasePath),
           "/aac/voices/%s/%s/%s.wav", voiceSlug, locDir, phraseId);
  snprintf(pilotPath, sizeof(pilotPath), "/aac/audio-pilot/%s/%s_%s_%s.wav",
           locDir, phraseId, moodSlug, intSlug);
  snprintf(emergPath, sizeof(emergPath), "/aac/emergency/%s/%s.wav",
           locDir, phraseId);
  snprintf(locPath, sizeof(locPath), "/aac/audio/%s/%s.wav", locDir, phraseId);
  snprintf(legacyPath, sizeof(legacyPath), "/aac/audio/%s.wav", phraseId);

  const char* candidatePaths[6] = {
      voiceExprPath,
      voiceBasePath,
      pilotPath,
      emergPath,
      locPath,
      legacyPath};

  fs::File file;
  for (size_t i = 0; i < 6 && !file; ++i) {
    if (sdMounted_ && SD.exists(candidatePaths[i])) {
      file = SD.open(candidatePaths[i], FILE_READ);
    } else if (littleFsMounted_ && LittleFS.exists(candidatePaths[i])) {
      file = LittleFS.open(candidatePaths[i], FILE_READ);
    }
  }

  if (!file) {
    playEarcon(EARCON_SPEAK);
    return false;
  }

  const size_t fileSize = file.size();
  if (fileSize < 44 || fileSize > wavBufferCap_) {
    file.close();
    playEarcon(EARCON_SPEAK);
    return false;
  }

  const size_t bytesRead = file.read(wavBuffer_, fileSize);
  file.close();
  if (bytesRead != fileSize ||
      wavBuffer_[0] != 'R' || wavBuffer_[1] != 'I' ||
      wavBuffer_[2] != 'F' || wavBuffer_[3] != 'F' ||
      wavBuffer_[8] != 'W' || wavBuffer_[9] != 'A' ||
      wavBuffer_[10] != 'V' || wavBuffer_[11] != 'E') {
    playEarcon(EARCON_SPEAK);
    return false;
  }

  M5.Speaker.playWav(wavBuffer_, bytesRead, 1, 0, true);
  return true;
}
