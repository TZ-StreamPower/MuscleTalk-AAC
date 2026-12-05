// Synthetic 272-phrase fixture (>256) to verify uint16_t vocabulary indexing in MtAacStateMachine
#pragma once
#include <stdint.h>
#include <stddef.h>

#define MT_SPEC_VERSION "0.4.0-test-over256"

struct MtThemePalette {
  uint32_t canvas, surface, row, rowAlt, border, borderStrong;
  uint32_t ink, inkSecondary, inkMuted, focusBg, focusBorder, focusInk, focusTag;
};

static constexpr MtThemePalette MT_THEME_DARK  = { 0,0,0,0,0,0,0,0,0,0,0,0,0 };
static constexpr MtThemePalette MT_THEME_LIGHT = { 0,0,0,0,0,0,0,0,0,0,0,0,0 };

enum MtLangLocale : uint8_t { LANG_EN = 0, LANG_ZH_HANS = 1, LANG_COUNT = 2 };
enum MtAccent : uint8_t { ACCENT_TERRACOTTA = 0, ACCENT_MUTED_BLUE = 1, ACCENT_SAGE = 2, ACCENT_STONE = 3 };
enum MtIconId : uint8_t {
  ICON_SPEECH = 0, ICON_CUP, ICON_MEDICAL, ICON_WAVE, ICON_COMPASS,
  ICON_CLOCK, ICON_UNDO, ICON_QUESTION, ICON_EAR, ICON_CHECK,
  ICON_STOP, ICON_REST, ICON_HAND, ICON_CHAIR, ICON_SENSOR,
  ICON_HEART, ICON_NOTE, ICON_PLATE, ICON_DOOR, ICON_SUN,
  ICON_GLASSES, ICON_PILL, ICON_ALERT, ICON_BELL, ICON_MUSIC,
  ICON_STAR, ICON_BACK, ICON_HOME, ICON_MORE, ICON_PREV, ICON_SPARK, ICON_SETTINGS
};
enum MtMuscleSignal : uint8_t { SIG_REST=0, SIG_OPEN=1, SIG_CLENCH=2, SIG_SWITCH=3, SIG_LEFT=4, SIG_RIGHT=5, SIG_COUNT=6 };
enum MtNavCommand : uint8_t { CMD_NONE=0, CMD_IDLE=1, CMD_SELECT=2, CMD_NEXT=3, CMD_PREVIOUS=4 };
enum MtControlMode : uint8_t { MODE_BINARY_SCAN=0, MODE_TWO_COMMAND=1, MODE_DIRECTIONAL=2 };
enum MtUiLayout : uint8_t { LAYOUT_INDUSTRIAL_LIST=0, LAYOUT_CAROUSEL=1, LAYOUT_SINGLE_FOCUS=2, LAYOUT_GRID_2X2=3, LAYOUT_COUNT=4 };

struct MtFollowUp { const char* id; const char* labelEn; const char* labelZh; const char* speechEn; const char* speechZh; MtIconId icon; };
struct MtL1Category { const char* id; const char* labelEn; const char* labelZh; const char* subtitleEn; const char* subtitleZh; MtAccent accent; MtIconId icon; };
struct MtL2Subcategory { const char* id; uint16_t l1Index; const char* shortLabelEn; const char* shortLabelZh; const char* labelEn; const char* labelZh; MtIconId icon; };
static constexpr size_t MT_MAX_FOLLOWUPS = 3;
struct MtL3Phrase {
  const char* id; uint16_t l1Index; uint16_t l2Index;
  const char* labelEn; const char* labelZh; const char* speechEn; const char* speechZh;
  MtIconId icon; bool defaultFavourite; bool l4Extendable; uint8_t followUpCount; MtFollowUp followUps[MT_MAX_FOLLOWUPS];
};
struct MtL4StubTemplate { const char* id; const char* labelEn; const char* labelZh; const char* prefixEn; const char* prefixZh; const char* suffixEn; const char* suffixZh; MtIconId icon; };
struct MtProfilePreset {
  const char* id; const char* name; MtControlMode controlMode; MtUiLayout uiLayout;
  bool explicitConfirmation; float minConfidence; uint16_t refractoryMs; bool requireRestBetweenActions;
  uint16_t scanIntervalMs; MtNavCommand bindings[SIG_COUNT];
};

static constexpr size_t MT_L1_COUNT = 1;
static const MtL1Category MT_L1_CATEGORIES[MT_L1_COUNT] = {
  { "l1-test", "Test", "测试", "Test", "测试", ACCENT_TERRACOTTA, ICON_SPEECH }
};

static constexpr size_t MT_L2_COUNT = 2;
static const MtL2Subcategory MT_L2_SUBCATEGORIES[MT_L2_COUNT] = {
  { "l2-early", 0u, "Early", "前", "Early Phrases", "前段", ICON_SPEECH },
  { "l2-over256", 0u, "Over256", "超256", "Over 256 Index", "超过256索引", ICON_STAR }
};

#define MT_EMPTY_FU { nullptr, "", "", "", "", ICON_SPEECH }
#define MT_P1(idStr) { idStr, 0u, 0u, idStr, idStr, idStr, idStr, ICON_SPEECH, false, false, 0u, { MT_EMPTY_FU, MT_EMPTY_FU, MT_EMPTY_FU } }
#define MT_P8(p) MT_P1(p "0"), MT_P1(p "1"), MT_P1(p "2"), MT_P1(p "3"), MT_P1(p "4"), MT_P1(p "5"), MT_P1(p "6"), MT_P1(p "7")
#define MT_P64(p) MT_P8(p "a"), MT_P8(p "b"), MT_P8(p "c"), MT_P8(p "d"), MT_P8(p "e"), MT_P8(p "f"), MT_P8(p "g"), MT_P8(p "h")

static constexpr size_t MT_L3_COUNT = 274;
static const MtL3Phrase MT_L3_PHRASES[MT_L3_COUNT] = {
  // Indices 0..255 (256 phrases in l2Index 0)
  MT_P64("p0_"), MT_P64("p1_"), MT_P64("p2_"), MT_P64("p3_"),
  // Indices 256..271 (16 more in l2Index 0)
  MT_P8("p4_"), MT_P8("p5_"),
  // Index 272 & 273 (> 256) in l2Index 1 with follow-up & L4 extendable
  { "l3-over-272", 0u, 1u, "Phrase 272", "词条272", "High index phrase 272", "高索引词条272", ICON_STAR, true, true, 1u,
    { { "fu-272", "Follow 272", "后续272", "Follow up 272", "后续272", ICON_CHECK }, MT_EMPTY_FU, MT_EMPTY_FU } },
  { "l3-over-273", 0u, 1u, "Phrase 273", "词条273", "High index phrase 273", "高索引词条273", ICON_CHECK, false, false, 0u,
    { MT_EMPTY_FU, MT_EMPTY_FU, MT_EMPTY_FU } }
};

static constexpr size_t MT_REPAIR_COUNT = 1;
static const MtFollowUp MT_REPAIR_PHRASES[MT_REPAIR_COUNT] = {
  { "rep-1", "Repeat", "重说", "Please repeat", "请再说一遍", ICON_QUESTION }
};

static constexpr size_t MT_L4_STUB_COUNT = 1;
static const MtL4StubTemplate MT_L4_STUBS[MT_L4_STUB_COUNT] = {
  { "l4-1", "Polite", "礼貌", "Please, ", "请：", "", "", ICON_SPARK }
};

static constexpr size_t MT_PROFILE_COUNT = 3;
static const MtProfilePreset MT_PROFILES[MT_PROFILE_COUNT] = {
  { "p0", "Binary", MODE_BINARY_SCAN, LAYOUT_INDUSTRIAL_LIST, true, 0.78f, 350u, true, 1600u, { CMD_IDLE, CMD_NONE, CMD_SELECT, CMD_SELECT, CMD_NONE, CMD_NONE } },
  { "p1", "TwoCmd", MODE_TWO_COMMAND, LAYOUT_INDUSTRIAL_LIST, true, 0.78f, 350u, true, 1600u, { CMD_IDLE, CMD_NEXT, CMD_SELECT, CMD_NONE, CMD_NONE, CMD_NONE } },
  { "p2", "Dir", MODE_DIRECTIONAL, LAYOUT_INDUSTRIAL_LIST, false, 0.78f, 350u, true, 1600u, { CMD_IDLE, CMD_NONE, CMD_SELECT, CMD_NONE, CMD_PREVIOUS, CMD_NEXT } }
};
