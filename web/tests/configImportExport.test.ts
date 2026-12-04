import { describe, expect, it } from 'vitest';
import rawScenarios from '@shared/scenarios.json';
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
  PhraseItem,
  ScenarioMeta,
  UserProfile,
} from '../src/engine/types';

describe('Configuration Bundle & Open Board Format (.obf) Interoperability', () => {
  it('round-trips MuscleTalk v0.1.0 JSON configuration bundle cleanly', () => {
    const profiles = structuredClone(rawProfiles) as UserProfile[];
    profiles[0].scanIntervalMs = 2400;

    const phrases = structuredClone(rawVocab.phrases) as PhraseItem[];
    phrases[0].label = 'Custom Yes';

    const bundle = exportMuscleTalkBundle({
      activeProfileId: 'single-switch-scan',
      profiles,
      phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
    });

    const parsed = parseMuscleTalkBundle(JSON.stringify(bundle));
    expect(parsed.activeProfileId).toBe('single-switch-scan');
    expect(parsed.profiles[0].scanIntervalMs).toBe(2400);
    expect(parsed.phrases[0].label).toBe('Custom Yes');
  });

  it('rejects invalid or unsupported configuration bundles', () => {
    expect(() => parseMuscleTalkBundle('{bad json')).toThrow(/Invalid JSON/);
    expect(() =>
      parseMuscleTalkBundle(JSON.stringify({ version: '9.9.9', profiles: [], phrases: [] }))
    ).toThrow(/Unsupported MuscleTalk bundle version/);
  });

  it('exports and imports Open Board Format (open-board-0.1) preserving follow-ups', () => {
    const scenarios = rawScenarios as ScenarioMeta[];
    const phrases = rawVocab.phrases as PhraseItem[];

    const obf = exportToOpenBoardFormat(phrases, scenarios, 'healthcare');
    expect(obf.format).toBe('open-board-0.1');
    expect(obf.buttons.length).toBeGreaterThanOrEqual(6);
    expect(obf.grid.columns).toBe(3);

    const reimported = importFromOpenBoardFormat(JSON.stringify(obf), 'healthcare');
    expect(reimported).toHaveLength(obf.buttons.length);
    expect(reimported[0].id).toBe('hc-pain');
    expect(reimported[0].followUps).toHaveLength(3);
  });
});
