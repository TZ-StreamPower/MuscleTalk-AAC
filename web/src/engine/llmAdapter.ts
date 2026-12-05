import { localizeL4Template } from './i18n';
import {
  AiExtensionSettings,
  IconId,
  L3Phrase,
  L4Candidate,
  L4ContextTag,
  L4ProviderKind,
  L4StubTemplate,
  L4TonePreset,
  LocaleCode,
} from './types';

export const DEFAULT_AI_SETTINGS: AiExtensionSettings = {
  enabled: true,
  provider: 'OFFLINE_TEMPLATES',
  tone: 'NATURAL',
  explicitContext: 'NONE',
  combineRecentL3Count: 1,
  gatewayUrl: 'http://127.0.0.1:8787/api/l4/generate',
  timeoutMs: 3500,
  privacyAllowExternalGateway: false,
  privacyLogCandidateText: false,
};

export interface L4ExpansionRequest {
  seedPhrase: L3Phrase;
  companionPhrases?: L3Phrase[];
  locale?: LocaleCode;
  explicitContext?: L4ContextTag;
  tone?: L4TonePreset;
  recentUtterances?: string[];
}

export interface L4GenerationOutcome {
  candidates: L4Candidate[];
  providerUsed: L4ProviderKind;
  fallbackUsed: boolean;
  fallbackReason?:
    | 'PRIVACY_GATE_OFF'
    | 'NON_LOOPBACK_GATEWAY_BLOCKED'
    | 'TIMEOUT'
    | 'GATEWAY_ERROR'
    | 'SAFETY_VALIDATION_REJECTED';
  latencyMs: number;
  notice: string;
}

export interface LlmExpansionAdapter {
  readonly adapterId: string;
  readonly isLiveLlm: boolean;
  expandSeed(request: L4ExpansionRequest): L4Candidate[];
}

function lowerFirstForLatin(sentence: string, locale: LocaleCode): string {
  if (!sentence) return '';
  if (locale === 'zh-Hans' || locale === 'ja' || locale === 'ko') {
    return sentence;
  }
  if (sentence.startsWith('I ') || sentence.startsWith("I'")) {
    return sentence;
  }
  return sentence.charAt(0).toLowerCase() + sentence.slice(1);
}

function stripTerminalPunct(s: string): string {
  return s.trim().replace(/[.!?。！？]+$/g, '');
}

const CONTEXT_FRAMING: Record<
  L4ContextTag,
  { enPrefix: string; enLabel: string; zhPrefix: string; zhLabel: string }
> = {
  NONE: { enPrefix: '', enLabel: 'Natural', zhPrefix: '', zhLabel: '自然表达' },
  FAMILY_PARTNER: {
    enPrefix: 'When you have a moment, ',
    enLabel: 'With family',
    zhPrefix: '等你方便的时候，',
    zhLabel: '对家人说',
  },
  CLINICIAN_CARE: {
    enPrefix: 'For my care check, ',
    enLabel: 'Care team',
    zhPrefix: '想跟医护确认一下：',
    zhLabel: '对医护说',
  },
  PUBLIC_SERVICE: {
    enPrefix: 'Excuse me - ',
    enLabel: 'In public',
    zhPrefix: '您好，打扰一下，',
    zhLabel: '公共场合',
  },
  QUIET_FATIGUED: {
    enPrefix: 'Briefly - ',
    enLabel: 'Low energy',
    zhPrefix: '我长话短说：',
    zhLabel: '省力简短',
  },
};

const TONE_VARIATIONS: Record<
  L4TonePreset,
  Array<{
    slot: 1 | 2 | 3;
    icon: IconId;
    enLabel: string;
    zhLabel: string;
    composeEn: (core: string, ctxPrefix: string, pairedCore?: string) => string;
    composeZh: (core: string, ctxPrefix: string, pairedCore?: string) => string;
  }>
> = {
  NATURAL: [
    {
      slot: 1,
      icon: 'speech',
      enLabel: 'Clear & Natural',
      zhLabel: '清晰自然',
      composeEn: (core, ctxPrefix, paired) =>
        paired
          ? `${ctxPrefix}${stripTerminalPunct(core)}, and ${lowerFirstForLatin(paired, 'en')}`
          : `${ctxPrefix}${core}`,
      composeZh: (core, ctxPrefix, paired) =>
        paired
          ? `${ctxPrefix}${stripTerminalPunct(core)}，另外${paired}`
          : `${ctxPrefix}${core}`,
    },
    {
      slot: 2,
      icon: 'heart',
      enLabel: 'Polite Framing',
      zhLabel: '礼貌温和',
      composeEn: (core) => `Could we take a moment - ${lowerFirstForLatin(core, 'en')}`,
      composeZh: (core) => `麻烦您一下，${core}`,
    },
    {
      slot: 3,
      icon: 'clock',
      enLabel: 'Give Me Time',
      zhLabel: '从容节奏',
      composeEn: (core) => `${stripTerminalPunct(core)} - please give me a moment.`,
      composeZh: (core) => `${stripTerminalPunct(core)}，请给我一点时间。`,
    },
  ],
  WARM_POLITE: [
    {
      slot: 1,
      icon: 'heart',
      enLabel: 'Warm & Polite',
      zhLabel: '温和礼貌',
      composeEn: (core, ctxPrefix) =>
        `${ctxPrefix || 'If you do not mind, '}${lowerFirstForLatin(core, 'en')}`,
      composeZh: (core, ctxPrefix) => `${ctxPrefix || '如果方便的话，'}${core}`,
    },
    {
      slot: 2,
      icon: 'wave',
      enLabel: 'Appreciative',
      zhLabel: '表达感谢',
      composeEn: (core, _p, paired) =>
        paired
          ? `Thank you - ${lowerFirstForLatin(stripTerminalPunct(core), 'en')}, and ${lowerFirstForLatin(paired, 'en')}`
          : `Thank you for your patience - ${lowerFirstForLatin(core, 'en')}`,
      composeZh: (core, _p, paired) =>
        paired
          ? `谢谢你，${stripTerminalPunct(core)}，另外${paired}`
          : `谢谢你的耐心，${core}`,
    },
    {
      slot: 3,
      icon: 'check',
      enLabel: 'Gentle Check',
      zhLabel: '轻声确认',
      composeEn: (core) => `${stripTerminalPunct(core)}, whenever it suits you.`,
      composeZh: (core) => `${stripTerminalPunct(core)}，您看方便吗？`,
    },
  ],
  DIRECT_CONCISE: [
    {
      slot: 1,
      icon: 'check',
      enLabel: 'Direct',
      zhLabel: '直接明了',
      composeEn: (core) => core,
      composeZh: (core) => core,
    },
    {
      slot: 2,
      icon: 'alert',
      enLabel: 'Right Now',
      zhLabel: '现在需要',
      composeEn: (core, _p, paired) =>
        paired
          ? `Right now: ${stripTerminalPunct(core)}. Also: ${paired}`
          : `Right now, ${lowerFirstForLatin(core, 'en')}`,
      composeZh: (core, _p, paired) =>
        paired ? `现在：${stripTerminalPunct(core)}；同时${paired}` : `现在${core}`,
    },
    {
      slot: 3,
      icon: 'question',
      enLabel: 'Yes / No Check',
      zhLabel: '是非确认',
      composeEn: (core) => `${stripTerminalPunct(core)} - is that okay?`,
      composeZh: (core) => `${stripTerminalPunct(core)}，可以吗？`,
    },
  ],
  PATIENT_PACE: [
    {
      slot: 1,
      icon: 'clock',
      enLabel: 'Unhurried',
      zhLabel: '放慢节奏',
      composeEn: (core, ctxPrefix) =>
        `${ctxPrefix}${stripTerminalPunct(core)} - no rush, let's go step by step.`,
      composeZh: (core, ctxPrefix) =>
        `${ctxPrefix}${stripTerminalPunct(core)}，不用着急，我们慢慢来。`,
    },
    {
      slot: 2,
      icon: 'ear',
      enLabel: 'Let Me Finish',
      zhLabel: '请听我说完',
      composeEn: (core, _p, paired) =>
        paired
          ? `Please let me finish: ${lowerFirstForLatin(stripTerminalPunct(core), 'en')}, and ${lowerFirstForLatin(paired, 'en')}`
          : `Please let me finish - ${lowerFirstForLatin(core, 'en')}`,
      composeZh: (core, _p, paired) =>
        paired
          ? `请听我慢慢表达：${stripTerminalPunct(core)}，还有${paired}`
          : `请让我慢慢说完：${core}`,
    },
    {
      slot: 3,
      icon: 'speech',
      enLabel: 'Confirm Together',
      zhLabel: '一起确认',
      composeEn: (core) => `${stripTerminalPunct(core)} - please check you understood me.`,
      composeZh: (core) => `${stripTerminalPunct(core)}，请跟我确认一下。`,
    },
  ],
};

const UNGROUNDED_MEDICAL_OR_FACT_PATTERN =
  /\b(penicillin|ibuprofen|paracetamol|acetaminophen|morphine|aspirin|warfarin|insulin|diabetes|stroke\s+on|diagnosed|allergic|allergy|surgery|\d+\s*(mg|ml|mcg|g|pills?|tablets?|am|pm))\b|(青霉素|布洛芬|对乙酰氨基酚|吗啡|阿司匹林|胰岛素|糖尿病|过敏|手术|\d+\s*(毫克|毫升|片|粒|点钟))/i;

/**
 * Deterministic Intent & Anti-Hallucination Validator:
 * - Caps output at <= 3 concise candidates
 * - Rejects empty, duplicate, or overly long strings
 * - Rejects any invented digits, dosages, timestamps, medications, allergies, or diagnoses
 *   not already present in the user-selected L3 phrase(s)!
 */
export function validateAndSanitizeL4Candidates(params: {
  rawCandidates: Array<{ id?: string; label?: string; speech?: string; icon?: IconId }>;
  seedPhrase: L3Phrase;
  companionPhrases?: L3Phrase[];
  locale: LocaleCode;
  sourceAdapterId: string;
  isOfflineStub: boolean;
}): { valid: L4Candidate[]; rejectedReasons: string[] } {
  const allowedCorpus = [
    params.seedPhrase.speech,
    params.seedPhrase.label,
    ...(params.companionPhrases ?? []).flatMap((p) => [p.speech, p.label]),
  ]
    .join(' ')
    .toLowerCase();

  const maxSpeechChars = params.locale === 'zh-Hans' ? 90 : 165;
  const seenSpeech = new Set<string>();
  const valid: L4Candidate[] = [];
  const rejectedReasons: string[] = [];

  for (const raw of params.rawCandidates) {
    if (valid.length >= 3) break;
    const speech = (raw.speech ?? '').trim().replace(/\s{2,}/g, ' ');
    const label = (raw.label ?? 'Option').trim().slice(0, 20);
    if (!speech || speech.length < 2) {
      rejectedReasons.push('EMPTY_SPEECH');
      continue;
    }
    if (speech.length > maxSpeechChars) {
      rejectedReasons.push(`TOO_LONG:${speech.length}`);
      continue;
    }

    // Reject invented digits not present in the user's selected L3 phrases
    const digitsInCandidate = speech.match(/\d+/g) ?? [];
    if (digitsInCandidate.some((d) => !allowedCorpus.includes(d))) {
      rejectedReasons.push(`INVENTED_NUMBER:${digitsInCandidate.join(',')}`);
      continue;
    }

    // Reject ungrounded medical terms, medications, dosages, or allergies
    const medMatch = speech.match(UNGROUNDED_MEDICAL_OR_FACT_PATTERN);
    if (medMatch && !allowedCorpus.includes(medMatch[0].toLowerCase())) {
      rejectedReasons.push(`UNGROUNDED_MEDICAL_OR_FACT:${medMatch[0]}`);
      continue;
    }

    const normKey = speech.toLowerCase();
    if (seenSpeech.has(normKey)) {
      rejectedReasons.push('DUPLICATE_CANDIDATE');
      continue;
    }
    seenSpeech.add(normKey);

    const slot = (valid.length + 1) as 1 | 2 | 3;
    valid.push({
      id: raw.id || `${params.seedPhrase.id}-l4-${slot}`,
      label: label || `Option ${slot}`,
      speech,
      icon: raw.icon ?? 'spark',
      sourceAdapterId: params.sourceAdapterId,
      isOfflineStub: params.isOfflineStub,
      slot,
    });
  }

  return { valid, rejectedReasons };
}

/**
 * 1) Deterministic Offline Template Provider (0 ms, zero network, 100% offline).
 * Preserves OfflineStubLlmAdapter class signature for full backward compatibility.
 */
export class OfflineStubLlmAdapter implements LlmExpansionAdapter {
  public readonly adapterId = 'offline-template-v0.5';
  public readonly isLiveLlm = false;

  private readonly templates: L4StubTemplate[];

  constructor(templates: L4StubTemplate[]) {
    this.templates = templates;
  }

  expandSeed(request: L4ExpansionRequest): L4Candidate[] {
    const locale = request.locale ?? 'en';
    const base = request.seedPhrase.speech.trim();
    const ctxTag = request.explicitContext ?? 'NONE';
    const ctxInfo = CONTEXT_FRAMING[ctxTag] ?? CONTEXT_FRAMING.NONE;
    const paired = request.companionPhrases?.[0]?.speech?.trim();

    const raw = this.templates.slice(0, 3).map((rawTpl, idx) => {
      const tpl = localizeL4Template(rawTpl, locale);
      let composed = base;
      if (tpl.prefix) {
        composed = `${tpl.prefix}${lowerFirstForLatin(base, locale)}`;
      } else if (tpl.suffix) {
        composed = `${stripTerminalPunct(base)}${tpl.suffix}`;
      }
      if (idx === 0 && ctxTag !== 'NONE') {
        const pfx = locale === 'zh-Hans' ? ctxInfo.zhPrefix : ctxInfo.enPrefix;
        composed = `${pfx}${lowerFirstForLatin(composed, locale)}`;
      }
      if (idx === 1 && paired) {
        composed =
          locale === 'zh-Hans'
            ? `${stripTerminalPunct(composed)}，另外${paired}`
            : `${stripTerminalPunct(composed)}, and ${lowerFirstForLatin(paired, locale)}`;
      }
      return {
        id: `${request.seedPhrase.id}-${tpl.id}`,
        label: tpl.label,
        speech: composed,
        icon: tpl.icon,
      };
    });

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: raw,
      seedPhrase: request.seedPhrase,
      companionPhrases: request.companionPhrases,
      locale,
      sourceAdapterId: this.adapterId,
      isOfflineStub: true,
    });
    return valid;
  }
}

/**
 * 2) Deterministic Local Mock AI Provider (zero network, zero cost).
 * Synthesizes up to 3 context- and tone-aware adult candidates in English & Simplified Chinese.
 */
export class MockIntelligentL4Provider {
  public readonly adapterId = 'mock-local-l4-v0.5';
  private readonly simulatedDelayMs: number;

  constructor(simulatedDelayMs = 90) {
    this.simulatedDelayMs = simulatedDelayMs;
  }

  generateSync(request: L4ExpansionRequest): L4Candidate[] {
    const locale: LocaleCode = request.locale === 'zh-Hans' ? 'zh-Hans' : 'en';
    const tone = request.tone ?? 'NATURAL';
    const ctxTag = request.explicitContext ?? 'NONE';
    const ctxInfo = CONTEXT_FRAMING[ctxTag] ?? CONTEXT_FRAMING.NONE;
    const core = request.seedPhrase.speech.trim();
    const paired = request.companionPhrases?.[0]?.speech?.trim();

    const variants = TONE_VARIATIONS[tone] ?? TONE_VARIATIONS.NATURAL;
    const raw = variants.map((v) => ({
      id: `${request.seedPhrase.id}-mock-${tone.toLowerCase()}-${v.slot}`,
      label: locale === 'zh-Hans' ? v.zhLabel : v.enLabel,
      speech:
        locale === 'zh-Hans'
          ? v.composeZh(core, ctxInfo.zhPrefix, paired)
          : v.composeEn(core, ctxInfo.enPrefix, paired),
      icon: v.icon,
    }));

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: raw,
      seedPhrase: request.seedPhrase,
      companionPhrases: request.companionPhrases,
      locale,
      sourceAdapterId: this.adapterId,
      isOfflineStub: false,
    });
    return valid;
  }

  async generateAsync(
    request: L4ExpansionRequest,
    signal?: AbortSignal
  ): Promise<L4Candidate[]> {
    if (this.simulatedDelayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.simulatedDelayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      });
    }
    return this.generateSync(request);
  }
}

export function isLoopbackGatewayUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

/**
 * 3) Optional Gemini / Claude Secure Local Gateway Adapter:
 * - Never embeds API keys in browser code or calls external cloud endpoints directly.
 * - Requires explicit privacy opt-in (`privacyAllowExternalGateway === true`) AND loopback URL.
 * - Enforces timeout and runs all candidates through `validateAndSanitizeL4Candidates`.
 * - Falls back automatically to deterministic `OfflineStubLlmAdapter` on any block, timeout, or error.
 */
export async function generateL4CandidatesWithFallback(params: {
  request: L4ExpansionRequest;
  settings: AiExtensionSettings;
  offlineAdapter: OfflineStubLlmAdapter;
  mockProvider?: MockIntelligentL4Provider;
  fetchImpl?: typeof fetch;
}): Promise<L4GenerationOutcome> {
  const startedAt = performance.now();
  const locale = params.request.locale ?? 'en';
  const offlineFallback = () => params.offlineAdapter.expandSeed(params.request);

  if (params.settings.provider === 'OFFLINE_TEMPLATES') {
    const candidates = offlineFallback();
    return {
      candidates,
      providerUsed: 'OFFLINE_TEMPLATES',
      fallbackUsed: false,
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      notice: locale === 'zh-Hans' ? '离线句式模板' : 'Offline templates',
    };
  }

  const timeoutMs = Math.max(400, Math.min(10000, params.settings.timeoutMs || 3500));
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (params.settings.provider === 'MOCK_LOCAL') {
      const mock = params.mockProvider ?? new MockIntelligentL4Provider(90);
      const cands = await mock.generateAsync(params.request, controller.signal);
      if (cands.length === 0) {
        return {
          candidates: offlineFallback(),
          providerUsed: 'OFFLINE_TEMPLATES',
          fallbackUsed: true,
          fallbackReason: 'SAFETY_VALIDATION_REJECTED',
          latencyMs: Math.round(performance.now() - startedAt),
          notice: 'Safety fallback -> Offline templates',
        };
      }
      return {
        candidates: cands,
        providerUsed: 'MOCK_LOCAL',
        fallbackUsed: false,
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        notice: locale === 'zh-Hans' ? '本地模拟扩展就绪' : 'Mock local L4 ready',
      };
    }

    // GEMINI_GATEWAY or CLAUDE_GATEWAY: enforce strict privacy & loopback checks
    if (!params.settings.privacyAllowExternalGateway) {
      return {
        candidates: offlineFallback(),
        providerUsed: 'OFFLINE_TEMPLATES',
        fallbackUsed: true,
        fallbackReason: 'PRIVACY_GATE_OFF',
        latencyMs: Math.round(performance.now() - startedAt),
        notice:
          locale === 'zh-Hans'
            ? '隐私保护已拦截网关 -> 使用离线模板'
            : 'Gateway off (privacy) -> Offline templates',
      };
    }

    if (!isLoopbackGatewayUrl(params.settings.gatewayUrl)) {
      return {
        candidates: offlineFallback(),
        providerUsed: 'OFFLINE_TEMPLATES',
        fallbackUsed: true,
        fallbackReason: 'NON_LOOPBACK_GATEWAY_BLOCKED',
        latencyMs: Math.round(performance.now() - startedAt),
        notice: 'Non-loopback URL blocked -> Offline templates',
      };
    }

    const fetchFn = params.fetchImpl ?? fetch;
    const providerSlug =
      params.settings.provider === 'GEMINI_GATEWAY' ? 'gemini' : 'claude';

    const resp = await fetchFn(params.settings.gatewayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        provider: providerSlug,
        locale: locale === 'zh-Hans' ? 'zh-Hans' : 'en',
        tone: params.request.tone ?? params.settings.tone,
        explicitContext:
          params.request.explicitContext ?? params.settings.explicitContext,
        seedPhrase: {
          id: params.request.seedPhrase.id,
          label: params.request.seedPhrase.label,
          speech: params.request.seedPhrase.speech,
        },
        companionPhrases: (params.request.companionPhrases ?? []).map((p) => ({
          id: p.id,
          label: p.label,
          speech: p.speech,
        })),
      }),
    });

    if (!resp.ok) {
      return {
        candidates: offlineFallback(),
        providerUsed: 'OFFLINE_TEMPLATES',
        fallbackUsed: true,
        fallbackReason: 'GATEWAY_ERROR',
        latencyMs: Math.round(performance.now() - startedAt),
        notice: `Gateway HTTP ${resp.status} -> Offline fallback`,
      };
    }

    const body = (await resp.json()) as {
      candidates?: Array<{ id?: string; label?: string; speech?: string; icon?: IconId }>;
    };
    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: Array.isArray(body.candidates) ? body.candidates : [],
      seedPhrase: params.request.seedPhrase,
      companionPhrases: params.request.companionPhrases,
      locale,
      sourceAdapterId: `${providerSlug}-local-gateway-v0.5`,
      isOfflineStub: false,
    });

    if (valid.length === 0) {
      return {
        candidates: offlineFallback(),
        providerUsed: 'OFFLINE_TEMPLATES',
        fallbackUsed: true,
        fallbackReason: 'SAFETY_VALIDATION_REJECTED',
        latencyMs: Math.round(performance.now() - startedAt),
        notice: 'Candidate safety filter -> Offline fallback',
      };
    }

    return {
      candidates: valid,
      providerUsed: params.settings.provider,
      fallbackUsed: false,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      notice: `${providerSlug.toUpperCase()} gateway · ${valid.length} options`,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    return {
      candidates: offlineFallback(),
      providerUsed: 'OFFLINE_TEMPLATES',
      fallbackUsed: true,
      fallbackReason: isAbort ? 'TIMEOUT' : 'GATEWAY_ERROR',
      latencyMs: Math.round(performance.now() - startedAt),
      notice: isAbort
        ? 'Gateway timeout -> Offline fallback'
        : 'Gateway unreachable -> Offline fallback',
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}
