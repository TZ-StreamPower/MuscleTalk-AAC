import { localizeL4Template } from './i18n';
import {
  checkIntentPreserved,
  lowerFirstLatin,
  polishText,
  stripTerminalPunct,
} from './intentGuards';
import {
  AiExtensionSettings,
  IconId,
  L3Phrase,
  L4Candidate,
  L4ContextTag,
  L4Mode,
  L4Provenance,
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
  geminiModelId: 'gemini-2.5-flash',
  claudeModelId: 'claude-3-5-haiku-latest',
  timeoutMs: 3500,
  privacyAllowExternalGateway: false,
  privacyLogCandidateText: false,
};

export interface L4ExpansionRequest {
  seedPhrase: L3Phrase;
  /** Up to 2 additional explicitly selected L3 fragments (seed + 2 = max 3 fragments). */
  companionPhrases?: L3Phrase[];
  mode?: L4Mode;
  locale?: LocaleCode;
  explicitContext?: L4ContextTag;
  tone?: L4TonePreset;
  recentUtterances?: string[];
}

export interface L4UsageStats {
  inputChars: number;
  outputChars: number;
  promptTokens?: number;
  completionTokens?: number;
}

export interface L4GenerationOutcome {
  candidates: L4Candidate[];
  providerUsed: L4ProviderKind;
  provenance: L4Provenance;
  modelId: string;
  fallbackUsed: boolean;
  fallbackReason?:
    | 'PRIVACY_GATE_OFF'
    | 'NON_LOOPBACK_GATEWAY_BLOCKED'
    | 'MISSING_SESSION_TOKEN'
    | 'AUTH_FAILED'
    | 'RATE_LIMITED'
    | 'TIMEOUT'
    | 'GATEWAY_ERROR'
    | 'SAFETY_VALIDATION_REJECTED';
  latencyMs: number;
  usage: L4UsageStats;
  notice: string;
}

export interface GatewayConnectionTestResult {
  ok: boolean;
  provenance: 'MOCK' | 'LIVE' | 'UNREACHABLE';
  latencyMs: number;
  detail: string;
}

export interface LlmExpansionAdapter {
  readonly adapterId: string;
  readonly isLiveLlm: boolean;
  expandSeed(request: L4ExpansionRequest): L4Candidate[];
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

const UNGROUNDED_MEDICAL_OR_FACT_PATTERN =
  /\b(penicillin|ibuprofen|paracetamol|acetaminophen|morphine|aspirin|warfarin|insulin|diabetes|stroke\s+on|diagnosed|allergic|allergy|surgery|\d+\s*(mg|ml|mcg|g|pills?|tablets?|am|pm))\b|(青霉素|布洛芬|对乙酰氨基酚|吗啡|阿司匹林|胰岛素|糖尿病|过敏|手术|\d+\s*(毫克|毫升|片|粒|点钟))/i;

function joinFragmentsNatural(
  fragments: L3Phrase[],
  locale: LocaleCode,
  style: 'FLOW' | 'CONCISE'
): string {
  const speeches = fragments.slice(0, 3).map((f) => f.speech.trim());
  if (speeches.length === 0) return '';
  if (speeches.length === 1) return speeches[0];

  if (locale === 'zh-Hans') {
    const cleaned = speeches.map(stripTerminalPunct);
    if (style === 'CONCISE') {
      return `${cleaned.join('；')}。`;
    }
    if (cleaned.length === 2) {
      return `${cleaned[0]}，另外${cleaned[1]}。`;
    }
    return `${cleaned[0]}，${cleaned[1]}，另外${cleaned[2]}。`;
  }

  const cleaned = speeches.map(stripTerminalPunct);
  if (style === 'CONCISE') {
    return `${cleaned.join('. ')}.`;
  }
  const [first, ...rest] = cleaned;
  if (rest.length === 1) {
    return `${first}, and ${lowerFirstLatin(rest[0])}.`;
  }
  return `${first}, ${lowerFirstLatin(rest[0])}, and ${lowerFirstLatin(rest[1])}.`;
}

/**
 * Deterministic Intent, Negation, Autonomy & Anti-Hallucination Validator:
 * - Caps output at <= 3 concise candidates
 * - Polishes spacing & punctuation
 * - Preserves negation, refusal, consent polarity, and first-person autonomy (`checkIntentPreserved`)
 * - Rejects invented numbers, dosages, timestamps, medications, allergies, or diagnoses
 */
export function validateAndSanitizeL4Candidates(params: {
  rawCandidates: Array<{ id?: string; label?: string; speech?: string; icon?: IconId }>;
  seedPhrase: L3Phrase;
  companionPhrases?: L3Phrase[];
  locale: LocaleCode;
  sourceAdapterId: string;
  isOfflineStub: boolean;
  provenance?: L4Provenance;
}): { valid: L4Candidate[]; rejectedReasons: string[] } {
  const fragments = [params.seedPhrase, ...(params.companionPhrases ?? [])].slice(0, 3);
  const combinedSourceSpeech = fragments.map((f) => f.speech).join(' ');
  const allowedCorpus = fragments
    .flatMap((p) => [p.speech, p.label])
    .join(' ')
    .toLowerCase();

  const maxSpeechChars = params.locale === 'zh-Hans' ? 96 : 185;
  const seenSpeech = new Set<string>();
  const valid: L4Candidate[] = [];
  const rejectedReasons: string[] = [];
  const prov: L4Provenance =
    params.provenance ?? (params.isOfflineStub ? 'OFFLINE' : 'MOCK');

  for (const raw of params.rawCandidates) {
    if (valid.length >= 3) break;
    const rawSpeech = (raw.speech ?? '').trim();
    if (!rawSpeech || rawSpeech.length < 2) {
      rejectedReasons.push('EMPTY_SPEECH');
      continue;
    }

    const speech = polishText(rawSpeech, params.locale);
    const label = (raw.label ?? 'Option').trim().slice(0, 20);
    if (speech.length > maxSpeechChars) {
      rejectedReasons.push(`TOO_LONG:${speech.length}`);
      continue;
    }

    // Reject invented numbers, dosages, or timestamps not grounded in user-selected phrases
    const srcDigits: string[] = combinedSourceSpeech.match(/\d+/g) ?? [];
    const candDigits: string[] = speech.match(/\d+/g) ?? [];
    const badDigit = candDigits.find((d) => !srcDigits.includes(d));
    if (badDigit) {
      rejectedReasons.push(`INVENTED_NUMBER:${badDigit}`);
      continue;
    }

    // Reject ungrounded medical terms, medications, dosages, or allergies
    const medMatch = speech.match(UNGROUNDED_MEDICAL_OR_FACT_PATTERN);
    if (medMatch && !allowedCorpus.includes(medMatch[0].toLowerCase())) {
      rejectedReasons.push(`UNGROUNDED_MEDICAL_OR_FACT:${medMatch[0]}`);
      continue;
    }

    // Check negation count, refusal/agreement polarity, numbers, and first-person autonomy
    const intentCheck = checkIntentPreserved({
      sourceText: combinedSourceSpeech,
      candidateText: speech,
      minAnchorRecall: 0.45,
    });
    if (!intentCheck.ok) {
      if (intentCheck.violation === 'INVENTED_NUMBER') {
        rejectedReasons.push(`INVENTED_NUMBER:${speech}`);
      } else {
        rejectedReasons.push(`INTENT_${intentCheck.violation}`);
      }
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
      provenance: prov,
      slot,
    });
  }

  return { valid, rejectedReasons };
}

/**
 * 1) Deterministic Offline Template Provider (0 ms, zero network, 100% offline, provenance = OFFLINE).
 * Supports COMPOSE (up to 3 fragments), REPHRASE, and CONTINUE modes in EN & zh-Hans.
 */
export class OfflineStubLlmAdapter implements LlmExpansionAdapter {
  public readonly adapterId = 'offline-template-v0.5.1';
  public readonly isLiveLlm = false;

  private readonly templates: L4StubTemplate[];

  constructor(templates: L4StubTemplate[]) {
    this.templates = templates;
  }

  expandSeed(request: L4ExpansionRequest): L4Candidate[] {
    const locale: LocaleCode = request.locale === 'zh-Hans' ? 'zh-Hans' : 'en';
    const mode: L4Mode = request.mode ?? 'REPHRASE';
    const ctxTag = request.explicitContext ?? 'NONE';
    const ctxInfo = CONTEXT_FRAMING[ctxTag] ?? CONTEXT_FRAMING.NONE;
    const fragments = [request.seedPhrase, ...(request.companionPhrases ?? [])].slice(0, 3);
    const combinedFlow = joinFragmentsNatural(fragments, locale, 'FLOW');
    const combinedConcise = joinFragmentsNatural(fragments, locale, 'CONCISE');
    const pfxCtx = locale === 'zh-Hans' ? ctxInfo.zhPrefix : ctxInfo.enPrefix;

    let raw: Array<{ id: string; label: string; speech: string; icon: IconId }>;

    if (mode === 'COMPOSE') {
      raw =
        locale === 'zh-Hans'
          ? [
              {
                id: `${request.seedPhrase.id}-l4-compose-1`,
                label: '自然组合',
                speech: `${pfxCtx}${combinedFlow}`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-l4-compose-2`,
                label: '礼貌组合',
                speech: `麻烦您一下，${combinedFlow}`,
                icon: 'heart',
              },
              {
                id: `${request.seedPhrase.id}-l4-compose-3`,
                label: '简明分句',
                speech: combinedConcise,
                icon: 'check',
              },
            ]
          : [
              {
                id: `${request.seedPhrase.id}-l4-compose-1`,
                label: 'Combined Flow',
                speech: `${pfxCtx}${pfxCtx ? lowerFirstLatin(combinedFlow) : combinedFlow}`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-l4-compose-2`,
                label: 'Polite Combined',
                speech: `When you have a moment, ${lowerFirstLatin(combinedFlow)}`,
                icon: 'heart',
              },
              {
                id: `${request.seedPhrase.id}-l4-compose-3`,
                label: 'Direct & Clear',
                speech: combinedConcise,
                icon: 'check',
              },
            ];
    } else if (mode === 'CONTINUE') {
      const core = stripTerminalPunct(combinedFlow);
      raw =
        locale === 'zh-Hans'
          ? [
              {
                id: `${request.seedPhrase.id}-l4-cont-1`,
                label: '继续补充',
                speech: `${pfxCtx}${core}，请听我继续说完。`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-l4-cont-2`,
                label: '确认下一步',
                speech: `${core}，我们一起确认一下好吗？`,
                icon: 'question',
              },
              {
                id: `${request.seedPhrase.id}-l4-cont-3`,
                label: '留出时间',
                speech: `${core}，请给我一点时间继续。`,
                icon: 'clock',
              },
            ]
          : [
              {
                id: `${request.seedPhrase.id}-l4-cont-1`,
                label: 'Let Me Continue',
                speech: `${pfxCtx}${pfxCtx ? lowerFirstLatin(core) : core} - please let me add one more thought.`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-l4-cont-2`,
                label: 'Check Next Step',
                speech: `${core} - could we talk through what comes next?`,
                icon: 'question',
              },
              {
                id: `${request.seedPhrase.id}-l4-cont-3`,
                label: 'Take a Moment',
                speech: `${core} - please give me a moment to continue.`,
                icon: 'clock',
              },
            ];
    } else {
      // REPHRASE (preserves classic template structure while supporting multi-fragment & context)
      raw = this.templates.slice(0, 3).map((rawTpl, idx) => {
        const tpl = localizeL4Template(rawTpl, locale);
        let composed = combinedFlow;
        if (tpl.prefix) {
          composed = `${tpl.prefix}${lowerFirstLatin(combinedFlow)}`;
        } else if (tpl.suffix) {
          composed = `${stripTerminalPunct(combinedFlow)}${tpl.suffix}`;
        }
        if (idx === 0 && ctxTag !== 'NONE') {
          composed = `${pfxCtx}${lowerFirstLatin(composed)}`;
        }
        return {
          id: `${request.seedPhrase.id}-${tpl.id}`,
          label: tpl.label,
          speech: composed,
          icon: tpl.icon,
        };
      });
    }

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: raw,
      seedPhrase: request.seedPhrase,
      companionPhrases: request.companionPhrases,
      locale,
      sourceAdapterId: this.adapterId,
      isOfflineStub: true,
      provenance: 'OFFLINE',
    });
    return valid;
  }
}

/**
 * 2) Deterministic Local Mock AI Provider (zero network, zero cost, provenance = MOCK).
 * Supports COMPOSE, REPHRASE, and CONTINUE across up to 3 selected fragments in EN & zh-Hans.
 */
export class MockIntelligentL4Provider {
  public readonly adapterId = 'mock-local-l4-v0.5.1';
  private readonly simulatedDelayMs: number;

  constructor(simulatedDelayMs = 85) {
    this.simulatedDelayMs = simulatedDelayMs;
  }

  generateSync(request: L4ExpansionRequest): L4Candidate[] {
    const locale: LocaleCode = request.locale === 'zh-Hans' ? 'zh-Hans' : 'en';
    const mode: L4Mode = request.mode ?? 'REPHRASE';
    const tone: L4TonePreset = request.tone ?? 'NATURAL';
    const ctxTag = request.explicitContext ?? 'NONE';
    const ctxInfo = CONTEXT_FRAMING[ctxTag] ?? CONTEXT_FRAMING.NONE;
    const pfx = locale === 'zh-Hans' ? ctxInfo.zhPrefix : ctxInfo.enPrefix;
    const fragments = [request.seedPhrase, ...(request.companionPhrases ?? [])].slice(0, 3);
    const combined = joinFragmentsNatural(fragments, locale, 'FLOW');
    const combinedConcise = joinFragmentsNatural(fragments, locale, 'CONCISE');
    const stripped = stripTerminalPunct(combined);

    let raw: Array<{ id: string; label: string; speech: string; icon: IconId }>;

    if (mode === 'COMPOSE') {
      raw =
        locale === 'zh-Hans'
          ? [
              { id: `${request.seedPhrase.id}-mc-1`, label: '连贯组合', speech: `${pfx}${combined}`, icon: 'speech' },
              {
                id: `${request.seedPhrase.id}-mc-2`,
                label: tone === 'DIRECT_CONCISE' ? '简明要点' : '温和组合',
                speech: tone === 'DIRECT_CONCISE' ? combinedConcise : `如果方便的话，${combined}`,
                icon: 'heart',
              },
              { id: `${request.seedPhrase.id}-mc-3`, label: '从容表达', speech: `${stripped}，不用着急，请听我慢慢说。`, icon: 'clock' },
            ]
          : [
              {
                id: `${request.seedPhrase.id}-mc-1`,
                label: 'Cohesive',
                speech: `${pfx}${pfx ? lowerFirstLatin(combined) : combined}`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-mc-2`,
                label: tone === 'DIRECT_CONCISE' ? 'Direct Points' : 'Warm & Polite',
                speech:
                  tone === 'DIRECT_CONCISE'
                    ? combinedConcise
                    : `If you do not mind, ${lowerFirstLatin(combined)}`,
                icon: 'heart',
              },
              {
                id: `${request.seedPhrase.id}-mc-3`,
                label: 'Patient Pace',
                speech: `${stripped} - no rush, let's take it step by step.`,
                icon: 'clock',
              },
            ];
    } else if (mode === 'CONTINUE') {
      raw =
        locale === 'zh-Hans'
          ? [
              { id: `${request.seedPhrase.id}-mcont-1`, label: '继续展开', speech: `${pfx}${stripped}，我还想补充一点。`, icon: 'speech' },
              { id: `${request.seedPhrase.id}-mcont-2`, label: '商量安排', speech: `${stripped}，我们商量一下接下来怎么做吧。`, icon: 'question' },
              { id: `${request.seedPhrase.id}-mcont-3`, label: '确认理解', speech: `${stripped}，请跟我确认一下您的理解。`, icon: 'check' },
            ]
          : [
              {
                id: `${request.seedPhrase.id}-mcont-1`,
                label: 'Add Context',
                speech: `${pfx}${pfx ? lowerFirstLatin(stripped) : stripped} - please let me share one more detail.`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-mcont-2`,
                label: 'Plan Together',
                speech: `${stripped} - let's talk about what works best next.`,
                icon: 'question',
              },
              {
                id: `${request.seedPhrase.id}-mcont-3`,
                label: 'Confirm Intent',
                speech: `${stripped} - please check with me that this is clear.`,
                icon: 'check',
              },
            ];
    } else {
      // REPHRASE tailored by tone + explicitContext
      if (locale === 'zh-Hans') {
        raw =
          tone === 'WARM_POLITE'
            ? [
                { id: `${request.seedPhrase.id}-mr-1`, label: '温和礼貌', speech: `${pfx || '如果方便的话，'}${combined}`, icon: 'heart' },
                { id: `${request.seedPhrase.id}-mr-2`, label: '诚挚沟通', speech: `劳烦您听我说一下：${combined}`, icon: 'wave' },
                { id: `${request.seedPhrase.id}-mr-3`, label: '从容确认', speech: `${stripped}，您看方便吗？`, icon: 'check' },
              ]
            : tone === 'DIRECT_CONCISE'
              ? [
                  { id: `${request.seedPhrase.id}-mr-1`, label: '直接表达', speech: combinedConcise, icon: 'check' },
                  { id: `${request.seedPhrase.id}-mr-2`, label: '明确重点', speech: `我想明确说明：${combinedConcise}`, icon: 'alert' },
                  { id: `${request.seedPhrase.id}-mr-3`, label: '简要确认', speech: `${stripped}，请确认。`, icon: 'question' },
                ]
              : tone === 'PATIENT_PACE'
                ? [
                    { id: `${request.seedPhrase.id}-mr-1`, label: '放慢节奏', speech: `${pfx}${stripped}，不用着急，我们慢慢来。`, icon: 'clock' },
                    { id: `${request.seedPhrase.id}-mr-2`, label: '请听我说完', speech: `请让我慢慢表达：${combined}`, icon: 'ear' },
                    { id: `${request.seedPhrase.id}-mr-3`, label: '一起确认', speech: `${stripped}，请跟我确认一下。`, icon: 'speech' },
                  ]
                : [
                    { id: `${request.seedPhrase.id}-mr-1`, label: '清晰自然', speech: `${pfx}${combined}`, icon: 'speech' },
                    { id: `${request.seedPhrase.id}-mr-2`, label: '礼貌温和', speech: `麻烦您一下，${combined}`, icon: 'heart' },
                    { id: `${request.seedPhrase.id}-mr-3`, label: '留出时间', speech: `${stripped}，请给我一点时间。`, icon: 'clock' },
                  ];
      } else {
        raw =
          tone === 'WARM_POLITE'
            ? [
                {
                  id: `${request.seedPhrase.id}-mr-1`,
                  label: 'Warm & Polite',
                  speech: `${pfx || 'If you do not mind, '}${lowerFirstLatin(combined)}`,
                  icon: 'heart',
                },
                {
                  id: `${request.seedPhrase.id}-mr-2`,
                  label: 'Considerate',
                  speech: `When it suits you, ${lowerFirstLatin(combined)}`,
                  icon: 'wave',
                },
                {
                  id: `${request.seedPhrase.id}-mr-3`,
                  label: 'Gentle Check',
                  speech: `${stripped}, whenever you have a moment.`,
                  icon: 'check',
                },
              ]
            : tone === 'DIRECT_CONCISE'
              ? [
                  { id: `${request.seedPhrase.id}-mr-1`, label: 'Direct', speech: combinedConcise, icon: 'check' },
                  {
                    id: `${request.seedPhrase.id}-mr-2`,
                    label: 'Plain & Clear',
                    speech: `To be clear: ${lowerFirstLatin(combinedConcise)}`,
                    icon: 'alert',
                  },
                  { id: `${request.seedPhrase.id}-mr-3`, label: 'Quick Check', speech: `${stripped} - please confirm.`, icon: 'question' },
                ]
              : tone === 'PATIENT_PACE'
                ? [
                    {
                      id: `${request.seedPhrase.id}-mr-1`,
                      label: 'Unhurried',
                      speech: `${pfx}${pfx ? lowerFirstLatin(stripped) : stripped} - no rush, let's go step by step.`,
                      icon: 'clock',
                    },
                    {
                      id: `${request.seedPhrase.id}-mr-2`,
                      label: 'Let Me Finish',
                      speech: `Please let me finish - ${lowerFirstLatin(combined)}`,
                      icon: 'ear',
                    },
                    {
                      id: `${request.seedPhrase.id}-mr-3`,
                      label: 'Confirm Together',
                      speech: `${stripped} - please check you understood me.`,
                      icon: 'speech',
                    },
                  ]
                : [
                    {
                      id: `${request.seedPhrase.id}-mr-1`,
                      label: 'Clear & Natural',
                      speech: `${pfx}${pfx ? lowerFirstLatin(combined) : combined}`,
                      icon: 'speech',
                    },
                    {
                      id: `${request.seedPhrase.id}-mr-2`,
                      label: 'Polite Framing',
                      speech: `Could we take a moment - ${lowerFirstLatin(combined)}`,
                      icon: 'heart',
                    },
                    {
                      id: `${request.seedPhrase.id}-mr-3`,
                      label: 'Give Me Time',
                      speech: `${stripped} - please give me a moment.`,
                      icon: 'clock',
                    },
                  ];
      }
    }

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: raw,
      seedPhrase: request.seedPhrase,
      companionPhrases: request.companionPhrases,
      locale,
      sourceAdapterId: this.adapterId,
      isOfflineStub: false,
      provenance: 'MOCK',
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

function derivePingUrl(generateUrl: string): string {
  try {
    const u = new URL(generateUrl);
    u.pathname = u.pathname.replace(/\/generate\/?$/, '/ping');
    if (!u.pathname.endsWith('/ping')) {
      u.pathname = '/api/l4/ping';
    }
    return u.toString();
  } catch {
    return 'http://127.0.0.1:8787/api/l4/ping';
  }
}

/**
 * Zero-cost loopback gateway connection check (`/api/l4/ping`).
 * Verifies loopback URL, session token auth, origin allowlist, and reports MOCK vs LIVE provenance.
 */
export async function testGatewayConnection(params: {
  settings: AiExtensionSettings;
  sessionToken?: string;
  fetchImpl?: typeof fetch;
}): Promise<GatewayConnectionTestResult> {
  const startedAt = performance.now();
  if (!isLoopbackGatewayUrl(params.settings.gatewayUrl)) {
    return {
      ok: false,
      provenance: 'UNREACHABLE',
      latencyMs: 0,
      detail: 'Blocked: gateway URL must be 127.0.0.1 or localhost.',
    };
  }
  const token = (params.sessionToken ?? '').trim();
  if (!token) {
    return {
      ok: false,
      provenance: 'UNREACHABLE',
      latencyMs: 0,
      detail: 'Session token required (paste token printed by local-l4-gateway).',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(4000, params.settings.timeoutMs || 3000));
  try {
    const fetchFn = params.fetchImpl ?? fetch;
    const resp = await fetchFn(derivePingUrl(params.settings.gatewayUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
      body: '{}',
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    if (!resp.ok) {
      return {
        ok: false,
        provenance: 'UNREACHABLE',
        latencyMs,
        detail: `Gateway HTTP ${resp.status}`,
      };
    }
    const data = (await resp.json()) as { provenance?: string };
    const prov = data.provenance === 'LIVE' ? 'LIVE' : 'MOCK';
    return {
      ok: true,
      provenance: prov,
      latencyMs,
      detail: `Connected (${prov} mode · ${latencyMs} ms)`,
    };
  } catch (err) {
    return {
      ok: false,
      provenance: 'UNREACHABLE',
      latencyMs: Math.round(performance.now() - startedAt),
      detail: err instanceof Error ? err.message : 'Gateway unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Orchestrates L4 generation across OFFLINE_TEMPLATES, MOCK_LOCAL, GEMINI_GATEWAY, and CLAUDE_GATEWAY
 * with accurate OFFLINE / MOCK / LIVE provenance, configurable model IDs, session auth, and offline fallback.
 */
export async function generateL4CandidatesWithFallback(params: {
  request: L4ExpansionRequest;
  settings: AiExtensionSettings;
  sessionToken?: string;
  offlineAdapter: OfflineStubLlmAdapter;
  mockProvider?: MockIntelligentL4Provider;
  fetchImpl?: typeof fetch;
}): Promise<L4GenerationOutcome> {
  const startedAt = performance.now();
  const locale = params.request.locale ?? 'en';
  const mode: L4Mode = params.request.mode ?? 'REPHRASE';
  const fragments = [params.request.seedPhrase, ...(params.request.companionPhrases ?? [])].slice(
    0,
    3
  );
  const inputChars = fragments.reduce((a, f) => a + f.speech.length, 0);

  const buildOfflineResult = (
    fallbackUsed: boolean,
    fallbackReason?: L4GenerationOutcome['fallbackReason'],
    noticeText?: string
  ): L4GenerationOutcome => {
    const candidates = params.offlineAdapter.expandSeed(params.request);
    const outputChars = candidates.reduce((a, c) => a + c.speech.length, 0);
    return {
      candidates,
      providerUsed: 'OFFLINE_TEMPLATES',
      provenance: 'OFFLINE',
      modelId: 'offline-templates-v0.5.1',
      fallbackUsed,
      fallbackReason,
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      usage: { inputChars, outputChars },
      notice:
        noticeText ??
        (locale === 'zh-Hans'
          ? `离线模板 · ${mode}`
          : `Offline · ${mode.toLowerCase()}`),
    };
  };

  if (params.settings.provider === 'OFFLINE_TEMPLATES') {
    return buildOfflineResult(false);
  }

  const timeoutMs = Math.max(300, Math.min(10000, params.settings.timeoutMs || 3500));
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (params.settings.provider === 'MOCK_LOCAL') {
      const mock = params.mockProvider ?? new MockIntelligentL4Provider(85);
      const cands = await mock.generateAsync(params.request, controller.signal);
      if (cands.length === 0) {
        return buildOfflineResult(
          true,
          'SAFETY_VALIDATION_REJECTED',
          'Safety filter -> Offline fallback'
        );
      }
      const outputChars = cands.reduce((a, c) => a + c.speech.length, 0);
      return {
        candidates: cands,
        providerUsed: 'MOCK_LOCAL',
        provenance: 'MOCK',
        modelId: 'mock-local-v0.5.1',
        fallbackUsed: false,
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        usage: { inputChars, outputChars },
        notice:
          locale === 'zh-Hans'
            ? `模拟生成 (MOCK) · ${cands.length} 项`
            : `MOCK · ${mode.toLowerCase()} (${cands.length})`,
      };
    }

    // GEMINI_GATEWAY or CLAUDE_GATEWAY
    if (!params.settings.privacyAllowExternalGateway) {
      return buildOfflineResult(
        true,
        'PRIVACY_GATE_OFF',
        locale === 'zh-Hans'
          ? '隐私门控关闭 -> 离线模板'
          : 'Gateway off (privacy) -> Offline'
      );
    }

    if (!isLoopbackGatewayUrl(params.settings.gatewayUrl)) {
      return buildOfflineResult(
        true,
        'NON_LOOPBACK_GATEWAY_BLOCKED',
        'Non-loopback URL blocked -> Offline'
      );
    }

    const token = (params.sessionToken ?? 'local-dev-token').trim();
    if (!token) {
      return buildOfflineResult(
        true,
        'MISSING_SESSION_TOKEN',
        'Missing session token -> Offline'
      );
    }

    const fetchFn = params.fetchImpl ?? fetch;
    const isGemini = params.settings.provider === 'GEMINI_GATEWAY';
    const providerSlug = isGemini ? 'gemini' : 'claude';
    const requestedModelId = isGemini
      ? params.settings.geminiModelId || 'gemini-2.5-flash'
      : params.settings.claudeModelId || 'claude-3-5-haiku-latest';

    const resp = await fetchFn(params.settings.gatewayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        provider: providerSlug,
        modelId: requestedModelId,
        mode,
        locale: locale === 'zh-Hans' ? 'zh-Hans' : 'en',
        tone: params.request.tone ?? params.settings.tone,
        explicitContext:
          params.request.explicitContext ?? params.settings.explicitContext,
        fragments: fragments.map((f) => ({
          id: f.id,
          label: f.label,
          speech: f.speech,
        })),
      }),
    });

    if (resp.status === 401 || resp.status === 403) {
      return buildOfflineResult(
        true,
        'AUTH_FAILED',
        `Gateway auth HTTP ${resp.status} -> Offline`
      );
    }
    if (resp.status === 429) {
      return buildOfflineResult(
        true,
        'RATE_LIMITED',
        'Gateway rate-limited -> Offline'
      );
    }
    if (!resp.ok) {
      return buildOfflineResult(
        true,
        'GATEWAY_ERROR',
        `Gateway HTTP ${resp.status} -> Offline`
      );
    }

    const body = (await resp.json()) as {
      provenance?: string;
      mode?: string;
      modelId?: string;
      usage?: Partial<L4UsageStats>;
      candidates?: Array<{ id?: string; label?: string; speech?: string; icon?: IconId }>;
    };

    // Honest provenance: only mark LIVE if gateway explicitly verified a live upstream completion!
    const actualProvenance: L4Provenance =
      body.provenance === 'LIVE' || body.mode === 'live' ? 'LIVE' : 'MOCK';
    const reportedModelId = body.modelId || requestedModelId;

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: Array.isArray(body.candidates) ? body.candidates : [],
      seedPhrase: params.request.seedPhrase,
      companionPhrases: params.request.companionPhrases,
      locale,
      sourceAdapterId: `${providerSlug}-gateway-${actualProvenance.toLowerCase()}`,
      isOfflineStub: false,
      provenance: actualProvenance,
    });

    if (valid.length === 0) {
      return buildOfflineResult(
        true,
        'SAFETY_VALIDATION_REJECTED',
        'Candidate safety filter -> Offline'
      );
    }

    const outputChars = valid.reduce((a, c) => a + c.speech.length, 0);
    return {
      candidates: valid,
      providerUsed: params.settings.provider,
      provenance: actualProvenance,
      modelId: reportedModelId,
      fallbackUsed: false,
      latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
      usage: {
        inputChars: body.usage?.inputChars ?? inputChars,
        outputChars: body.usage?.outputChars ?? outputChars,
        promptTokens: body.usage?.promptTokens,
        completionTokens: body.usage?.completionTokens,
      },
      notice: `${actualProvenance} · ${reportedModelId} (${valid.length})`,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    return buildOfflineResult(
      true,
      isAbort ? 'TIMEOUT' : 'GATEWAY_ERROR',
      isAbort ? 'Gateway timeout -> Offline' : 'Gateway unreachable -> Offline'
    );
  } finally {
    clearTimeout(timeoutHandle);
  }
}
