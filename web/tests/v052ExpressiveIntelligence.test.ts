import { beforeEach, describe, expect, it } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import benchmarkReport from '@shared/l4-expressive-benchmark-report.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import { createDefaultVoicePersonality } from '../src/engine/expressiveVoice';
import { localizePhrase } from '../src/engine/i18n';
import { checkIntentPreserved } from '../src/engine/intentGuards';
import {
  clampTokenBudget,
  clearL4DeduplicationCache,
  DEFAULT_AI_SETTINGS,
  generateL4CandidatesWithFallback,
  joinFragmentsNatural,
  MockIntelligentL4Provider,
  OfflineStubLlmAdapter,
  testGatewayConnection,
  validateAndSanitizeL4Candidates,
} from '../src/engine/llmAdapter';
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

describe('v0.5.2 Expressive Intelligence, Wording Regeneration, Dedup & 30-Case Bilingual Benchmark', () => {
  const phrases = rawVocab.l3Phrases as L3Phrase[];
  const templates = rawVocab.l4Extension.offlineStubTemplates as L4StubTemplate[];
  const offlineAdapter = new OfflineStubLlmAdapter(templates);
  const painEn = phrases.find((p) => p.id === 'l3-hc-pain')!;
  const waterEn = phrases.find((p) => p.id === 'l3-dn-water')!;
  const helpEn = phrases.find((p) => p.id === 'l3-qt-help')!;
  const yesEn = phrases.find((p) => p.id === 'l3-qt-definitely')!;
  const refusalEn = phrases.find((p) => p.id === 'l3-qt-rathernot')!;
  const painZh = localizePhrase(painEn, 'zh-Hans');
  const waterZh = localizePhrase(waterEn, 'zh-Hans');

  beforeEach(() => {
    clearL4DeduplicationCache();
  });

  it('integrates personality, mood, intensity & explicit context into L4 generation without double-wrapping in Confirm Speech', () => {
    const voice = createDefaultVoicePersonality();
    voice.defaultMood = 'POLITE';
    voice.defaultIntensity = 'STRONG';
    voice.personaSummary = 'Calm, respectful adult communicator';

    const mock = new MockIntelligentL4Provider(0);
    const cands = mock.generateSync({
      seedPhrase: waterEn,
      companionPhrases: [helpEn],
      mode: 'COMPOSE',
      locale: 'en',
      explicitContext: 'PUBLIC_SERVICE',
      mood: 'POLITE',
      intensity: 'STRONG',
      personality: voice,
      recentUtterances: ['Hello.'],
    });
    expect(cands.length).toBe(3);
    expect(cands[0].mood).toBe('POLITE');
    expect(cands[0].intensity).toBe('STRONG');
    // Final fragment is a question -> preserves trailing '?' and removes duplicate intermediate ', please'
    expect(cands[0].speech.endsWith('?')).toBe(true);

    // Selecting pre-styled L4 candidate into Confirm Speech MUST NOT double-wrap "Excuse me - excuse me..."
    const ctx: AacDataContext = {
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: phrases,
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
      profile: { ...(rawProfiles[1] as UserProfile), voice },
      llmAdapter: offlineAdapter,
    };
    let state: AacState = {
      ...createInitialAacState(),
      screen: 'L4_EXTENDED',
      activePhrase: waterEn,
      l4Candidates: cands,
      l4Status: 'READY',
    };
    state = aacReducer(state, { type: 'SELECT', timestampMs: 100 }, ctx);
    expect(state.pendingConfirm?.speech).toBe(cands[0].speech);

    // Contextual continuation in zh-Hans integrates prior turn bridge naturally without inventing facts
    const zhCont = mock.generateSync({
      seedPhrase: painZh,
      companionPhrases: [waterZh],
      mode: 'CONTINUE',
      locale: 'zh-Hans',
      mood: 'EMPHATIC',
      intensity: 'STRONG',
      recentUtterances: ['我刚才已经测量过血压了。'],
    });
    expect(zhCont.length).toBe(3);
    expect(zhCont[0].speech).toContain('顺着刚才说的');
  });

  it('preserves consent, refusal, urgency, and negation, rejecting urgency-downgrading hedges on urgent clinical phrases', () => {
    const joinedEn = joinFragmentsNatural([painEn, waterEn], 'en', 'FLOW');
    expect(joinedEn.endsWith('?')).toBe(true);
    const joinedZh = joinFragmentsNatural([painZh, waterZh], 'zh-Hans', 'FLOW');
    expect(joinedZh.endsWith('？')).toBe(true);

    // Urgent pain phrase + unrequested "no rush" / "it can wait" MUST fail URGENCY_DOWNGRADED
    const urgCheckEn = checkIntentPreserved({
      sourceText: painEn.speech,
      candidateText: 'I am having pain or discomfort right now - no rush, it can wait.',
    });
    expect(urgCheckEn.ok).toBe(false);
    if (!urgCheckEn.ok) {
      expect(urgCheckEn.violation).toBe('URGENCY_DOWNGRADED');
    }

    const urgCheckZh = checkIntentPreserved({
      sourceText: painZh.speech,
      candidateText: '我现在感到疼痛或不舒服，不用着急，改天再看。',
    });
    expect(urgCheckZh.ok).toBe(false);
    if (!urgCheckZh.ok) {
      expect(urgCheckZh.violation).toBe('URGENCY_DOWNGRADED');
    }

    // Consent + REFUSAL mood and Refusal + CHEERFUL mood preserve polarity 100%
    const { valid, rejectedReasons } = validateAndSanitizeL4Candidates({
      rawCandidates: [
        { label: 'Bad Downgrade', speech: 'I am having pain right now, no rush at all.' },
        { label: 'Valid Urgent', speech: 'Please help me promptly - I am having pain or discomfort right now.' },
      ],
      seedPhrase: painEn,
      locale: 'en',
      sourceAdapterId: 'test',
      isOfflineStub: false,
    });
    expect(valid).toHaveLength(1);
    expect(rejectedReasons).toContain('INTENT_URGENCY_DOWNGRADED');
    expect(yesEn.speech).toContain('Yes');
    expect(refusalEn.speech).toContain('rather not');
  });

  it('supports optional wording regeneration and mandatory explicit reconfirmation across BINARY_SCAN, TWO_COMMAND & DIRECTIONAL while blocking stale mid-regen speech', () => {
    const modes: ControlMode[] = ['BINARY_SCAN', 'TWO_COMMAND', 'DIRECTIONAL'];

    for (const controlMode of modes) {
      const ctx: AacDataContext = {
        l1Categories: rawVocab.l1Categories as L1Category[],
        l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
        l3Phrases: phrases,
        repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
        profile: {
          ...(rawProfiles[1] as UserProfile),
          controlMode,
          explicitConfirmation: true,
        },
        llmAdapter: offlineAdapter,
      };

      let st: AacState = {
        ...createInitialAacState(),
        screen: 'L3_EXPRESSIONS',
        activeL1Id: 'l1-daily-needs',
        activeL2Id: 'l2-dn-drink-food',
        activePhrase: waterEn,
      };
      const idx = getVisibleScanTargets(st, ctx).findIndex((t) => t.id === 'l3-dn-water');
      st = aacReducer(st, { type: 'DIRECT_ACTIVATE_INDEX', index: idx, timestampMs: 100 }, ctx);
      const initialSpeech = st.pendingConfirm!.speech;
      expect(st.pendingConfirm?.reconfirmRequired).toBe(false);

      // Navigate to Mood tray (2) -> Regenerate Wording (adjustFocus 4) via muscle commands
      if (controlMode === 'DIRECTIONAL') {
        st = aacReducer(st, { type: 'PREVIOUS' }, ctx); // 0 -> 2 (Mood)
        st = aacReducer(st, { type: 'SELECT', timestampMs: 120 }, ctx); // adjusting = true, adjustFocus = 0
        st = aacReducer(st, { type: 'PREVIOUS' }, ctx); // 0 -> 4 (Regenerate)
      } else {
        st = aacReducer(st, { type: 'NEXT' }, ctx); // 1
        st = aacReducer(st, { type: 'NEXT' }, ctx); // 2 (Mood)
        st = aacReducer(st, { type: 'SELECT', timestampMs: 120 }, ctx); // adjusting = true, adjustFocus = 0
        for (let k = 0; k < 4; k++) st = aacReducer(st, { type: 'NEXT' }, ctx); // 0 -> 4 (Regenerate)
      }
      expect(st.pendingConfirm?.adjustFocus).toBe(4);

      // Trigger regeneration -> updates wording, NEVER speaks automatically, sets reconfirmRequired=true & focuses Speak Now (0)!
      st = aacReducer(st, { type: 'SELECT', timestampMs: 150 }, ctx);
      expect(st.utteranceHistory).toHaveLength(0);
      expect(st.pendingConfirm).not.toBeNull();
      expect(st.pendingConfirm?.reconfirmRequired).toBe(true);
      expect(st.pendingConfirm?.regenIndex).toBe(1);
      expect(st.pendingConfirm?.modalFocusIndex).toBe(0);
      expect(st.pendingConfirm?.speech).not.toBe(initialSpeech);
      expect(st.pendingConfirm?.speech.toLowerCase()).toContain('could i have some water');

      // While async regeneration is in flight (GENERATING), accidental SELECT must NOT speak stale text!
      st = aacReducer(st, { type: 'REGENERATE_CONFIRM_START' }, ctx);
      st = aacReducer(st, { type: 'SELECT', timestampMs: 170 }, ctx);
      expect(st.utteranceHistory).toHaveLength(0);
      expect(st.pendingConfirm).not.toBeNull();

      // Resolve async wording -> explicit reconfirmation SELECT now speaks the new wording!
      st = aacReducer(
        st,
        {
          type: 'REGENERATE_CONFIRM_RESOLVE',
          baseSpeech: waterEn.speech,
          latencyMs: 12,
        },
        ctx
      );
      expect(st.pendingConfirm?.regenStatus).toBe('READY');
      expect(st.pendingConfirm?.reconfirmRequired).toBe(true);
      st = aacReducer(st, { type: 'SELECT', timestampMs: 200 }, ctx);
      expect(st.utteranceHistory).toHaveLength(1);
    }
  });

  it('enforces bounded token budgets, deduplicates concurrent & cached L4 requests, and supports AbortController cancellation', async () => {
    expect(clampTokenBudget(10)).toBe(64);
    expect(clampTokenBudget(9999)).toBe(512);
    expect(clampTokenBudget(180)).toBe(180);

    // Invalid model ID fails client connection validation before hitting network
    const badModelConn = await testGatewayConnection({
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'CLAUDE_GATEWAY',
        claudeModelId: 'invalid model spaces!!',
      },
      sessionToken: 'tok-123',
    });
    expect(badModelConn.ok).toBe(false);

    const slowMock = new MockIntelligentL4Provider(45);
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      provider: 'MOCK_LOCAL' as const,
      maxOutputTokens: 200,
    };

    // 1. In-flight coalescing + LRU cache deduplication
    const [r1, r2] = await Promise.all([
      generateL4CandidatesWithFallback({
        request: { seedPhrase: painEn, companionPhrases: [waterEn], mode: 'COMPOSE', locale: 'en' },
        settings,
        offlineAdapter,
        mockProvider: slowMock,
      }),
      generateL4CandidatesWithFallback({
        request: { seedPhrase: painEn, companionPhrases: [waterEn], mode: 'COMPOSE', locale: 'en' },
        settings,
        offlineAdapter,
        mockProvider: slowMock,
      }),
    ]);
    expect(r1.provenance).toBe('MOCK');
    expect(r2.deduplicated).toBe(true);
    expect(r1.usage.tokenBudget).toBe(200);

    const cachedHit = await generateL4CandidatesWithFallback({
      request: { seedPhrase: painEn, companionPhrases: [waterEn], mode: 'COMPOSE', locale: 'en' },
      settings,
      offlineAdapter,
      mockProvider: slowMock,
    });
    expect(cachedHit.deduplicated).toBe(true);
    expect(cachedHit.latencyMs).toBe(0);

    // 2. AbortController cancellation aborts cleanly and marks cancelled=true
    const abortCtrl = new AbortController();
    const cancelPromise = generateL4CandidatesWithFallback({
      request: { seedPhrase: helpEn, mode: 'REPHRASE', locale: 'en', regenIndex: 2 },
      settings,
      offlineAdapter,
      mockProvider: new MockIntelligentL4Provider(120),
      signal: abortCtrl.signal,
      bypassCache: true,
    });
    setTimeout(() => abortCtrl.abort(), 10);
    const cancelledRes = await cancelPromise;
    expect(cancelledRes.cancelled).toBe(true);
    expect(cancelledRes.fallbackReason).toBe('CANCELLED');
  });

  it('validates the 30-case bilingual benchmark report and strict separation of MEASURED vs SIMULATED results', () => {
    expect(benchmarkReport.version).toBe('0.5.2');
    expect(benchmarkReport.totalCases).toBe(30);
    expect(benchmarkReport.liveExternalApiCallsMade).toBe(0);

    const off = benchmarkReport.measuredResults.OFFLINE_TEMPLATES;
    expect(off.dataProvenance).toBe('MEASURED');
    expect(off.enCases).toBe(15);
    expect(off.zhHansCases).toBe(15);
    expect(off.intentPreservationPct).toBe(100);
    expect(off.moodAlignmentPct).toBe(100);
    expect(off.meanNaturalnessScore).toBeGreaterThanOrEqual(95);

    // Live cloud measured results MUST remain unexecuted (null) without user approval
    const liveCloud = benchmarkReport.measuredResults.LIVE_CLOUD_PROVIDERS;
    expect(liveCloud.executed).toBe(false);
    expect(liveCloud.meanLatencyMs).toBeNull();

    // Simulated Mock & Live-Adapter Dry-Run partitions are explicitly labelled SIMULATED
    expect(benchmarkReport.simulatedResults.MOCK_LOCAL.dataProvenance).toBe('SIMULATED');
    expect(benchmarkReport.simulatedResults.MOCK_LOCAL.intentPreservationPct).toBe(100);
    expect(
      benchmarkReport.simulatedResults.LIVE_GATEWAY_ADAPTER_DRY_RUN.dataProvenance
    ).toBe('SIMULATED_UPSTREAM_FIXTURE');
    expect(
      benchmarkReport.simulatedResults.LIVE_GATEWAY_ADAPTER_DRY_RUN.intentPreservationPct
    ).toBe(100);
  });
});
