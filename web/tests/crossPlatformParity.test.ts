import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import firmwareHeader from '../../firmware/cores3/include/shared_aac_data.h?raw';
import {
  AacDataContext,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  UiLayout,
  UserProfile,
} from '../src/engine/types';

describe('Cross-Platform Web <-> Native CoreS3 Firmware Parity & Memory Bounds', () => {
  it('keeps firmware shared_aac_data.h in 1:1 structural parity with shared/*.json', () => {
    expect(firmwareHeader).toContain('#define MT_SPEC_VERSION "0.4.0"');
    expect(firmwareHeader).toContain('uint16_t l1Index;');
    expect(firmwareHeader).toContain('uint16_t l2Index;');
    expect(firmwareHeader).toContain(
      `static constexpr size_t MT_L1_COUNT = ${rawVocab.l1Categories.length};`
    );
    expect(firmwareHeader).toContain(
      `static constexpr size_t MT_L2_COUNT = ${rawVocab.l2Subcategories.length};`
    );
    expect(firmwareHeader).toContain(
      `static constexpr size_t MT_L3_COUNT = ${rawVocab.l3Phrases.length};`
    );
    expect(firmwareHeader).toContain(
      `static constexpr size_t MT_PROFILE_COUNT = ${rawProfiles.length};`
    );

    for (const l1 of rawVocab.l1Categories) {
      expect(firmwareHeader).toContain(`"${l1.id}"`);
    }
    for (const l2 of rawVocab.l2Subcategories) {
      expect(firmwareHeader).toContain(`"${l2.id}"`);
    }
  });

  it('guarantees every screen across all L1/L2/L3 nodes and all 3 layouts fits strictly within firmware MAX_TARGETS (24)', () => {
    const FIRMWARE_MAX_TARGETS = 24;
    const layouts: UiLayout[] = [
      'INDUSTRIAL_LIST',
      'CAROUSEL',
      'SINGLE_FOCUS',
      'GRID_2X2',
    ];

    for (const uiLayout of layouts) {
      const ctx: AacDataContext = {
        l1Categories: rawVocab.l1Categories as L1Category[],
        l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
        l3Phrases: rawVocab.l3Phrases as L3Phrase[],
        repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
        profile: { ...(rawProfiles[1] as UserProfile), uiLayout },
      };

      const l1Targets = getVisibleScanTargets(createInitialAacState(), ctx);
      expect(l1Targets.length).toBeGreaterThan(0);
      expect(l1Targets.length).toBeLessThanOrEqual(FIRMWARE_MAX_TARGETS);

      for (const l1 of ctx.l1Categories) {
        const l2Targets = getVisibleScanTargets(
          {
            ...createInitialAacState(),
            screen: 'L2_SUBCATEGORIES',
            activeL1Id: l1.id,
          },
          ctx
        );
        expect(l2Targets.length).toBeGreaterThan(5);
        expect(l2Targets.length).toBeLessThanOrEqual(FIRMWARE_MAX_TARGETS);
      }

      for (const l2 of ctx.l2Subcategories) {
        const l3Targets = getVisibleScanTargets(
          {
            ...createInitialAacState(),
            screen: 'L3_EXPRESSIONS',
            activeL1Id: l2.l1Id,
            activeL2Id: l2.id,
          },
          ctx
        );
        expect(l3Targets.length).toBeGreaterThan(5);
        expect(l3Targets.length).toBeLessThanOrEqual(FIRMWARE_MAX_TARGETS);
      }
    }
  });
});
