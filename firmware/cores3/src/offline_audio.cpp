#include "offline_audio.h"
#include <M5Unified.h>
#include <FS.h>
#include <LittleFS.h>
#include <SD.h>
#include <esp_heap_caps.h>
#include <stdio.h>
#include <string.h>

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
  M5.Speaker.end();  // idle: amplifier/I2S stay powered down until something is actually played

  littleFsMounted_ = LittleFS.begin(false);
  sdMounted_ = SD.begin(GPIO_NUM_4, SPI, 25000000);

  wavBufferCap_ = MAX_WAV_BYTES;
  wavBuffer_ = static_cast<uint8_t*>(
      heap_caps_malloc(wavBufferCap_, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
}

void MtOfflineAudio::setMuted(bool muted) {
  muted_ = muted;
  M5.Speaker.setVolume(muted ? 0 : scaledVolume(150));
  if (muted) stopPlayback();
}

void MtOfflineAudio::setVolumeLevel(uint8_t level) {
  volumeLevel_ = level < 5 ? level : 3;
  if (!muted_) M5.Speaker.setVolume(scaledVolume(150));
}

uint8_t MtOfflineAudio::scaledVolume(uint8_t base) const {
  static const uint8_t kPct[5] = {40, 60, 80, 100, 125};
  const uint32_t v = static_cast<uint32_t>(base) * kPct[volumeLevel_ % 5] / 100u;
  return static_cast<uint8_t>(v > 255 ? 255 : v);
}

bool MtOfflineAudio::remountSd() {
  if (!sdMounted_) sdMounted_ = SD.begin(GPIO_NUM_4, SPI, 25000000);
  return sdMounted_;
}

bool MtOfflineAudio::sdVoicePackPresent() const {
  return sdMounted_ && SD.exists("/aac/voices/willow/en");
}

bool MtOfflineAudio::audition(MtLangLocale locale, MtVoiceId voiceId) {
  return speakPhraseClip("preview", locale, MOOD_NEUTRAL, INTENSITY_NORMAL, voiceId);
}

void MtOfflineAudio::stopPlayback() {
  if (M5.Speaker.isRunning()) M5.Speaker.stop();
  lastActivityMs_ = millis();
}

// Power the speaker only for the duration of one playback, then return to idle.
void MtOfflineAudio::wake() {
  lastActivityMs_ = millis();
  if (!M5.Speaker.isRunning()) M5.Speaker.begin();
}

void MtOfflineAudio::service() {
  if (M5.Speaker.isRunning() && !M5.Speaker.isPlaying() && millis() - lastActivityMs_ > 400) M5.Speaker.end();
}

void MtOfflineAudio::playEarcon(MtEarcon earcon) {
  if (muted_ || !M5.Speaker.isEnabled()) return;
  // Navigation / selection / undo / reject tones are optional (Settings > Navigation sounds); only the speech-fallback chime always plays.
  if (!navSounds_) return;
  wake();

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
  // Duplicate-playback guard: the same phrase/voice/mood within 700 ms is ignored (double taps, repeated packets).
  {
    char key[64];
    snprintf(key, sizeof(key), "%s|%u|%u|%u|%u", phraseId ? phraseId : "", unsigned(locale), unsigned(mood), unsigned(intensity), unsigned(voiceId));
    const uint32_t now = millis();
    if (strcmp(key, lastSpeakKey_) == 0 && (now - lastSpeakMs_ < 700 || M5.Speaker.isPlaying())) return true;
    snprintf(lastSpeakKey_, sizeof(lastSpeakKey_), "%s", key);
    lastSpeakMs_ = now;
  }
  // Apply bounded hardware speaker volume for Soft / Normal / Strong (30%-100% of 255)
  const uint8_t vol = scaledVolume((intensity == INTENSITY_SOFT)
                          ? 105u
                          : (intensity == INTENSITY_STRONG) ? 195u : 150u);
  wake();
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
  const char* usedPath = nullptr;
  const char* usedFs = "";
  for (size_t i = 0; i < 6 && !file; ++i) {
    if (sdMounted_ && SD.exists(candidatePaths[i])) {
      file = SD.open(candidatePaths[i], FILE_READ);
      usedPath = candidatePaths[i]; usedFs = "SD";
    } else if (littleFsMounted_ && LittleFS.exists(candidatePaths[i])) {
      file = LittleFS.open(candidatePaths[i], FILE_READ);
      usedPath = candidatePaths[i]; usedFs = "LittleFS";
    }
  }

  if (!file) {
    Serial.printf("[AUDIO] MISSING %s %s voice=%s\n", locDir, phraseId, voiceSlug);
    playEarcon(EARCON_SPEAK);
    return false;
  }

  const size_t fileSize = file.size();
  if (fileSize < 44 || fileSize > wavBufferCap_) {
    file.close();
    playEarcon(EARCON_SPEAK);
    return false;
  }

  stopPlayback();  // the speaker reads wavBuffer_ asynchronously: stop before it is overwritten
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

  Serial.printf("[AUDIO] %s %s (%u B)\n", usedFs, usedPath ? usedPath : "", unsigned(bytesRead));
  wake();
  M5.Speaker.playWav(wavBuffer_, bytesRead, 1, 0, true);  // repeat=1: a single pass
  lastActivityMs_ = millis();
  return true;
}
