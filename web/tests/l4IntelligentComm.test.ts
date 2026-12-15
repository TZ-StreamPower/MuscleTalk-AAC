import { describe, expect, it, vi } from 'vitest';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  AacDataContext,
  aacReducer,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import { localizePhrase } from '../src/engine/i18n';
import {
  DEFAULT_AI_SETTINGS,
  generateL4CandidatesWithFallback,
  isLoopbackGatewayUrl,
  MockIntelligentL4Provider,
  OfflineStubLlmAdapter,
  validateAndSanitizeL4Candidates,
} from '../src/engine/llmAdapter';
import {
  createTaskRun,
  exportResearchEventsCsv,
  exportResearchSummaryCsv,
  redactPrivateSpeechText,
  RESEARCH_TASKS,
  ResearchEventRecord,
} from '../src/engine/researchSession';
import {
  AacState,
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  UserProfile,
} from '../src/engine/types';

describe('v0.5.0 Intelligent L4 Extended Communication, Safety Guardrails & Privacy Telemetry', () => {
  const templates = rawVocab.l4Extension.offlineStubTemplates as L4StubTemplate[];
  const offlineAdapter = new OfflineStubLlmAdapter(templates);
  const mockProvider = new MockIntelligentL4Provider(5);
  const painEn = (rawVocab.l3Phrases as L3Phrase[]).find((p) => p.id === 'l3-hc-pain')!;
  const waterEn = (rawVocab.l3Phrases as L3Phrase[]).find((p) => p.id === 'l3-dn-water')!;
  const armEn = (rawVocab.l3Phrases as L3Phrase[]).find((p) => p.id === 'l3-pe-arm')!;
  const refusalEn = (rawVocab.l3Phrases as L3Phrase[]).find((p) => p.id === 'l3-qt-rathernot')!;
  const painZh = localizePhrase(painEn, 'zh-Hans');
  const waterZh = localizePhrase(waterEn, 'zh-Hans');
  const armZh = localizePhrase(armEn, 'zh-Hans');

  it('generates <= 3 concise EN and zh-Hans candidates across COMPOSE (up to 3 fragments), REPHRASE, and CONTINUE while preserving negation & refusal', async () => {
    const enCompose3 = mockProvider.generateSync({
      seedPhrase: painEn,
      companionPhrases: [waterEn, armEn],
      mode: 'COMPOSE',
      locale: 'en',
      explicitContext: 'CLINICIAN_CARE',
      tone: 'WARM_POLITE',
    });
    expect(enCompose3.length).toBe(3);
    expect(enCompose3.every((c) => c.provenance === 'MOCK')).toBe(true);
    expect(enCompose3[0].speech).toContain('For my care check');
    expect(enCompose3[0].speech.toLowerCase()).toContain('water');
    expect(enCompose3[0].speech.toLowerCase()).toContain('forearm');

    const zhContinue = await mockProvider.generateAsync({
      seedPhrase: painZh,
      companionPhrases: [waterZh, armZh],
      mode: 'CONTINUE',
      locale: 'zh-Hans',
      explicitContext: 'FAMILY_PARTNER',
      tone: 'PATIENT_PACE',
    });
    expect(zhContinue.length).toBe(3);
    expect(zhContinue[0].speech).toContain('等你方便的时候');

    // Refusal phrase in REPHRASE mode preserves exact refusal/negation across all candidates
    const refusalRephrase = offlineAdapter.expandSeed({
      seedPhrase: refusalEn,
      mode: 'REPHRASE',
      locale: 'en',
    });
    expect(refusalRephrase.length).toBe(3);
    expect(refusalRephrase.every((c) => c.provenance === 'OFFLINE')).toBe(true);
    expect(refusalRephrase.every((c) => c.speech.toLowerCase().includes('rather not'))).toBe(true);
  });

  it('rejects hallucinated numbers, dosages, medications, diagnoses, polarity flips, and third-person autonomy violations', () => {
    const { valid, rejectedReasons } = validateAndSanitizeL4Candidates({
      rawCandidates: [
        { label: 'Invented Dose', speech: 'I need 400mg ibuprofen right now.' },
        { label: 'Invented Allergy', speech: 'I have pain and I am allergic to penicillin.' },
        { label: 'Invented Time', speech: 'I have pain since 3pm.' },
        { label: 'Third Person', speech: 'The patient is having pain or discomfort right now.' },
        { label: 'Grounded Valid', speech: 'Please give me a moment - I am having pain or discomfort right now.' },
        { label: 'Duplicate', speech: 'Please give me a moment - I am having pain or discomfort right now.' },
      ],
      seedPhrase: painEn,
      locale: 'en',
      sourceAdapterId: 'test',
      isOfflineStub: false,
    });

    expect(valid).toHaveLength(1);
    expect(valid[0].label).toBe('Grounded Valid');
    expect(rejectedReasons.some((r) => r.startsWith('INVENTED_NUMBER'))).toBe(true);
    expect(rejectedReasons.some((r) => r.startsWith('UNGROUNDED_MEDICAL_OR_FACT'))).toBe(true);
    expect(rejectedReasons).toContain('INTENT_AUTONOMY_VIOLATION');
    expect(rejectedReasons).toContain('DUPLICATE_CANDIDATE');

    // Flipping refusal ("I would rather not do that right now.") into agreement ("Yes, go ahead") MUST be rejected!
    const flipCheck = validateAndSanitizeL4Candidates({
      rawCandidates: [{ label: 'Flipped', speech: 'Yes, definitely go right ahead and do that.' }],
      seedPhrase: refusalEn,
      locale: 'en',
      sourceAdapterId: 'test',
      isOfflineStub: false,
    });
    expect(flipCheck.valid).toHaveLength(0);
    expect(flipCheck.rejectedReasons).toContain('INTENT_POLARITY_FLIPPED');
  });

  it('enforces privacy gate, loopback-only URLs, timeouts, and safety fallbacks on Gemini/Claude gateway adapters', async () => {
    expect(isLoopbackGatewayUrl('http://127.0.0.1:8787/api/l4/generate')).toBe(true);
    expect(isLoopbackGatewayUrl('https://generativelanguage.googleapis.com/v1beta')).toBe(false);

    // 1. Privacy gate OFF by default -> zero network calls, instant offline fallback
    const spyFetch = vi.fn();
    const blockedPrivacy = await generateL4CandidatesWithFallback({
      request: { seedPhrase: painEn, locale: 'en' },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'GEMINI_GATEWAY',
        privacyAllowExternalGateway: false,
      },
      offlineAdapter,
      fetchImpl: spyFetch as unknown as typeof fetch,
    });
    expect(spyFetch).not.toHaveBeenCalled();
    expect(blockedPrivacy.fallbackUsed).toBe(true);
    expect(blockedPrivacy.fallbackReason).toBe('PRIVACY_GATE_OFF');
    expect(blockedPrivacy.candidates).toHaveLength(3);

    // 2. Non-loopback URL blocked even if privacy toggle is enabled
    const blockedExternal = await generateL4CandidatesWithFallback({
      request: { seedPhrase: painEn, locale: 'en' },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'CLAUDE_GATEWAY',
        privacyAllowExternalGateway: true,
        gatewayUrl: 'https://api.anthropic.com/v1/messages',
      },
      offlineAdapter,
      fetchImpl: spyFetch as unknown as typeof fetch,
    });
    expect(spyFetch).not.toHaveBeenCalled();
    expect(blockedExternal.fallbackUsed).toBe(true);
    expect(blockedExternal.fallbackReason).toBe('NON_LOOPBACK_GATEWAY_BLOCKED');

    // 3. Valid loopback Gemini/Claude mock gateway response passes validation
    const mockLoopbackFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          { label: 'Gentle', speech: 'Could you pause a moment - I have pain or discomfort right now.' },
          { label: 'Hallucinated', speech: 'Give me 500mg morphine.' }, // filtered out!
        ],
      }),
    });
    const okGateway = await generateL4CandidatesWithFallback({
      request: { seedPhrase: painEn, locale: 'en' },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'GEMINI_GATEWAY',
        privacyAllowExternalGateway: true,
      },
      offlineAdapter,
      fetchImpl: mockLoopbackFetch as unknown as typeof fetch,
    });
    expect(mockLoopbackFetch).toHaveBeenCalledTimes(1);
    expect(okGateway.fallbackUsed).toBe(false);
    expect(okGateway.providerUsed).toBe('GEMINI_GATEWAY');
    expect(okGateway.candidates).toHaveLength(1);

    // 4. Timeout falls back cleanly to offline templates
    const hangingFetch = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    );
    const timedOut = await generateL4CandidatesWithFallback({
      request: { seedPhrase: painEn, locale: 'en' },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'CLAUDE_GATEWAY',
        privacyAllowExternalGateway: true,
        timeoutMs: 400,
      },
      offlineAdapter,
      fetchImpl: hangingFetch as unknown as typeof fetch,
    });
    expect(timedOut.fallbackUsed).toBe(true);
    expect(timedOut.fallbackReason).toBe('TIMEOUT');
    expect(timedOut.candidates).toHaveLength(3);
  });

  it('enforces mandatory explicit confirmation on L4 candidates, supports Original L3 fallback & Cancel across input modes', () => {
    // Directional profile has explicitConfirmation: false for rapid L3, yet L4 MUST still require confirmation!
    const ctx: AacDataContext = {
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: rawVocab.l3Phrases as L3Phrase[],
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
      profile: { ...(rawProfiles[2] as UserProfile), explicitConfirmation: false },
      workspaceMode: 'COMMUNICATION',
      llmAdapter: offlineAdapter,
    };

    let state: AacState = {
      ...createInitialAacState(),
      screen: 'L4_EXTENDED',
      activePhrase: painEn,
    };

    const targets = getVisibleScanTargets(state, ctx);
    expect(targets[0].kind).toBe('L4_CANDIDATE');
    expect(targets[3].kind).toBe('L4_ORIGINAL_FALLBACK');
    expect(targets[4].kind).toBe('L4_CANCEL');

    // Selecting L4_CANDIDATE opens pendingConfirm instead of speaking immediately
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1000 }, ctx);
    expect(state.pendingConfirm).not.toBeNull();
    expect(state.pendingConfirm?.level).toBe('L4');
    expect(state.pendingConfirm?.l4Slot).toBe('CANDIDATE_1');
    expect(state.utteranceHistory).toHaveLength(0);

    // Cancel confirmation modal, then activate Original Fallback (index 3) -> speaks exact L3 seed after confirmation
    state = aacReducer(
      state,
      { type: 'CONFIRM_MODAL_DIRECT', confirm: false, timestampMs: 1100 },
      ctx
    );
    state = aacReducer(
      state,
      { type: 'DIRECT_ACTIVATE_INDEX', index: 3, timestampMs: 1200 },
      ctx
    );
    expect(state.pendingConfirm?.l4Slot).toBe('ORIGINAL_FALLBACK');
    expect(state.pendingConfirm?.speech).toBe(painEn.speech);
    expect(state.pendingConfirm?.modalFocusIndex).toBe(1);
    state = aacReducer(state, { type: 'NEXT' }, ctx);
    expect(state.pendingConfirm?.modalFocusIndex).toBe(0);
    state = aacReducer(state, { type: 'SELECT', timestampMs: 1300 }, ctx);
    expect(state.lastSpoken?.speech).toBe(painEn.speech);
    expect(state.lastSpoken?.l4Slot).toBe('ORIGINAL_FALLBACK');

    // Re-open L4 and test L4_CANCEL (index 4) -> returns to L3_EXPRESSIONS and increments l4CancelSeq
    state = { ...state, screen: 'L4_EXTENDED', activePhrase: painEn };
    const prevCancelSeq = state.l4CancelSeq;
    state = aacReducer(
      state,
      { type: 'DIRECT_ACTIVATE_INDEX', index: 4, timestampMs: 1500 },
      ctx
    );
    expect(state.screen).toBe('L3_EXPRESSIONS');
    expect(state.l4CancelSeq).toBe(prevCancelSeq + 1);
  });

  it('logs L4 latency and candidate selection slot while redacting private conversation text by default', () => {
    expect(redactPrivateSpeechText('Private personal phrase', false)).toBe(
      '[REDACTED_PRIVATE_TEXT]'
    );
    expect(redactPrivateSpeechText('Opted-in phrase', true)).toBe('Opted-in phrase');

    const run = createTaskRun({
      task: RESEARCH_TASKS[0],
      participantId: 'P09',
      controlMode: 'BINARY_SCAN',
      uiLayout: 'INDUSTRIAL_LIST',
      commLocale: 'en',
      nowMs: 1000,
    });
    run.l4GenerationCount = 2;
    run.l4TotalLatencyMs = 190;
    run.l4CandidateSelectedCount = 1;
    run.l4OriginalFallbackCount = 1;
    run.l4FallbackCount = 0;

    const events: ResearchEventRecord[] = [
      {
        seq: 1,
        timestampMs: 1100,
        timestampIso: '2026-12-05T23:00:00.100Z',
        elapsedMs: 100,
        taskId: 'task-pain',
        participantId: 'P09',
        datasetLabel: 'MOCK_L4_TEST',
        controlMode: 'BINARY_SCAN',
        uiLayout: 'INDUSTRIAL_LIST',
        commLocale: 'en',
        eventType: 'L4_GENERATED',
        source: 'SYSTEM',
        provenance: 'SIMULATED',
        signal: 'MOCK_LOCAL',
        l4LatencyMs: 95,
        l4Provider: 'MOCK_LOCAL',
        screen: 'L4_EXTENDED',
        detail: redactPrivateSpeechText('Secret candidate text', false),
      },
      {
        seq: 2,
        timestampMs: 1800,
        timestampIso: '2026-12-05T23:00:00.800Z',
        elapsedMs: 800,
        taskId: 'task-pain',
        participantId: 'P09',
        datasetLabel: 'MOCK_L4_TEST',
        controlMode: 'BINARY_SCAN',
        uiLayout: 'INDUSTRIAL_LIST',
        commLocale: 'en',
        eventType: 'L4_SELECTION',
        source: 'SIMULATED',
        provenance: 'SIMULATED',
        signal: 'CANDIDATE_2',
        l4Slot: 'CANDIDATE_2',
        screen: 'L3_EXPRESSIONS',
        detail: redactPrivateSpeechText('Secret candidate text', false),
      },
    ];

    const evCsv = exportResearchEventsCsv(events);
    expect(evCsv).toContain('l4_latency_ms,l4_provider,l4_slot');
    expect(evCsv).toContain('95,MOCK_LOCAL,');
    expect(evCsv).toContain(',CANDIDATE_2,');
    expect(evCsv).toContain('[REDACTED_PRIVATE_TEXT]');
    expect(evCsv).not.toContain('Secret candidate text');

    const sumCsv = exportResearchSummaryCsv([run]);
    expect(sumCsv).toContain(
      'l4_generation_count,l4_mean_latency_ms,l4_candidate_selected_count,l4_original_fallback_count,l4_fallback_count'
    );
    expect(sumCsv).toContain(',2,95,1,1,0');
  });
});
