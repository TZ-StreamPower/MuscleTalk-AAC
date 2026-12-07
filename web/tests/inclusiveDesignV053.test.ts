import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import rawTokens from '@shared/design-tokens.json';
import rawPictograms from '@shared/pictograms.json';
import {
  AacDataContext,
  createInitialAacState,
  getCategoryBlockKey,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import {
  FollowUpItem,
  IconId,
  L1Category,
  L2Subcategory,
  L3Phrase,
  SemanticBlockKey,
  UiLayout,
  UserProfile,
} from '../src/engine/types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = relLuminance(hexA);
  const lb = relLuminance(hexB);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const LIGHT_SEMANTIC_BLOCKS: Record<SemanticBlockKey, { bg: string; ink: string }> = {
  'signal-orange': { bg: '#D94A1E', ink: '#110D0A' },
  'steel-blue': { bg: '#346B8E', ink: '#FAF8F3' },
  emerald: { bg: '#116244', ink: '#FAF8F3' },
  'ochre-brass': { bg: '#C79C34', ink: '#14110B' },
  'mist-teal': { bg: '#86A6B5', ink: '#10161A' },
  'crimson-plum': { bg: '#9B1B42', ink: '#FAF8F3' },
  'warm-clay': { bg: '#DECAC0', ink: '#171310' },
  'indigo-navy': { bg: '#1B204E', ink: '#FAF8F3' },
  'neutral-plate': { bg: '#F6F3EB', ink: '#181613' },
};

const DARK_SEMANTIC_BLOCKS: Record<SemanticBlockKey, { bg: string; ink: string }> = {
  'signal-orange': { bg: '#E55B30', ink: '#120D0A' },
  'steel-blue': { bg: '#5E97BC', ink: '#0D1318' },
  emerald: { bg: '#23B574', ink: '#08140E' },
  'ochre-brass': { bg: '#E5B942', ink: '#14110A' },
  'mist-teal': { bg: '#789DAE', ink: '#0E1418' },
  'crimson-plum': { bg: '#B82854', ink: '#FAF8F3' },
  'warm-clay': { bg: '#CBB5A8', ink: '#16120F' },
  'indigo-navy': { bg: '#293275', ink: '#FAF8F3' },
  'neutral-plate': { bg: '#22262E', ink: '#F6F3EC' },
};

describe('v0.5.3 Inclusive AAC Design, Functional Colour-Blocking & WCAG 2.2 AA Contrast', () => {
  it('covers all 8 L1, 29 L2, and 20 high-frequency L3 expressions in shared/pictograms.json with valid IconIds', () => {
    const l1s = rawVocab.l1Categories as L1Category[];
    const l2s = rawVocab.l2Subcategories as L2Subcategory[];
    const l3s = rawVocab.l3Phrases as L3Phrase[];

    expect(l1s).toHaveLength(8);
    expect(l2s).toHaveLength(29);
    expect(Object.keys(rawPictograms.l1)).toHaveLength(8);
    expect(Object.keys(rawPictograms.l2)).toHaveLength(29);
    expect(rawPictograms.highFrequencyL3).toHaveLength(20);

    const l1Map = rawPictograms.l1 as Record<string, { icon: IconId }>;
    const l2Map = rawPictograms.l2 as Record<string, { icon: IconId }>;
    for (const c of l1s) expect(l1Map[c.id]?.icon).toBeTruthy();
    for (const s of l2s) expect(l2Map[s.id]?.icon).toBeTruthy();

    const l3Set = new Set(l3s.map((p) => p.id));
    for (const id of rawPictograms.highFrequencyL3) {
      expect(l3Set.has(id)).toBe(true);
    }
  });

  it('propagates consistent full-surface semantic colour blocks across L1, L2, and L3 across all 4 display layouts', () => {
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
        profile: { ...(rawProfiles[0] as UserProfile), uiLayout },
      };

      const l1Cards = getVisibleScanTargets(createInitialAacState(), ctx).filter(
        (t) => !t.isDock
      );
      expect(l1Cards.every((t) => Boolean(t.semanticBlock))).toBe(true);

      for (const l1 of ctx.l1Categories) {
        const expectedBlock = getCategoryBlockKey(l1.id, l1.accent);
        const l2Cards = getVisibleScanTargets(
          {
            ...createInitialAacState(),
            screen: 'L2_SUBCATEGORIES',
            activeL1Id: l1.id,
          },
          ctx
        ).filter((t) => t.kind === 'L2_ITEM');
        expect(l2Cards.length).toBeGreaterThan(0);
        for (const c of l2Cards) {
          expect(c.semanticBlock).toBe(expectedBlock);
        }

        const firstL2 = ctx.l2Subcategories.find((s) => s.l1Id === l1.id)!;
        const l3Cards = getVisibleScanTargets(
          {
            ...createInitialAacState(),
            screen: 'L3_EXPRESSIONS',
            activeL1Id: l1.id,
            activeL2Id: firstL2.id,
          },
          ctx
        ).filter((t) => t.kind === 'L3_ITEM');
        expect(l3Cards.length).toBeGreaterThan(0);
        for (const c of l3Cards) {
          expect(c.semanticBlock).toBe(expectedBlock);
        }
      }
    }
  });

  it('meets WCAG 2.2 AA (>= 4.5:1 text contrast) on all 9 semantic colour blocks and base surfaces in Light and Dark themes', () => {
    const light = rawTokens.themes.light;
    const dark = rawTokens.themes.dark;

    expect(contrastRatio(light.ink, light.row)).toBeGreaterThanOrEqual(7.0);
    expect(contrastRatio(light.inkSecondary, light.row)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light.focusInk, light.focusBg)).toBeGreaterThanOrEqual(7.0);
    expect(contrastRatio(light.focusBorder, light.surface)).toBeGreaterThanOrEqual(3.0);

    expect(contrastRatio(dark.ink, dark.row)).toBeGreaterThanOrEqual(7.0);
    expect(contrastRatio(dark.inkSecondary, dark.row)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark.focusInk, dark.focusBg)).toBeGreaterThanOrEqual(7.0);
    expect(contrastRatio(dark.focusBorder, dark.surface)).toBeGreaterThanOrEqual(3.0);

    for (const [key, pair] of Object.entries(LIGHT_SEMANTIC_BLOCKS)) {
      expect(
        contrastRatio(pair.ink, pair.bg),
        `Light block ${key}`
      ).toBeGreaterThanOrEqual(4.5);
    }

    for (const [key, pair] of Object.entries(DARK_SEMANTIC_BLOCKS)) {
      expect(
        contrastRatio(pair.ink, pair.bg),
        `Dark block ${key}`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
