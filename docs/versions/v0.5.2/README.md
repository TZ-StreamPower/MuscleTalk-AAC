# v0.5.2 (`feature/v0.5.2-expressive-intelligence`)

- **Branch / Tag**: `feature/v0.5.2-expressive-intelligence` / `v0.5.2`
- **Highlights**:
  - Expressive personality, mood, intensity & explicit context integration in L4 generation (`OfflineStubLlmAdapter`, `MockIntelligentL4Provider`, `local-l4-gateway.mjs`)
  - Consent, refusal, urgency (`URGENCY_DOWNGRADED`), negation & autonomy preservation
  - Confirm Speech optional wording regeneration (`↻ Regenerate`) + mandatory explicit reconfirmation across Web & native CoreS3 (`MtAacStateMachine::regenerateConfirmWording`)
  - Bounded token budgets (`64–512`), request deduplication, `AbortController` cancellation & `liveApiApproved` gate
  - 30-case bilingual benchmark (`scripts/run-l4-benchmark.mjs`) with strict `MEASURED` vs `SIMULATED` separation (`0` paid API calls)
  - Linux GCC `-Werror=format-truncation` and `l4_audio_bridge.cpp` CI linker fixes
- **Verification**: `13` Vitest suites (`45` tests), `tsc -b && vite build`, strict `-O2 -Wall -Wextra -Werror` C++17 `cross_platform_test.cpp` + `over_256_test.cpp`, PlatformIO `m5stack-cores3` build, and GitHub Actions CI.
