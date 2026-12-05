import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import rawVocabTranslations from '@shared/locales/vocab-translations.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import { computeVocabCoveragePct } from '../src/engine/i18n';
import {
  AacState,
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  LocaleCode,
  UiLayout,
  UserProfile,
} from '../src/engine/types';

const VALID_FIRMWARE_ICONS = new Set([
  'speech', 'cup', 'medical', 'wave', 'compass',
  'clock', 'undo', 'question', 'ear', 'check',
  'stop', 'rest', 'hand', 'chair', 'sensor',
  'heart', 'note', 'plate', 'door', 'sun',
  'glasses', 'pill', 'alert', 'bell', 'music',
  'star', 'back', 'home', 'more', 'prev', 'spark', 'settings',
]);

describe('v0.3.1 Expanded AAC Corpus Validation (240+ Semantic Expressions, Multilingual & Hardware Bounds)', () => {
  const l1s = rawVocab.l1Categories as L1Category[];
  const l2s = rawVocab.l2Subcategories as L2Subcategory[];
  const l3s = rawVocab.l3Phrases as L3Phrase[];
  const repairs = rawVocab.repairPhrases as FollowUpItem[];
  const tr = rawVocabTranslations as Record<string, any>;

  it('contains >= 240 unique L3 semantic expressions and fits uint16_t firmware refIndex (<= 65535)', () => {
    expect(l1s.length).toBe(8);
    expect(l2s.length).toBeGreaterThanOrEqual(28);
    expect(l3s.length).toBeGreaterThanOrEqual(240);
    expect(l3s.length).toBeLessThanOrEqual(65535);
    expect(repairs.length).toBeGreaterThanOrEqual(8);
  });

  it('has zero duplicate IDs, zero duplicate utterances (EN & zh-Hans), and valid schema lengths/icons', () => {
    const seenIds = new Set<string>();
    const assertUniqueId = (id: string) => {
      expect(seenIds.has(id), `Duplicate ID: ${id}`).toBe(false);
      seenIds.add(id);
    };

    const l1Ids = new Set(l1s.map((c) => c.id));
    const l2Ids = new Set(l2s.map((s) => s.id));

    for (const c of l1s) {
      assertUniqueId(c.id);
      expect(c.shortLabel.length).toBeLessThanOrEqual(18);
      expect(VALID_FIRMWARE_ICONS.has(c.icon)).toBe(true);
    }

    for (const s of l2s) {
      assertUniqueId(s.id);
      expect(l1Ids.has(s.l1Id)).toBe(true);
      expect(s.shortLabel.length).toBeLessThanOrEqual(18);
      expect(VALID_FIRMWARE_ICONS.has(s.icon)).toBe(true);
    }

    const enSpeeches = new Set<string>();
    const zhSpeeches = new Set<string>();
    const enL2Labels = new Set<string>();
    const zhL2Labels = new Set<string>();

    for (const p of l3s) {
      assertUniqueId(p.id);
      expect(l1Ids.has(p.l1Id)).toBe(true);
      expect(l2Ids.has(p.l2Id)).toBe(true);
      expect(p.label.length).toBeLessThanOrEqual(20);
      expect(p.speech.trim().length).toBeGreaterThan(3);
      expect(VALID_FIRMWARE_ICONS.has(p.icon)).toBe(true);
      expect(p.followUps.length).toBeLessThanOrEqual(3);

      const normEnSpeech = p.speech.trim().toLowerCase();
      expect(enSpeeches.has(normEnSpeech), `Duplicate EN speech: ${p.speech}`).toBe(false);
      enSpeeches.add(normEnSpeech);

      const enPair = `${p.l2Id}::${p.label.trim().toLowerCase()}`;
      expect(enL2Labels.has(enPair), `Duplicate EN label in L2: ${enPair}`).toBe(false);
      enL2Labels.add(enPair);

      const zhEntry = tr['zh-Hans']?.phrases?.[p.id];
      expect(zhEntry, `Missing zh-Hans for ${p.id}`).toBeDefined();
      expect(zhSpeeches.has(zhEntry.speech.trim()), `Duplicate ZH speech: ${zhEntry.speech}`).toBe(false);
      zhSpeeches.add(zhEntry.speech.trim());

      const zhPair = `${p.l2Id}::${zhEntry.label.trim()}`;
      expect(zhL2Labels.has(zhPair), `Duplicate ZH label in L2: ${zhPair}`).toBe(false);
      zhL2Labels.add(zhPair);

      for (const fu of p.followUps) {
        assertUniqueId(fu.id);
        expect(fu.label.length).toBeLessThanOrEqual(20);
        expect(VALID_FIRMWARE_ICONS.has(fu.icon)).toBe(true);
        expect(tr['zh-Hans']?.phrases?.[fu.id]?.speech?.length).toBeGreaterThan(0);
      }
    }

    for (const r of repairs) {
      assertUniqueId(r.id);
      expect(r.label.length).toBeLessThanOrEqual(20);
      expect(VALID_FIRMWARE_ICONS.has(r.icon)).toBe(true);
      expect(tr['zh-Hans']?.phrases?.[r.id]?.speech?.length).toBeGreaterThan(0);
    }
  });

  it('provides 100% EN & zh-Hans completeness and expanded ES/FR/DE/PT packs across all L2 subcategories', () => {
    expect(computeVocabCoveragePct(l3s, 'en')).toBe(100);
    expect(computeVocabCoveragePct(l3s, 'zh-Hans')).toBe(100);

    for (const c of l1s) {
      expect(tr['zh-Hans']?.l1?.[c.id]?.shortLabel?.length).toBeGreaterThan(0);
    }
    for (const s of l2s) {
      expect(tr['zh-Hans']?.l2?.[s.id]?.shortLabel?.length).toBeGreaterThan(0);
    }
    for (const stub of rawVocab.l4Extension.offlineStubTemplates) {
      expect(tr['zh-Hans']?.l4?.[stub.id]?.label?.length).toBeGreaterThan(0);
    }

    const euroLocales: LocaleCode[] = ['es', 'fr', 'de', 'pt'];
    for (const lc of euroLocales) {
      const pack = tr[lc];
      expect(Object.keys(pack.l1).length).toBe(l1s.length);
      expect(Object.keys(pack.l2).length).toBe(l2s.length);
      for (const r of repairs) {
        expect(pack.phrases[r.id]?.speech?.length).toBeGreaterThan(0);
      }
      // Every L2 subcategory has translated priority expressions
      for (const s of l2s) {
        const translatedInL2 = l3s.filter((p) => p.l2Id === s.id && pack.phrases[p.id]);
        expect(translatedInL2.length, `${lc} coverage in ${s.id}`).toBeGreaterThanOrEqual(1);
      }
      expect(computeVocabCoveragePct(l3s, lc)).toBeGreaterThanOrEqual(35);
    }
  });

  it('enforces CoreS3 native Font2 printable ASCII on EN and clean BMP CJK glyphs on zh-Hans', () => {
    const asciiRegex = /^[\x20-\x7E]+$/;
    for (const p of l3s) {
      expect(asciiRegex.test(p.label), `Non-ASCII EN label on ${p.id}: ${p.label}`).toBe(true);
      expect(asciiRegex.test(p.speech), `Non-ASCII EN speech on ${p.id}: ${p.speech}`).toBe(true);
      for (const fu of p.followUps) {
        expect(asciiRegex.test(fu.label)).toBe(true);
        expect(asciiRegex.test(fu.speech)).toBe(true);
      }
    }

    const zhJson = JSON.stringify(tr['zh-Hans']);
    for (const ch of zhJson) {
      const cp = ch.codePointAt(0) ?? 0;
      // Must fit strictly in BMP (no emoji / surrogate pairs) for M5GFX efontCN_12
      expect(cp).toBeLessThanOrEqual(0xffff);
    }
  });

  it('paginates cleanly in GRID_2X2 and fits FAVOURITES_VIEW & REPAIR_VIEW within firmware MAX_TARGETS (24)', () => {
    const FIRMWARE_MAX_TARGETS = 24;
    const layouts: UiLayout[] = ['INDUSTRIAL_LIST', 'CAROUSEL', 'SINGLE_FOCUS', 'GRID_2X2'];

    for (const uiLayout of layouts) {
      const ctx: AacDataContext = {
        l1Categories: l1s,
        l2Subcategories: l2s,
        l3Phrases: l3s,
        repairPhrases: repairs,
        profile: { ...(rawProfiles[0] as UserProfile), uiLayout },
      };

      const favTargets = getVisibleScanTargets(
        { ...createInitialAacState(), screen: 'FAVOURITES_VIEW' },
        ctx
      );
      expect(favTargets.length).toBeGreaterThan(5);
      expect(favTargets.length).toBeLessThanOrEqual(FIRMWARE_MAX_TARGETS);

      const repairTargets = getVisibleScanTargets(
        { ...createInitialAacState(), screen: 'REPAIR_VIEW' },
        ctx
      );
      expect(repairTargets.length).toBeGreaterThan(5);
      expect(repairTargets.length).toBeLessThanOrEqual(FIRMWARE_MAX_TARGETS);
    }

    // Verify GRID_2X2 pagination cycles cleanly through variable-sized L2 subcategories
    const gridCtx: AacDataContext = {
      l1Categories: l1s,
      l2Subcategories: l2s,
      l3Phrases: l3s,
      repairPhrases: repairs,
      profile: { ...(rawProfiles[0] as UserProfile), uiLayout: 'GRID_2X2' },
    };

    let state: AacState = {
      ...createInitialAacState(),
      screen: 'L3_EXPRESSIONS',
      activeL1Id: 'l1-daily-needs',
      activeL2Id: 'l2-dn-shopping',
    };
    const page0Targets = getVisibleScanTargets(state, gridCtx);
    const moreIdx = page0Targets.findIndex((t) => t.kind === 'PAGE_NEXT');
    expect(moreIdx).toBeGreaterThanOrEqual(0);
    expect(page0Targets[moreIdx].label).toContain('More (1/');

    state = { ...state, focusIndex: moreIdx };
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, gridCtx);
    expect(state.pageIndex).toBe(1);
  });
});
