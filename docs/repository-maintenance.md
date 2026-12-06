# Repository Maintenance & Release Hygiene (`v0.5.2`)

1. **Branch & Tag Preservation**:
   - `main` (`v0.1.0`) and all historical version branches/tags (`v0.2.0`, `v0.3.0`, `v0.3.1`, `v0.4.0`, `v0.4.1`, `v0.5.0`, `v0.5.1`, `v0.5.2`) must remain intact and never be force-pushed or overwritten.
   - Active `v0.5.x` development stays on dedicated feature branches (`feature/v0.5.2-expressive-intelligence`) without premature merging into `main`.

2. **Cross-Platform Sync & CI Parity**:
   - Always run `npm run sync:firmware` after editing any `shared/*.json` or `shared/locales/*.json` file so `firmware/cores3/include/shared_aac_data.h` stays in 1:1 parity (`git diff --exit-code` in CI).
   - Portable C++17 host tests (`cross_platform_test.cpp` with `input_arbiter.cpp`, `aac_state_machine.cpp`, `l4_audio_bridge.cpp`, and `over_256_test.cpp` with `-DMT_TEST_OVER_256`) must compile cleanly with `-std=c++17 -Wall -Wextra -Werror` (zero `-Wformat-truncation` warnings on Linux GCC).

3. **Secrets & Audio Asset Redistribution Hygiene**:
   - Never commit `.env` files, API keys (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`), or gateway session tokens (`MT_L4_SESSION_TOKEN` stays in volatile runtime memory).
   - Proprietary OS-synthesized `.wav` files in `dist/audio-pack/` (`568` clips) and `dist/audio-pack-expressive-pilot/` (`40` clips) remain gitignored; regenerate locally with `npm run build:audio-pack` / `npm run build:expressive-pilot`.

4. **Mock-First Testing & Release Gate**:
   - Default all automated tests and benchmarks to offline/mock providers (`liveApiApproved: false`). Never execute paid external LLM calls without explicit user approval.
   - Publish GitHub prereleases only after remote `Firmware & Web Verification CI` passes for the exact tagged commit SHA.
