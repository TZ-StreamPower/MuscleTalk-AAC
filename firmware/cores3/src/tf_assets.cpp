#include "tf_assets.h"
#include <Arduino.h>
#include <FS.h>
#include <SD.h>
#include <esp_heap_caps.h>
#include <stdlib.h>
#include <string.h>

namespace {
const char* kIconNames[32] = {"speech","cup","medical","wave","compass","clock","undo","question","ear","check","stop","rest","hand","chair","sensor","heart","note","plate","door","sun","glasses","pill","alert","bell","music","star","back","home","more","prev","spark","settings"};

uint32_t be32(const uint8_t* p) { return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | p[3]; }

bool numberAfter(const char* json, const char* key, uint32_t& out) {
  const char* p = strstr(json, key);
  if (!p) return false;
  p = strchr(p, ':');
  if (!p) return false;
  out = strtoul(p + 1, nullptr, 10);
  return true;
}
}  // namespace

bool MtTfAssets::loadFile(const char* path, uint8_t*& out, size_t maxBytes) {
  out = nullptr;
  if (!SD.exists(path)) return false;
  fs::File f = SD.open(path, FILE_READ);
  if (!f) return false;
  const size_t n = f.size();
  if (n < 32 || n > maxBytes) { f.close(); return false; }
  uint8_t* buf = static_cast<uint8_t*>(heap_caps_malloc(n, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
  if (!buf) { f.close(); return false; }
  const size_t got = f.read(buf, n);
  f.close();
  if (got != n) { free(buf); return false; }
  out = buf;
  return true;
}

void MtTfAssets::freeFonts() {
  for (auto& f : fonts_) { if (f) { free(f); f = nullptr; } }
  fontsLoaded_ = false;
  loadedLocale_ = -1;
}

void MtTfAssets::ensureLocale(MtLangLocale locale) {
  if (!sd_ || !manifest_ || loadedLocale_ == static_cast<int8_t>(locale)) return;
  freeFonts();
  static const uint8_t kPx[FONT_TIERS] = {18, 24, 32};
  const char* family = (locale == LANG_ZH_HANS) ? "notosc-bold" : "inter-bold";
  uint8_t ok = 0;
  for (uint8_t t = 0; t < FONT_TIERS; ++t) {
    char path[64];
    snprintf(path, sizeof(path), "/aac/fonts/%s-%u.vlw", family, kPx[t]);
    if (loadFile(path, fonts_[t], 1400 * 1024) && be32(fonts_[t]) > 0) ++ok;
    else if (fonts_[t]) { free(fonts_[t]); fonts_[t] = nullptr; }
  }
  fontsLoaded_ = ok == FONT_TIERS;
  if (!fontsLoaded_) freeFonts();  // all-or-nothing keeps tier sizes consistent; built-in fonts remain
  else loadedLocale_ = static_cast<int8_t>(locale);
}

void MtTfAssets::rescan(bool sdMounted, MtLangLocale activeLocale) {
  sd_ = sdMounted;
  manifest_ = false;
  fontCount_ = iconCount_ = 0;
  voiceClips_ = 0;
  version_[0] = 0;
  freeFonts();
  if (icons48_) { free(icons48_); icons48_ = nullptr; }
  memset(iconLoaded_, 0, sizeof(iconLoaded_));
  if (!sd_ || !SD.exists("/aac/manifest.json")) return;

  fs::File f = SD.open("/aac/manifest.json", FILE_READ);
  if (!f) return;
  static char buf[1536];
  const size_t n = f.read(reinterpret_cast<uint8_t*>(buf), sizeof(buf) - 1);
  f.close();
  buf[n] = 0;
  // The manifest begins with scalar fields (schema, assetVersion, counts) before the large lists.
  const char* v = strstr(buf, "\"assetVersion\"");
  if (v && (v = strchr(v, ':')) && (v = strchr(v, '"'))) {
    ++v;
    size_t i = 0;
    while (v[i] && v[i] != '"' && i < sizeof(version_) - 1) { version_[i] = v[i]; ++i; }
    version_[i] = 0;
  }
  uint32_t x = 0;
  if (numberAfter(buf, "\"voiceClips\"", x)) voiceClips_ = static_cast<uint16_t>(x);
  manifest_ = version_[0] != 0;
  if (!manifest_) return;

  // Verify what is really on the card rather than trusting the manifest.
  static const uint8_t kPx[FONT_TIERS] = {18, 24, 32};
  for (uint8_t t = 0; t < FONT_TIERS; ++t) {
    char p1[64], p2[64];
    snprintf(p1, sizeof(p1), "/aac/fonts/inter-bold-%u.vlw", kPx[t]);
    snprintf(p2, sizeof(p2), "/aac/fonts/notosc-bold-%u.vlw", kPx[t]);
    fontCount_ += SD.exists(p1) ? 1 : 0;
    fontCount_ += SD.exists(p2) ? 1 : 0;
  }
  icons48_ = static_cast<uint8_t*>(heap_caps_malloc(32 * 48 * 48, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
  if (icons48_) {
    for (uint8_t i = 0; i < 32; ++i) {
      char p[48];
      snprintf(p, sizeof(p), "/aac/icons/48/%s.a8", kIconNames[i]);
      if (!SD.exists(p)) continue;
      fs::File ic = SD.open(p, FILE_READ);
      if (ic && ic.size() == 48 * 48 && ic.read(icons48_ + i * 48 * 48, 48 * 48) == 48 * 48) { iconLoaded_[i] = true; ++iconCount_; }
      if (ic) ic.close();
    }
  }
  ensureLocale(activeLocale);
}

bool MtTfAssets::covers(const uint8_t* vlw, const char* s) {
  if (!vlw) return false;
  const uint32_t count = be32(vlw);
  while (*s) {
    uint32_t cp = static_cast<uint8_t>(*s++);
    if (cp >= 0xF0) { cp = ((cp & 7) << 18) | ((static_cast<uint8_t>(s[0]) & 63) << 12) | ((static_cast<uint8_t>(s[1]) & 63) << 6) | (static_cast<uint8_t>(s[2]) & 63); s += 3; }
    else if (cp >= 0xE0) { cp = ((cp & 15) << 12) | ((static_cast<uint8_t>(s[0]) & 63) << 6) | (static_cast<uint8_t>(s[1]) & 63); s += 2; }
    else if (cp >= 0xC0) { cp = ((cp & 31) << 6) | (static_cast<uint8_t>(s[0]) & 63); s += 1; }
    if (cp < 0x20 || cp == 0x7F) continue;
    uint32_t lo = 0, hi = count;
    bool found = false;
    while (lo < hi) {
      const uint32_t mid = (lo + hi) / 2;
      const uint32_t u = be32(vlw + 24 + mid * 28);
      if (u == cp) { found = true; break; }
      if (u < cp) lo = mid + 1; else hi = mid;
    }
    if (!found) return false;
  }
  return true;
}
