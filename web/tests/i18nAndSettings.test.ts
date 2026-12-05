import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import { ReservedNoopHapticAdapter } from '../src/engine/hapticAdapter';
import {
  computeVocabCoveragePct,
  getLanguageDescriptor,
  tUi,
} from '../src/engine/i18n';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  UserProfile,
} from '../src/engine/types';

describe('v0.3.0 Multilingual Architecture, Industrial List & Muscle-Navigable Settings', () => {
  const phrases = rawVocab.l3Phrases as L3Phrase[];

  it('provides 100% bundled coverage for English and Simplified Chinese, partial core for ES/FR/DE/PT, and honest 0% extensible slots for JA/KO/AR/HI', () => {
    expect(computeVocabCoveragePct(phrases, 'en')).toBe(100);
    expect(computeVocabCoveragePct(phrases, 'zh-Hans')).toBe(100);

    const esPct = computeVocabCoveragePct(phrases, 'es');
    expect(esPct).toBeGreaterThan(0);
    expect(esPct).toBeLessThan(100);

    expect(computeVocabCoveragePct(phrases, 'ja')).toBe(0);
    expect(computeVocabCoveragePct(phrases, 'ar')).toBe(0);
    expect(getLanguageDescriptor('ar').dir).toBe('rtl');
    expect(getLanguageDescriptor('ar').tier).toBe('EXTENSIBLE_SLOT');
  });

  it('supports independent UI language and Communication language preferences', () => {
    const ctx: AacDataContext = {
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
      profile: rawProfiles[0] as UserProfile,
      languages: {
        uiLocale: 'en',
        commLocale: 'zh-Hans',
        voiceLocale: 'zh-Hans',
      },
    };

    const targets = getVisibleScanTargets(createInitialAacState(), ctx);
    // Content uses commLocale (zh-Hans), while dock chrome uses uiLocale (en)
    expect(targets[0].label).toBe('快速交流');
    const quickDock = targets.find((t) => t.kind === 'DOCK_QUICK_TALK');
    expect(quickDock?.label).toBe(tUi('nav.quick', 'en'));
  });

  it('navigates the on-device iPod-style Settings hierarchy via muscle commands and emits mutations', () => {
    const ctx: AacDataContext = {
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
      profile: rawProfiles[2] as UserProfile,
      themeMode: 'dark',
    };

    let state = createInitialAacState();
    state = aacReducer(state, { type: 'OPEN_SETTINGS' }, ctx);
    expect(state.screen).toBe('SETTINGS_ROOT');

    // Select first group ("Appearance") -> SETTINGS_GROUP
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    expect(state.screen).toBe('SETTINGS_GROUP');
    expect(state.activeSettingsGroup).toBe('appearance');

    // Select first item ("Theme") -> emits TOGGLE_THEME mutation
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1200 }, ctx);
    expect(state.pendingSettingMutation).toBe('TOGGLE_THEME');
    expect(state.mutationSeq).toBe(1);
  });

  it('keeps the reserved HapticAdapter as a safe non-assuming stub', () => {
    const haptics = new ReservedNoopHapticAdapter();
    expect(haptics.hardwarePresent).toBe(false);
    const ev = haptics.trigger('SELECT', 5000);
    expect(ev.deliveredToHardware).toBe(false);
  });
});
