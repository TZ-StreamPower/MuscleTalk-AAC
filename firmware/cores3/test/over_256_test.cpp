/**
 * C++17 Test: Verifies MtAacStateMachine handles > 256 L3 phrases (indices 272 & 273)
 * without uint8_t wraparound or truncation.
 */
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "aac_state_machine.h"

int main() {
  static_assert(sizeof(MtScanTarget::refIndex) >= 2, "refIndex must be uint16_t");
  static_assert(sizeof(MtL3Phrase::l2Index) >= 2, "l2Index must be uint16_t");
  static_assert(MT_L3_COUNT == 274, "Expected 274 synthetic phrases (>256)");

  MtAacStateMachine sm;
  assert(sm.screen() == SCR_L1_CATEGORIES);

  // Enter L1 -> L2
  assert(sm.selectFocused() == nullptr);
  assert(sm.screen() == SCR_L2_SUBCATEGORIES);

  // Move to L2 index 1 ("l2-over256", which holds L3 indices 272 and 273)
  sm.stepNext();
  assert(sm.selectFocused() == nullptr);
  assert(sm.screen() == SCR_L3_EXPRESSIONS);

  MtScanTarget targets[MtAacStateMachine::MAX_TARGETS];
  const size_t count = sm.buildTargets(targets);
  assert(count >= 2);
  assert(targets[0].kind == TGT_L3_ITEM);
  assert(targets[0].refIndex == 272);
  assert(strcmp(targets[0].id, "l3-over-272") == 0);
  assert(targets[1].kind == TGT_L3_ITEM);
  assert(targets[1].refIndex == 273);
  assert(strcmp(targets[1].id, "l3-over-273") == 0);

  // Speak phrase at index 272 -> enters SCR_FOLLOWUP_VIEW for phrase 272 (not wrapped to index 16!)
  const char* spoken = sm.selectFocused();
  assert(spoken != nullptr && strcmp(spoken, "l3-over-272") == 0);
  assert(sm.screen() == SCR_FOLLOWUP_VIEW);

  const size_t fuCount = sm.buildTargets(targets);
  assert(fuCount >= 2);
  assert(targets[0].kind == TGT_FOLLOWUP_ITEM);
  assert(strcmp(targets[0].id, "fu-272") == 0);

  // Open L4 from follow-up view for phrase 272
  assert(targets[1].kind == TGT_L4_OPEN);
  assert(targets[1].refIndex == 272);
  assert(sm.activateTargetAt(1) == nullptr);
  assert(sm.screen() == SCR_L4_EXTENDED);

  const size_t l4Count = sm.buildTargets(targets);
  assert(l4Count >= 1);
  assert(targets[0].kind == TGT_L4_CANDIDATE);
  assert(strstr(targets[0].speech, "272") != nullptr);

  printf("C++ >256 phrase uint16_t indexing test PASSED (MT_L3_COUNT=%u, refIndex=272/273).\n",
         static_cast<unsigned>(MT_L3_COUNT));
  return 0;
}
