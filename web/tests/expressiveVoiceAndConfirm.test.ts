import { describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import pilotReport from '@shared/expressive-audio-pilot-report.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import {
  ALL_VOICE_MOODS,
  applyExpressiveVoice,
  computeBoundedProsody,
  createDefaultVoicePersonality,
} from '../src/engine/expressiveVoice';
import { countNegations } from '../src/engine/intentGuards';
import { OfflineStubLlmAdapter } from '../src/engine/llmAdapter';
import {
  exportMuscleTalkBundle,
  parseMuscleTalkBundle,
} from '../src/engine/obfAdapter';
import {
  AacState,
  ControlMode,
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  UserProfile,
} from '../src/engine/types';

describe('v0.5.1 Expressive Voice & Personality Control, Intent Safety & 3-Mode Confirmation', () => {
  const phrases = rawVocab.l3Phrases as L3Phrase[];
  const yesPhrase = phrases.find((p) => p.id === 'l3-qt-definitely')!;
  const noPhrase = phrases.find((p) => p.id === 'l3-qt-no')!;
  const painPhrase = phrases.find((p) => p.id === 'l3-hc-pain')!;
  const waterPhrase = phrases.find((p) => p.id === 'l3-dn-water')!;

  it('separates communicative intent, wording style, and bounded Soft/Normal/Strong intensity without ever inverting consent or refusal', () => {
    // 1. Agreement + REFUSAL mood MUST NEVER turn agreement into refusal!
    const yesWithRefusalMood = applyExpressiveVoice({
      baseSpeech: yesPhrase.speech,
      locale: 'en',
      mood: 'REFUSAL',
      intensity: 'STRONG',
    });
    expect(yesWithRefusalMood.speech).toBe(yesPhrase.speech);
    expect(yesWithRefusalMood.safetyHeldVerbatim).toBe(true);
    expect(countNegations(yesWithRefusalMood.speech)).toBe(0);

    // 2. Refusal + CHEERFUL mood MUST NEVER add celebratory wording or drop negation!
    const noWithCheerful = applyExpressiveVoice({
      baseSpeech: noPhrase.speech,
      locale: 'en',
      mood: 'CHEERFUL',
      intensity: 'STRONG',
    });
    expect(noWithCheerful.speech).toBe(noPhrase.speech);
    expect(noWithCheerful.safetyHeldVerbatim).toBe(true);
    expect(countNegations(noWithCheerful.speech)).toBe(countNegations(noPhrase.speech));

    // 3. Pain phrase + CHEERFUL mood stays verbatim; EMPHATIC + STRONG adds urgency while keeping exact core
    const painCheerful = applyExpressiveVoice({
      baseSpeech: painPhrase.speech,
      locale: 'en',
      mood: 'CHEERFUL',
      intensity: 'NORMAL',
    });
    expect(painCheerful.speech).toBe(painPhrase.speech);

    const painEmphatic = applyExpressiveVoice({
      baseSpeech: painPhrase.speech,
      locale: 'en',
      mood: 'EMPHATIC',
      intensity: 'STRONG',
    });
    expect(painEmphatic.speech).toContain('I am having pain or discomfort right now');
    expect(painEmphatic.speech).toContain('really important');

    // 4. Prosody bounds & monotonic Soft < Normal < Strong intensity scaling across all 8 moods
    for (const mood of ALL_VOICE_MOODS) {
      const pSoft = computeBoundedProsody({ mood, intensity: 'SOFT' });
      const pNorm = computeBoundedProsody({ mood, intensity: 'NORMAL' });
      const pStrong = computeBoundedProsody({ mood, intensity: 'STRONG' });

      for (const pr of [pSoft, pNorm, pStrong]) {
        expect(pr.pitch).toBeGreaterThanOrEqual(0.65);
        expect(pr.pitch).toBeLessThanOrEqual(1.45);
        expect(pr.rate).toBeGreaterThanOrEqual(0.65);
        expect(pr.rate).toBeLessThanOrEqual(1.35);
        expect(pr.volume).toBeGreaterThanOrEqual(0.3);
        expect(pr.volume).toBeLessThanOrEqual(1.0);
      }
      expect(pSoft.volume).toBeLessThanOrEqual(pNorm.volume);
      expect(pNorm.volume).toBeLessThanOrEqual(pStrong.volume);
    }
  });

  it('supports optional mood/intensity selection in Confirm Speech across BINARY_SCAN, TWO_COMMAND & DIRECTIONAL for L3 and L4, keeping Speak Now as default focus and resetting temporary mood after speech', () => {
    const modes: ControlMode[] = ['BINARY_SCAN', 'TWO_COMMAND', 'DIRECTIONAL'];
    const offlineAdapter = new OfflineStubLlmAdapter(
      rawVocab.l4Extension.offlineStubTemplates as L4StubTemplate[]
    );

    for (const controlMode of modes) {
      const voice = createDefaultVoicePersonality();
      voice.defaultMood = 'NEUTRAL';
      voice.favouriteMoods = ['NEUTRAL', 'POLITE', 'EMPHATIC'];
      voice.resetMoodAfterSpeech = true;

      const ctx: AacDataContext = {
        l1Categories: rawVocab.l1Categories as L1Category[],
        l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
        l3Phrases: phrases,
        repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
        profile: {
          ...(rawProfiles[1] as UserProfile),
          controlMode,
          explicitConfirmation: true,
          voice,
        },
        llmAdapter: offlineAdapter,
      };

      // A) L3 Confirmation: Speak Now (0) is default focus; navigate to Mood (2), adjust to POLITE + STRONG, preview before confirming!
      let state: AacState = {
        ...createInitialAacState(),
        screen: 'L3_EXPRESSIONS',
        activeL1Id: 'l1-daily-needs',
        activeL2Id: 'l2-dn-drink-food',
        activePhrase: waterPhrase,
      };
      const l3Targets = getVisibleScanTargets(state, ctx);
      const waterIdx = l3Targets.findIndex((t) => t.id === 'l3-dn-water');
      state = aacReducer(
        state,
        { type: 'DIRECT_ACTIVATE_INDEX', index: waterIdx, timestampMs: 1000 },
        ctx
      );

      // Default focus MUST be Speak Now (0) with default NEUTRAL mood
      expect(state.pendingConfirm?.modalFocusIndex).toBe(0);
      expect(state.pendingConfirm?.mood).toBe('NEUTRAL');
      expect(state.pendingConfirm?.speech).toBe(waterPhrase.speech);

      // Navigate to Mood button (PREVIOUS wraps 0 -> 2 in DIRECTIONAL, or NEXT x2 in BINARY_SCAN / TWO_COMMAND)
      if (controlMode === 'DIRECTIONAL') {
        state = aacReducer(state, { type: 'PREVIOUS' }, ctx);
      } else {
        state = aacReducer(state, { type: 'NEXT' }, ctx);
        state = aacReducer(state, { type: 'NEXT' }, ctx);
      }
      expect(state.pendingConfirm?.modalFocusIndex).toBe(2);

      // Open adjust tray (SELECT) -> cycle Fav Mood (NEUTRAL -> POLITE) -> step to Intensity (adjustFocus 2) -> cycle NORMAL -> STRONG -> step to Done (adjustFocus 3) -> SELECT
      state = aacReducer(state, { type: 'SELECT', timestampMs: 1100 }, ctx);
      expect(state.pendingConfirm?.adjusting).toBe(true);
      state = aacReducer(state, { type: 'SELECT', timestampMs: 1200 }, ctx);
      expect(state.pendingConfirm?.mood).toBe('POLITE');

      state = aacReducer(state, { type: 'NEXT' }, ctx); // adjustFocus 1
      state = aacReducer(state, { type: 'NEXT' }, ctx); // adjustFocus 2 (Intensity)
      state = aacReducer(state, { type: 'SELECT', timestampMs: 1300 }, ctx);
      expect(state.pendingConfirm?.intensity).toBe('STRONG');

      // Live preview updated BEFORE speaking; utteranceHistory still 0!
      expect(state.pendingConfirm?.speech).toContain('Excuse me, if I may ask politely');
      expect(state.utteranceHistory).toHaveLength(0);

      // Done -> returns focus directly to Speak Now (0), then SELECT confirms speech!
      state = aacReducer(state, { type: 'NEXT' }, ctx); // adjustFocus 3 (Done)
      state = aacReducer(state, { type: 'SELECT', timestampMs: 1400 }, ctx);
      expect(state.pendingConfirm?.adjusting).toBe(false);
      expect(state.pendingConfirm?.modalFocusIndex).toBe(0);

      state = aacReducer(state, { type: 'SELECT', timestampMs: 1500 }, ctx);
      expect(state.utteranceHistory).toHaveLength(1);
      expect(state.lastSpoken?.voice?.mood).toBe('POLITE');
      expect(state.lastSpoken?.voice?.intensity).toBe('STRONG');

      // Temporary mood MUST reset after speech by default!
      expect(state.voiceSession).toBeNull();

      // B) L4 Confirmation also supports optional mood adjustment & Speak Now default focus
      state = { ...state, screen: 'L4_EXTENDED', activePhrase: painPhrase };
      state = aacReducer(state, { type: 'SELECT', timestampMs: 2000 }, ctx);
      expect(state.pendingConfirm?.level).toBe('L4');
      expect(state.pendingConfirm?.modalFocusIndex).toBe(0);
      expect(state.pendingConfirm?.mood).toBe('NEUTRAL'); // reset worked!
    }
  });

  it('persists per-profile voice personality settings across config export/import and keeps temporary mood when resetMoodAfterSpeech is false', () => {
    const customVoice = createDefaultVoicePersonality();
    customVoice.defaultMood = 'WARM';
    customVoice.defaultIntensity = 'SOFT';
    customVoice.favouriteMoods = ['WARM', 'CHEERFUL'];
    customVoice.pitchOffsetSt = 1.4;
    customVoice.rateScale = 0.9;
    customVoice.volume = 0.75;
    customVoice.resetMoodAfterSpeech = false;
    customVoice.presets.WARM = { pitchSt: 1.2, rate: -0.08, volumeFactor: 0.85 };

    const profiles = structuredClone(rawProfiles) as UserProfile[];
    profiles[0].voice = customVoice;

    const bundle = exportMuscleTalkBundle({
      activeProfileId: profiles[0].id,
      profiles,
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
    });

    const roundTripped = parseMuscleTalkBundle(JSON.stringify(bundle));
    expect(roundTripped.profiles[0].voice?.defaultMood).toBe('WARM');
    expect(roundTripped.profiles[0].voice?.pitchOffsetSt).toBe(1.4);
    expect(roundTripped.profiles[0].voice?.volume).toBe(0.75);
    expect(roundTripped.profiles[0].voice?.presets.WARM.pitchSt).toBe(1.2);
    // Profile 1 remains independent of Profile 0
    expect(roundTripped.profiles[1].voice).toBeUndefined();

    // Verify resetMoodAfterSpeech = false preserves temporary mood across utterances
    const ctxKeep: AacDataContext = {
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
      profile: { ...roundTripped.profiles[0], explicitConfirmation: true },
    };
    let st: AacState = {
      ...createInitialAacState(),
      screen: 'L3_EXPRESSIONS',
      activeL1Id: 'l1-daily-needs',
      activeL2Id: 'l2-dn-drink-food',
      activePhrase: waterPhrase,
    };
    const idx = getVisibleScanTargets(st, ctxKeep).findIndex(
      (t) => t.id === 'l3-dn-water'
    );
    st = aacReducer(st, { type: 'DIRECT_ACTIVATE_INDEX', index: idx, timestampMs: 100 }, ctxKeep);
    st = aacReducer(st, { type: 'SET_CONFIRM_MOOD', mood: 'ASSERTIVE' }, ctxKeep);
    st = aacReducer(st, { type: 'SELECT', timestampMs: 200 }, ctxKeep);
    expect(st.voiceSession?.mood).toBe('ASSERTIVE');
  });

  it('verifies the 20-phrase bilingual expressive-audio pilot report, 568 baseline WAV preservation, and documented TTS limitations', () => {
    expect(pilotReport.version).toBe('0.5.1');
    expect(pilotReport.representativePhrases).toBe(20);
    expect(pilotReport.totalPilotClips).toBe(40);
    expect(pilotReport.verifiedPilotClips).toBe(40);
    expect(pilotReport.failedPilotClips).toBe(0);
    expect(pilotReport.baseline568PackPreservedCount).toBe(568);
    expect(pilotReport.storage.fitsCoreS3PsramBuffer).toBe(true);
    expect(pilotReport.measuredMeanRmsByIntensity.SOFT).toBeLessThan(
      pilotReport.measuredMeanRmsByIntensity.NORMAL
    );
    expect(pilotReport.measuredMeanRmsByIntensity.NORMAL).toBeLessThan(
      pilotReport.measuredMeanRmsByIntensity.STRONG
    );
    expect(pilotReport.actualTtsLimitations.length).toBeGreaterThanOrEqual(3);
  });
});
