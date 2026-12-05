/**
 * Portable C++17 Cross-Platform Interaction & Reliability Test Suite
 * Exercises firmware/cores3/src/input_arbiter.cpp and aac_state_machine.cpp directly
 * on host CI (g++ -std=c++17) without requiring physical ESP32-S3 hardware.
 */
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "shared_aac_data.h"
#include "input_arbiter.h"
#include "aac_state_machine.h"
#include "haptic_adapter.h"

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
}

int main() {
  testMissingConfidenceAndExperimentalGuardrails();
  testReconnectRearming();
  testL1ToL4AndResearchConfirmationLock();
  printf("C++ cross-platform interaction & reliability tests PASSED.\n");
  return 0;
}
