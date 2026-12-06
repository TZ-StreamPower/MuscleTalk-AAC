#pragma once
#include <stddef.h>
#include <stdint.h>
#include "shared_aac_data.h"

/**
 * MuscleTalk-AAC CoreS3 Dynamic L4 Companion Audio Bridge (v0.5.0)
 *
 * Status: Documented embedded-companion protocol — NOT physically hardware-validated yet.
 * All L1–L3 communication remains 100% local & offline on CoreS3.
 * For dynamic L4 expressions that have no pre-rendered SD/LittleFS WAV file, CoreS3 can:
 *   1) Emit a compact `[L4_TTS_REQ]` line over USB-CDC Serial so an attached companion
 *      synthesizes speech via browser/host TTS or streams back a <=320 KB 16kHz PCM WAV.
 *   2) Immediately fall back to playing the base L3 WAV clip or speak earcon locally.
 */
class MtL4AudioBridge {
public:
  static size_t formatTtsHandoffFrame(char* outBuf,
                                      size_t outCap,
                                      const char* candidateId,
                                      MtLangLocale locale,
                                      const char* speechText,
                                      const char* moodSlug = "NEUTRAL",
                                      const char* intensitySlug = "NORMAL");

  static size_t formatCandidateRequestFrame(char* outBuf,
                                            size_t outCap,
                                            const char* seedPhraseId,
                                            MtLangLocale locale);
};
