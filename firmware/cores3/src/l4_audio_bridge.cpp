#include "l4_audio_bridge.h"
#include <stdio.h>
#include <string.h>

namespace {
void copyJsonEscaped(char* dst, size_t dstCap, const char* src) {
  if (!dst || dstCap == 0) return;
  size_t w = 0;
  for (size_t i = 0; src && src[i] != '\0' && w + 2 < dstCap; ++i) {
    const char c = src[i];
    if (c == '"' || c == '\\') {
      if (w + 3 >= dstCap) break;
      dst[w++] = '\\';
      dst[w++] = c;
    } else if (static_cast<unsigned char>(c) >= 0x20) {
      dst[w++] = c;
    }
  }
  dst[w] = '\0';
}
}  // namespace

size_t MtL4AudioBridge::formatTtsHandoffFrame(char* outBuf,
                                              size_t outCap,
                                              const char* candidateId,
                                              MtLangLocale locale,
                                              const char* speechText) {
  if (!outBuf || outCap == 0) return 0;
  char safeId[48];
  char safeText[200];
  copyJsonEscaped(safeId, sizeof(safeId), candidateId ? candidateId : "l4-cand");
  copyJsonEscaped(safeText, sizeof(safeText), speechText ? speechText : "");
  const char* locStr = (locale == LANG_ZH_HANS) ? "zh-Hans" : "en";

  const int n = snprintf(
      outBuf, outCap,
      "[L4_TTS_REQ] {\"v\":\"0.5.0\",\"id\":\"%s\",\"locale\":\"%s\",\"speech\":\"%s\"}",
      safeId, locStr, safeText);
  if (n < 0) {
    outBuf[0] = '\0';
    return 0;
  }
  return static_cast<size_t>(n) < outCap ? static_cast<size_t>(n) : (outCap - 1);
}

size_t MtL4AudioBridge::formatCandidateRequestFrame(char* outBuf,
                                                    size_t outCap,
                                                    const char* seedPhraseId,
                                                    MtLangLocale locale) {
  if (!outBuf || outCap == 0) return 0;
  char safeId[48];
  copyJsonEscaped(safeId, sizeof(safeId), seedPhraseId ? seedPhraseId : "");
  const char* locStr = (locale == LANG_ZH_HANS) ? "zh-Hans" : "en";

  const int n = snprintf(
      outBuf, outCap,
      "[L4_REQ] {\"v\":\"0.5.0\",\"seedId\":\"%s\",\"locale\":\"%s\",\"maxCandidates\":3}",
      safeId, locStr);
  if (n < 0) {
    outBuf[0] = '\0';
    return 0;
  }
  return static_cast<size_t>(n) < outCap ? static_cast<size_t>(n) : (outCap - 1);
}
