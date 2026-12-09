#pragma once
#include <stdint.h>
#include <stddef.h>
#include "shared_aac_data.h"

// TF-card asset library (/aac/manifest.json, /aac/fonts/*.vlw, /aac/icons/<px>/<name>.a8).
// Everything is optional: when the card, manifest or a file is missing the built-in fonts/icons are used.
class MtTfAssets {
public:
  static constexpr uint8_t FONT_TIERS = 3;  // 18 / 24 / 32 px

  // Scan the manifest + sentinel files, then (re)load the active-locale fonts and 48 px icons into PSRAM.
  void rescan(bool sdMounted, MtLangLocale activeLocale);
  // Free the inactive locale's fonts and load the active one (cheap when unchanged).
  void ensureLocale(MtLangLocale locale);

  bool manifestPresent() const { return manifest_; }
  uint8_t fontCount() const { return fontCount_; }
  uint8_t iconCount() const { return iconCount_; }
  uint16_t voiceClips() const { return voiceClips_; }
  bool fontsReady() const { return fontsLoaded_; }
  const char* version() const { return version_; }

  // VLW blob for the given tier (0..2) or nullptr when not on the card.
  const uint8_t* font(uint8_t tier) const { return tier < FONT_TIERS ? fonts_[tier] : nullptr; }
  // True when every codepoint of the UTF-8 string exists in the VLW glyph table (missing-glyph fallback test).
  static bool covers(const uint8_t* vlw, const char* utf8);
  // 48x48 alpha mask or nullptr
  const uint8_t* icon48(uint8_t id) const { return (icons48_ && id < 32 && iconLoaded_[id]) ? icons48_ + id * 48 * 48 : nullptr; }

private:
  bool loadFile(const char* path, uint8_t*& out, size_t maxBytes);
  void freeFonts();

  bool sd_ = false;
  bool manifest_ = false;
  bool fontsLoaded_ = false;
  uint8_t fontCount_ = 0;
  uint8_t iconCount_ = 0;
  uint16_t voiceClips_ = 0;
  char version_[12] = "";
  int8_t loadedLocale_ = -1;
  uint8_t* fonts_[FONT_TIERS] = {nullptr, nullptr, nullptr};
  uint8_t* icons48_ = nullptr;
  bool iconLoaded_[32] = {};
};
