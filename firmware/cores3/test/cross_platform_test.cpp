/**
 * Portable C++17 Cross-Platform Interaction & Reliability Test Suite
 * Exercises firmware/cores3/src/input_arbiter.cpp and aac_state_machine.cpp directly
 * on host CI (g++ -std=c++17) without requiring physical ESP32-S3 hardware.
 */
#include <assert.h>
#include <math.h>
#include <initializer_list>
#include <stdio.h>
#include <string.h>
#include "shared_aac_data.h"
#include "input_arbiter.h"
#include "aac_state_machine.h"
#include "haptic_adapter.h"
#include "l4_audio_bridge.h"

static void testMissingConfidenceAndExperimentalGuardrails() {
  MtInputArbiter arb;
  const MtProfilePreset& twoCmd = MT_PROFILES[1];      // MODE_TWO_COMMAND
  const MtProfilePreset& dirProf = MT_PROFILES[2];     // MODE_DIRECTIONAL

  // 1. Missing confidence (hasConfidence = false) MUST be rejected
  MtInputPacket noConf = {1, true, SIG_CLENCH, 0.0f, false, 1000, SRC_EMG_BLE};
  MtArbiterResult r1 = arb.evaluate(noConf, twoCmd);
  assert(!r1.accepted && r1.rejectReason == REJ_MISSING_CONFIDENCE);

  // 2. NaN confidence MUST be rejected
  MtInputPacket nanConf = {2, true, SIG_CLENCH, NAN, true, 1100, SRC_EMG_BLE};
  MtArbiterResult r2 = arb.evaluate(nanConf, twoCmd);
  assert(!r2.accepted && r2.rejectReason == REJ_MISSING_CONFIDENCE);

  // 3. Experimental LEFT/RIGHT over BLE MUST be blocked, while simulated succeeds
  MtInputPacket bleLeft = {3, true, SIG_LEFT, 0.92f, true, 1200, SRC_EMG_BLE};
  MtArbiterResult r3 = arb.evaluate(bleLeft, dirProf);
  assert(!r3.accepted && r3.rejectReason == REJ_EXPERIMENTAL_BLE);

  MtInputPacket simLeft = {4, true, SIG_LEFT, 0.92f, true, 1300, SRC_SERIAL_SIM};
  MtArbiterResult r4 = arb.evaluate(simLeft, dirProf);
  assert(r4.accepted && r4.command == CMD_PREVIOUS);
}

static void testReconnectRearming() {
  MtInputArbiter arb;
  const MtProfilePreset& twoCmd = MT_PROFILES[1];

  MtInputPacket first = {1, true, SIG_OPEN, 0.88f, true, 1000, SRC_EMG_BLE};
  assert(arb.evaluate(first, twoCmd).accepted);

  // Simulate disconnect and reconnect with restarted seq=1
  arb.setConnected(false, twoCmd.requireRestBetweenActions);
  arb.setConnected(true, twoCmd.requireRestBetweenActions);
  assert(!arb.isArmedByRest());

  // Held contraction immediately after reconnect must reject with REJ_NEEDS_REST
  MtInputPacket tonic = {1, true, SIG_CLENCH, 0.95f, true, 2000, SRC_EMG_BLE};
  MtArbiterResult rTonic = arb.evaluate(tonic, twoCmd);
  assert(!rTonic.accepted && rTonic.rejectReason == REJ_NEEDS_REST);

  // Clean REST re-arms
  MtInputPacket rest = {2, true, SIG_REST, 0.99f, true, 2200, SRC_EMG_BLE};
  assert(arb.evaluate(rest, twoCmd).accepted);
  assert(arb.isArmedByRest());

  MtInputPacket valid = {3, true, SIG_CLENCH, 0.91f, true, 2700, SRC_EMG_BLE};
  MtArbiterResult rValid = arb.evaluate(valid, twoCmd);
  assert(rValid.accepted && rValid.command == CMD_SELECT);
}

static void testL1ToL4AndResearchConfirmationLock() {
  MtAacStateMachine sm;
  assert(MT_L1_COUNT == 8);
  assert(MT_L2_COUNT >= 28);
  assert(MT_L3_COUNT >= 240 && MT_L3_COUNT <= 255);
  assert(MT_REPAIR_COUNT >= 8);
  assert(sm.screen() == SCR_L1_CATEGORIES);

  // Navigate L1 (Health & Body) -> L2 (Symptoms) -> L3 (I have pain)
  sm.stepNext();
  assert(sm.selectFocused() == nullptr);
  assert(sm.screen() == SCR_L2_SUBCATEGORIES);

  assert(sm.selectFocused() == nullptr);
  assert(sm.screen() == SCR_L3_EXPRESSIONS);

  // Enforce Research Mode confirmation lock even if profile were non-confirming
  sm.setResearchMode(true);
  assert(sm.selectFocused() == nullptr);
  assert(sm.hasPendingConfirm());

  // Direct background target activation must NOT bypass pending confirmation modal
  assert(sm.activateTargetAt(1) == nullptr);
  assert(sm.hasPendingConfirm());

  // Confirm phrase -> speaks and opens SCR_FOLLOWUP_VIEW
  assert(sm.confirmFocusIndex() == 1);
  sm.stepNext();
  const char* spoken = sm.selectFocused();
  assert(spoken != nullptr && strcmp(spoken, "l3-hc-pain") == 0);
  assert(sm.screen() == SCR_FOLLOWUP_VIEW);

  // Quick Talk jump, Settings, Bilingual switch & Haptic stub safety
  sm.jumpQuickTalk();
  assert(sm.screen() == SCR_L3_EXPRESSIONS);
  sm.undoLast();
  assert(strcmp(sm.statusLine(), "Undid last utterance") == 0);

  sm.openSettings();
  assert(sm.screen() == SCR_SETTINGS);
  sm.toggleTheme();
  assert(!sm.isDarkTheme());
  sm.cycleLocale();
  assert(sm.locale() == LANG_ZH_HANS);

  MtHapticAdapter hap;
  assert(!hap.isHardwareAttached());
  assert(!hap.trigger(HAPTIC_SELECT));

  // Verify v0.5.0 L4 mandatory confirmation, Original Fallback, Cancel L4 & Audio Bridge framing
  MtAacStateMachine smL4;
  smL4.setProfileIndex(2);
  smL4.setResearchMode(false);
  smL4.jumpQuickTalk();
  assert(smL4.screen() == SCR_L3_EXPRESSIONS);

  MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
  const size_t l3Count = smL4.buildTargets(targets);
  int l4OpenIdx = -1;
  for (size_t i = 0; i < l3Count; ++i) {
    if (targets[i].kind == TGT_L4_OPEN) {
      l4OpenIdx = static_cast<int>(i);
      break;
    }
  }
  assert(l4OpenIdx >= 0);
  assert(smL4.activateTargetAt(static_cast<uint8_t>(l4OpenIdx)) == nullptr);
  assert(smL4.screen() == SCR_L4_EXTENDED);

  const size_t l4Count = smL4.buildTargets(targets);
  assert(l4Count >= 5);
  assert(targets[0].kind == TGT_L4_CANDIDATE);
  assert(targets[3].kind == TGT_L4_ORIGINAL);
  assert(targets[4].kind == TGT_L4_CANCEL);

  // Selecting an L4 candidate MUST open confirmation modal even when profile explicitConfirmation == false!
  assert(smL4.activateTargetAt(0) == nullptr);
  assert(smL4.hasPendingConfirm());
  // Cancel modal, then test TGT_L4_CANCEL returns to SCR_L3_EXPRESSIONS
  assert(smL4.confirmModalDirect(false) == nullptr);
  assert(!smL4.hasPendingConfirm());
  assert(smL4.activateTargetAt(4) == nullptr);
  assert(smL4.screen() == SCR_L3_EXPRESSIONS);

  char bridgeFrame[320];
  const size_t frameLen = MtL4AudioBridge::formatTtsHandoffFrame(
      bridgeFrame, sizeof(bridgeFrame), "l4-1", LANG_ZH_HANS, "请给我一点时间。",
      "Polite", "Strong");
  assert(frameLen > 0);
  assert(strstr(bridgeFrame, "[L4_TTS_REQ]") == bridgeFrame);
  assert(strstr(bridgeFrame, "\"v\":\"" MT_SPEC_VERSION "\"") != nullptr);
  assert(strstr(bridgeFrame, "\"locale\":\"zh-Hans\"") != nullptr);
  assert(strstr(bridgeFrame, "\"mood\":\"Polite\"") != nullptr);
  assert(strstr(bridgeFrame, "\"intensity\":\"Strong\"") != nullptr);

  // Verify v0.5.1 CoreS3 Mood/Intensity confirm flow, intent-safety guard, reset & L4 Mode/Fragment
  MtAacStateMachine smV51;
  smV51.setProfileIndex(1);  // TWO_COMMAND, explicitConfirmation = true
  smV51.jumpQuickTalk();     // l3-qt-yes ("Yes, that sounds right.")
  assert(smV51.activateTargetAt(0) == nullptr);  // Opens Confirm Speech
  assert(smV51.hasPendingConfirm());
  assert(smV51.confirmFocusIndex() == 1);  // Cancel is default focus

  // Intent-safety guard: MOOD_REFUSAL on affirmative phrase MUST hold affirmative wording verbatim
  smV51.setConfirmMood(MOOD_REFUSAL, INTENSITY_STRONG);
  assert(strstr(smV51.pendingConfirmSpeech(), "Yes") != nullptr);
  assert(strstr(smV51.pendingConfirmSpeech(), "firm") == nullptr);

  // Navigate to Mood (1 -> 0 -> 2), adjust to POLITE + STRONG, Done -> focus back to 0 (Speak)
  smV51.stepNext();
  smV51.stepNext();
  assert(smV51.confirmFocusIndex() == 2);
  assert(smV51.selectFocused() == nullptr);
  assert(smV51.isConfirmAdjusting());
  // Reset from MOOD_REFUSAL (6) -> MOOD_CHEERFUL (7) -> MOOD_NEUTRAL (0) -> MOOD_WARM (1) -> MOOD_POLITE (2)
  for (int k = 0; k < 4; ++k) assert(smV51.selectFocused() == nullptr);
  assert(smV51.pendingMood() == MOOD_POLITE);
  smV51.stepNext();  // Intensity (currently STRONG from setConfirmMood -> SOFT -> NORMAL)
  assert(smV51.selectFocused() == nullptr);
  assert(smV51.pendingIntensity() == INTENSITY_SOFT);
  assert(smV51.selectFocused() == nullptr);
  assert(smV51.pendingIntensity() == INTENSITY_NORMAL);
  smV51.stepNext();  // Done
  assert(smV51.selectFocused() == nullptr);
  assert(!smV51.isConfirmAdjusting());
  assert(smV51.confirmFocusIndex() == 0);
  assert(strstr(smV51.pendingConfirmSpeech(), "Excuse me") != nullptr);

  // Confirm speech -> commits POLITE/NORMAL, and resets session mood back to default NEUTRAL
  const char* spokeV51 = smV51.selectFocused();
  assert(spokeV51 != nullptr);
  assert(smV51.lastSpokenMood() == MOOD_POLITE);

  // Verify v0.5.2 CoreS3 Confirm Speech wording regeneration & explicit reconfirmation
  smV51.jumpQuickTalk();
  assert(smV51.activateTargetAt(0) == nullptr);
  assert(smV51.hasPendingConfirm());
  assert(!smV51.isReconfirmRequired());
  const char initialCoreSpeech[160] = "Yes, that sounds right.";
  assert(strcmp(smV51.pendingConfirmSpeech(), initialCoreSpeech) == 0);
  // Open adjust tray (focus 2 -> select) -> step to Regen (adjustFocus 3) -> select -> requires explicit reconfirmation!
  smV51.stepPrevious();  // 1 -> 2 (Mood)
  assert(smV51.selectFocused() == nullptr);
  assert(smV51.isConfirmAdjusting());
  smV51.stepPrevious();  // 0 -> 3 (Regen)
  assert(smV51.confirmAdjustFocus() == 3);
  assert(smV51.selectFocused() == nullptr);  // Regenerates without speaking!
  assert(smV51.hasPendingConfirm());
  assert(smV51.isReconfirmRequired());
  assert(smV51.confirmFocusIndex() == 0);
  assert(strcmp(smV51.pendingConfirmSpeech(), initialCoreSpeech) != 0);
  assert(strstr(smV51.pendingConfirmSpeech(), "yes, that sounds right") != nullptr);
  assert(smV51.selectFocused() != nullptr);  // Explicit reconfirmation speaks!

  // Test L4 Mode cycling & multi-fragment composition on CoreS3
  smV51.jumpQuickTalk();
  const size_t qtCnt = smV51.buildTargets(targets);
  int qtL4Idx = -1;
  for (size_t i = 0; i < qtCnt; ++i) {
    if (targets[i].kind == TGT_L4_OPEN) { qtL4Idx = static_cast<int>(i); break; }
  }
  assert(qtL4Idx >= 0);
  assert(smV51.activateTargetAt(static_cast<uint8_t>(qtL4Idx)) == nullptr);
  assert(smV51.screen() == SCR_L4_EXTENDED);
  const size_t l4c = smV51.buildTargets(targets);
  assert(l4c >= 7);
  assert(targets[5].kind == TGT_L4_MODE);
  assert(targets[6].kind == TGT_L4_FRAGMENT);
  assert(smV51.activateTargetAt(5) == nullptr);
  assert(smV51.l4Mode() == L4_COMPOSE);

  // v0.5.4 Kokoro 4-voice library independent EN/ZH selection & cycling on CoreS3
  assert(smV51.voiceForLocale(LANG_EN) == VOICE_WILLOW);
  assert(smV51.voiceForLocale(LANG_ZH_HANS) == VOICE_WILLOW);
  smV51.setVoiceForLocale(LANG_EN, VOICE_ATLAS);
  smV51.setVoiceForLocale(LANG_ZH_HANS, VOICE_NOVA);
  assert(strcmp(MtAacStateMachine::voiceSlug(smV51.voiceForLocale(LANG_EN)), "atlas") == 0);
  assert(strcmp(MtAacStateMachine::voiceSlug(smV51.voiceForLocale(LANG_ZH_HANS)), "nova") == 0);
  smV51.setLocale(LANG_EN);
  smV51.cycleActiveVoice();
  assert(smV51.voiceForLocale(LANG_EN) == VOICE_REED);
  assert(smV51.voiceForLocale(LANG_ZH_HANS) == VOICE_NOVA);
}

void testNativeSettings() {
  MtAacStateMachine sm;
  MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
  assert(sm.largeText() && sm.boldFocus() && sm.reducedMotion());
  assert(sm.silentMode() && sm.categoryColors());
  sm.openSettings();
  const size_t rootCount = sm.buildTargets(targets);
  assert(rootCount == GROUP_COUNT + MtAacStateMachine::MAX_DOCK_SLOTS);
  sm.focusTargetAt(GROUP_ACCESS);
  sm.selectFocused();
  assert(strcmp(sm.screenTitle(), "Access & Interaction") == 0);
  sm.goBack();
  assert(sm.focusIndex() == GROUP_ACCESS);
  sm.activateTargetAt(GROUP_DISPLAY);
  auto option = [&](MtSettingItem key) {
    const size_t n = sm.buildTargets(targets);
    for (size_t i = 0; i < n; ++i) {
      if (targets[i].kind == TGT_SETTING_ACTION && targets[i].refIndex == key) {
        sm.activateTargetAt(i);
        return;
      }
    }
    assert(false && "missing setting");
  };
  option(SET_FONT);
  assert(sm.textLevel() == 2);
  option(SET_FONT);
  option(SET_PICTOGRAMS);
  option(SET_MOTION);
  option(SET_FOCUS);
  assert(!sm.largeText() && !sm.pictograms() && !sm.reducedMotion() && !sm.boldFocus());
  const uint64_t packed = sm.packSettings();
  MtAacStateMachine restored;
  restored.restoreSettings(packed);
  assert(!restored.largeText() && !restored.boldFocus() && restored.silentMode());
  restored.restoreSettings((packed & ~(3ull << 8)) | (2ull << 8));  // grid code survives
  assert(restored.activeLayout() == LAYOUT_GRID_2X2);
  restored.restoreSettings(0xdeadbeef00000000ull);  // unknown format ignored
  assert(restored.activeLayout() == LAYOUT_GRID_2X2);
  for (MtUiLayout expected : {LAYOUT_GRID_2X2, LAYOUT_INDUSTRIAL_LIST, LAYOUT_CAROUSEL}) {
    option(SET_LAYOUT);
    assert(sm.activeLayout() == expected);
  }
  const auto original = sm.appearance();
  option(SET_THEME);
  assert(sm.appearance() != original);
  option(SET_CONTRAST);
  assert(sm.appearance() == HIGH_CONTRAST);
  assert(sm.theme().ink != sm.theme().row);
  assert(sm.theme().focusInk != sm.theme().focusBg);
  option(SET_CONTRAST);
  option(SET_THEME);
  assert(sm.appearance() == original);
  sm.goBack();
  assert(sm.buildTargets(targets) == rootCount);
  sm.activateTargetAt(GROUP_VOICE_LIB);
  sm.activateTargetAt(0);
  assert(!sm.silentMode());
  sm.activateTargetAt(0);
  sm.activateTargetAt(2);
  sm.activateTargetAt(3);
  assert(sm.silentMode());
  sm.goBack();
  sm.goBack();
  assert(sm.screen() == SCR_L1_CATEGORIES);
}

#ifdef MT_PARSER_HOST_TEST
#include "ble_input_adapter.h"

static void testWireContract() {
  MtInputArbiter arb;
  MtInputPacket pkt{};
  const auto& profile = MT_PROFILES[0];
  const uint8_t binary[] = {255, 255, SIG_SWITCH, 90};
  assert(MtBleInputAdapter::parsePayload(binary, sizeof(binary), 0, SRC_EMG_BLE, pkt));
  assert(pkt.seq == 65535 && arb.evaluate(pkt, profile).command == CMD_SELECT);
  auto check = [&](const char* wire, MtRejectReason expected) {
    assert(MtBleInputAdapter::parsePayload(reinterpret_cast<const uint8_t*>(wire),
                                          strlen(wire), 600, SRC_EMG_BLE, pkt));
    const auto r = arb.evaluate(pkt, profile);
    assert(r.rejectReason == expected);
    assert(r.accepted == (expected == REJ_NONE));
  };
  check("65536,REST,1", REJ_MISSING_SEQ);
  check(",REST,1", REJ_MISSING_SEQ);
  check("0,RESTORE,1", REJ_UNKNOWN_SIGNAL);
  check("NEXT", REJ_UNKNOWN_SIGNAL);
  check(R"({"seq":0,"g":"IDLE","c":1})", REJ_UNKNOWN_SIGNAL);
  assert(!arb.isArmedByRest());
  check(R"({"seq":0,"g":"REST","c":0.7})", REJ_NONE);
  assert(arb.isArmedByRest());
  check("1,CLENCH,1", REJ_UNMAPPED_SIGNAL);
}

static void replayContract() {
  MtInputArbiter arb;
  MtAacStateMachine sm;
  sm.setProfileIndex(0);
  sm.jumpQuickTalk();
  const auto& profile = sm.activeProfile();
  unsigned t, speech = 0;
  char wire[96];
  while (scanf("%u %95s", &t, wire) == 2) {
    const char* result = wire;
    if (!strcmp(wire, "LINK_UP") || !strcmp(wire, "LINK_DOWN")) {
      const bool up = !strcmp(wire, "LINK_UP");
      arb.setConnected(up, profile.requireRestBetweenActions);
      sm.setPausedDisconnected(!up);
    } else if (!strcmp(wire, "SCAN_TICK")) {
      sm.stepNext();
    } else {
      MtInputPacket pkt{};
      assert(MtBleInputAdapter::parsePayload(reinterpret_cast<const uint8_t*>(wire),
                                            strlen(wire), t, SRC_SERIAL_SIM, pkt));
      const auto r = arb.evaluate(pkt, profile);
      if (r.accepted) {
        assert(r.command == CMD_SELECT || r.command == CMD_IDLE);
        result = r.command == CMD_SELECT ? "SELECT" : "IDLE";
        if (r.command == CMD_SELECT && sm.selectFocused()) ++speech;
      } else {
        switch (r.rejectReason) {
          case REJ_DISCONNECTED: result = "PAUSED_DISCONNECTED"; break;
          case REJ_MISSING_CONFIDENCE: result = "MISSING_CONFIDENCE"; break;
          case REJ_DUPLICATE_SEQ: result = "DUPLICATE_SEQ"; break;
          case REJ_STALE_SEQ: result = "STALE_SEQ"; break;
          case REJ_MISSING_SEQ: result = "MISSING_SEQ"; break;
          case REJ_UNKNOWN_SIGNAL: result = "UNKNOWN_SIGNAL"; break;
          case REJ_LOW_CONFIDENCE: result = "LOW_CONFIDENCE"; break;
          case REJ_NEEDS_REST: result = "NEEDS_REST_REARM"; break;
          case REJ_REFRACTORY: result = "REFRACTORY_WINDOW"; break;
          case REJ_UNMAPPED_SIGNAL: result = "UNMAPPED_SIGNAL"; break;
          default: assert(false);
        }
      }
    }
    printf("%s %d %d %d %u %u\n", result, arb.isArmedByRest(), sm.isPausedDisconnected(),
           sm.hasPendingConfirm() ? int(sm.confirmFocusIndex()) : -1, sm.focusIndex(), speech);
  }
}
#endif

int main() {
#ifdef MT_PARSER_HOST_TEST
  testWireContract();
  replayContract();
  return 0;
#endif
  testNativeSettings();
  testMissingConfidenceAndExperimentalGuardrails();
  testReconnectRearming();
  testL1ToL4AndResearchConfirmationLock();
  printf("C++ cross-platform interaction & reliability tests PASSED.\n");
  return 0;
}
