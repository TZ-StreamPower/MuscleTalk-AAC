import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  exportMuscleTalkBundle,
  exportToOpenBoardFormat,
  importFromOpenBoardFormat,
  parseMuscleTalkBundle,
} from '../src/engine/obfAdapter';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  UserProfile,
} from '../src/engine/types';

describe('v0.2.0 Hierarchical Bundle & Open Board Format (.obf) Interoperability', () => {
  it('round-trips MuscleTalk v0.2.0 hierarchical JSON bundle with personalised phrases and layouts', () => {
    const profiles = structuredClone(rawProfiles) as UserProfile[];
    profiles[0].uiLayout = 'SINGLE_FOCUS';

    const l3Phrases = structuredClone(rawVocab.l3Phrases) as L3Phrase[];
    l3Phrases.unshift({
      id: 'custom-l3-tea',
      l1Id: 'l1-daily-needs',
      l2Id: 'l2-dn-drink-food',
      label: 'Peppermint tea',
      speech: 'Could I have warm peppermint tea?',
      icon: 'cup',
      favourite: true,
      personalised: true,
      l4Extendable: true,
      followUps: [],
    });

    const bundle = exportMuscleTalkBundle({
      activeProfileId: 'directional-sim',
      profiles,
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
    });

    const parsed = parseMuscleTalkBundle(JSON.stringify(bundle));
    expect(parsed.version).toBe('0.3.0');
    expect(parsed.activeProfileId).toBe('directional-sim');
    expect(parsed.profiles[0].uiLayout).toBe('SINGLE_FOCUS');
    expect(parsed.l1Categories).toHaveLength(8);
    expect(parsed.l3Phrases[0].id).toBe('custom-l3-tea');
  });

  it('rejects malformed JSON or unsupported schema versions', () => {
    expect(() => parseMuscleTalkBundle('{broken')).toThrow(/Invalid JSON/);
    expect(() =>
      parseMuscleTalkBundle(JSON.stringify({ version: '0.1.0', profiles: [], l3Phrases: [] }))
    ).toThrow(/Unsupported MuscleTalk bundle version/);
  });

  it('exports and imports Open Board Format (open-board-0.1) preserving L1/L2 IDs and follow-ups', () => {
    const l1s = rawVocab.l1Categories as L1Category[];
    const phrases = rawVocab.l3Phrases as L3Phrase[];

    const obf = exportToOpenBoardFormat(phrases, l1s, 'l1-healthcare');
    expect(obf.format).toBe('open-board-0.1');
    expect(obf.buttons.length).toBeGreaterThanOrEqual(8);

    const reimported = importFromOpenBoardFormat(JSON.stringify(obf));
    expect(reimported).toHaveLength(obf.buttons.length);
    expect(reimported[0].l1Id).toBe('l1-healthcare');
    expect(reimported[0].l2Id).toBe('l2-hc-symptoms');
    expect(reimported[0].followUps.length).toBeGreaterThan(0);
  });
});
