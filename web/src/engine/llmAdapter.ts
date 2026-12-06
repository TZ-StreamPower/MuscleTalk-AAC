import { localizeL4Template } from './i18n';
import {
  checkIntentPreserved,
  countNegations,
  hasExplicitRefusal,
  hasUrgentIntent,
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
  VoiceIntensity,
  VoiceMood,
  VoicePersonality,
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
  maxOutputTokens: 180,
  liveApiApproved: false,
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
  mood?: VoiceMood;
  intensity?: VoiceIntensity;
  personality?: VoicePersonality;
  recentUtterances?: string[];
  /** Incremented when user requests optional wording regeneration in Confirm Speech. */
  regenIndex?: number;
}

export interface L4UsageStats {
  inputChars: number;
  outputChars: number;
  estimatedPromptTokens?: number;
  tokenBudget?: number;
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
    | 'CANCELLED'
    | 'GATEWAY_ERROR'
    | 'SAFETY_VALIDATION_REJECTED';
  latencyMs: number;
  deduplicated?: boolean;
  cancelled?: boolean;
  usage: L4UsageStats;
  notice: string;
}

export interface GatewayConnectionTestResult {
  ok: boolean;
  provenance: 'MOCK' | 'LIVE' | 'UNREACHABLE';
  latencyMs: number;
  validatedModelId?: string;
  tokenBudget?: number;
  liveApproved?: boolean;
  liveKeyPresent?: boolean;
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

const MODEL_ID_REGEX = /^[a-zA-Z0-9._:-]{3,64}$/;
const MAX_INPUT_CHARS = 600;

export function clampTokenBudget(raw?: number): number {
  const n = Number.isFinite(raw) ? Math.round(raw as number) : 180;
  return Math.max(64, Math.min(512, n));
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinWords = (text.replace(/[\u4e00-\u9fff]/g, ' ').trim().match(/\S+/g) ?? []).length;
  return Math.max(1, Math.ceil(cjk * 0.85 + latinWords * 1.3));
}

export function joinFragmentsNatural(
  fragments: L3Phrase[],
  locale: LocaleCode,
  style: 'FLOW' | 'CONCISE'
): string {
  const speeches = fragments
    .slice(0, 3)
    .map((f) => f.speech.trim())
    .filter(Boolean);
  if (speeches.length === 0) return '';
  if (speeches.length === 1) return speeches[0];

  const lastIsQuestion = /[?？]$/.test(speeches[speeches.length - 1]);

  if (locale === 'zh-Hans') {
    const cleaned = speeches.map(stripTerminalPunct);
    const endMark = lastIsQuestion ? '？' : '。';
    if (style === 'CONCISE') {
      return `${cleaned.join('；')}${endMark}`;
    }
    if (cleaned.length === 2) {
      const conn = /[?？]$/.test(speeches[1]) ? '，请问' : '，另外';
      return `${cleaned[0]}${conn.endsWith('请问') && cleaned[1].startsWith('请问') ? '，' : conn}${cleaned[1]}${endMark}`;
    }
    return `${cleaned[0]}，${cleaned[1]}，另外${cleaned[2]}${endMark}`;
  }

  if (style === 'CONCISE') {
    return speeches
      .map((sp) => (/[.!?]$/.test(sp) ? sp : `${sp}.`))
      .join(' ');
  }

  // Strip duplicate intermediate ", please" so multi-request flows sound natural
  const cleaned = speeches.map((sp, idx) => {
    const bare = stripTerminalPunct(sp);
    if (idx < speeches.length - 1) {
      return bare.replace(/,\s*please$/i, '');
    }
    return bare;
  });
  const endMark = lastIsQuestion ? '?' : '.';
  const [first, ...rest] = cleaned;
  if (rest.length === 1) {
    return `${first}, and ${lowerFirstLatin(rest[0])}${endMark}`;
  }
  return `${first}, ${lowerFirstLatin(rest[0])}, and ${lowerFirstLatin(rest[1])}${endMark}`;
}

function buildMoodAlignedLeadOrTail(params: {
  locale: LocaleCode;
  mood: VoiceMood;
  intensity: VoiceIntensity;
  isRefusal: boolean;
  isUrgent: boolean;
  regenIndex: number;
}): { prefix: string; suffix: string; labelEn: string; labelZh: string } {
  const { locale, mood, intensity, isRefusal, isUrgent, regenIndex } = params;
  // Respect refusal/urgency intent safety: never apply refusal framing to non-refusal, or cheerful to refusal/urgent
  if (mood === 'REFUSAL' && !isRefusal) {
    return { prefix: '', suffix: '', labelEn: 'Clear Intent', labelZh: '清晰原意' };
  }
  if ((mood === 'CHEERFUL' || mood === 'WARM') && (isRefusal || isUrgent)) {
    return { prefix: '', suffix: '', labelEn: 'Clear & Direct', labelZh: '清晰直接' };
  }

  const v = regenIndex % 2;
  if (locale === 'zh-Hans') {
    switch (mood) {
      case 'WARM':
        return {
          prefix: v === 1 ? '感谢您的耐心，' : '',
          suffix: intensity === 'STRONG' ? '，非常感谢你。' : '，谢谢你。',
          labelEn: 'Warm',
          labelZh: '温暖亲切',
        };
      case 'POLITE':
        return {
          prefix:
            intensity === 'STRONG'
              ? '劳烦您，请听我说一下，'
              : v === 1
                ? '不好意思打扰一下，'
                : '麻烦您，',
          suffix: '',
          labelEn: 'Polite',
          labelZh: '礼貌客气',
        };
      case 'REQUESTING':
        return {
          prefix: v === 1 ? '想请您帮个忙：' : '',
          suffix:
            v === 1
              ? ''
              : intensity === 'STRONG'
                ? '，我真的需要你的帮助。'
                : '，能请你帮我一下吗？',
          labelEn: 'Requesting',
          labelZh: '请求协助',
        };
      case 'ASSERTIVE':
        return {
          prefix:
            intensity === 'STRONG'
              ? '我必须明确说明：'
              : v === 1
                ? '请允许我说清楚：'
                : '我想说清楚：',
          suffix: '',
          labelEn: 'Assertive',
          labelZh: '坚定清晰',
        };
      case 'EMPHATIC':
        return {
          prefix: v === 1 ? '请务必留意：' : '',
          suffix:
            v === 1
              ? ''
              : intensity === 'STRONG'
                ? '，这对我来说非常重要。'
                : '，这对我很重要。',
          labelEn: 'Emphatic',
          labelZh: '重点强调',
        };
      case 'REFUSAL':
        return {
          prefix: intensity === 'STRONG' ? '我的态度很坚定：' : '我想明确表示：',
          suffix: '',
          labelEn: 'Firm Refusal',
          labelZh: '明确婉拒',
        };
      case 'CHEERFUL':
        return {
          prefix: v === 1 ? '很高兴跟您说：' : '',
          suffix: v === 1 ? '' : intensity === 'STRONG' ? '，谢谢你，太好了！' : '，谢谢！',
          labelEn: 'Cheerful',
          labelZh: '轻松愉快',
        };
      default:
        return { prefix: '', suffix: '', labelEn: 'Natural', labelZh: '自然表达' };
    }
  }

  switch (mood) {
    case 'WARM':
      return {
        prefix: v === 1 ? 'I appreciate your patience - ' : '',
        suffix: v === 1 ? '' : intensity === 'STRONG' ? ' Thank you so much.' : ' Thank you.',
        labelEn: 'Warm',
        labelZh: '温暖亲切',
      };
    case 'POLITE':
      return {
        prefix:
          intensity === 'STRONG'
            ? 'Excuse me, if I may ask politely - '
            : v === 1
              ? 'Pardon me - '
              : 'Excuse me, when you can - ',
        suffix: '',
        labelEn: 'Polite',
        labelZh: '礼貌客气',
      };
    case 'REQUESTING':
      return {
        prefix: v === 1 ? 'Could I ask for your help - ' : '',
        suffix:
          v === 1
            ? ''
            : intensity === 'STRONG'
              ? ' I really need your help with this.'
              : ' Could you help me with this, please?',
        labelEn: 'Requesting',
        labelZh: '请求协助',
      };
    case 'ASSERTIVE':
      return {
        prefix:
          intensity === 'STRONG'
            ? 'I need to be very clear - '
            : v === 1
              ? 'Let me state clearly - '
              : 'I want to be clear - ',
        suffix: '',
        labelEn: 'Assertive',
        labelZh: '坚定清晰',
      };
    case 'EMPHATIC':
      return {
        prefix: v === 1 ? 'Please hear me clearly - ' : '',
        suffix:
          v === 1
            ? ''
            : intensity === 'STRONG'
              ? ' This is really important to me.'
              : ' This is important.',
        labelEn: 'Emphatic',
        labelZh: '重点强调',
      };
    case 'REFUSAL':
      return {
        prefix: intensity === 'STRONG' ? 'I am firm about this - ' : 'I want to be clear - ',
        suffix: '',
        labelEn: 'Firm Refusal',
        labelZh: '明确婉拒',
      };
    case 'CHEERFUL':
      return {
        prefix: v === 1 ? 'Glad to share - ' : '',
        suffix: v === 1 ? '' : intensity === 'STRONG' ? ' Thanks, that is great!' : ' Thanks!',
        labelEn: 'Cheerful',
        labelZh: '轻松愉快',
      };
    default:
      return { prefix: '', suffix: '', labelEn: 'Natural', labelZh: '自然表达' };
  }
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
  mood?: VoiceMood;
  intensity?: VoiceIntensity;
  allowPaceHedgeOnUrgent?: boolean;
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

    // Check negation count, refusal/agreement polarity, urgency, numbers, and first-person autonomy
    const intentCheck = checkIntentPreserved({
      sourceText: combinedSourceSpeech,
      candidateText: speech,
      minAnchorRecall: 0.45,
      allowPaceHedgeOnUrgent: params.allowPaceHedgeOnUrgent,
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
      mood: params.mood,
      intensity: params.intensity,
    });
  }

  return { valid, rejectedReasons };
}

function applyLeadTail(
  baseText: string,
  locale: LocaleCode,
  prefix: string,
  suffix: string
): string {
  let out = baseText.trim();
  if (prefix) {
    out = locale === 'zh-Hans' ? `${prefix}${out}` : `${prefix}${lowerFirstLatin(out)}`;
  }
  if (suffix) {
    const alreadyQ = /[?？]$/.test(out);
    if (!(alreadyQ && /[?？]$/.test(suffix.trim()))) {
      out =
        locale === 'zh-Hans'
          ? `${stripTerminalPunct(out)}${suffix}`
          : `${stripTerminalPunct(out)}.${suffix}`;
    }
  }
  return out;
}

/**
 * 1) Deterministic Offline Template Provider (0 ms, zero network, 100% offline, provenance = OFFLINE).
 * Supports COMPOSE (up to 3 fragments), REPHRASE, and CONTINUE modes in EN & zh-Hans,
 * integrating explicit context, mood, intensity, and personality preferences.
 */
export class OfflineStubLlmAdapter implements LlmExpansionAdapter {
  public readonly adapterId = 'offline-template-v0.5.2';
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
    const mood: VoiceMood = request.mood ?? request.personality?.defaultMood ?? 'NEUTRAL';
    const intensity: VoiceIntensity =
      request.intensity ?? request.personality?.defaultIntensity ?? 'NORMAL';
    const regenIndex = request.regenIndex ?? 0;

    const fragments = [request.seedPhrase, ...(request.companionPhrases ?? [])].slice(0, 3);
    const combinedFlow = joinFragmentsNatural(fragments, locale, 'FLOW');
    const combinedConcise = joinFragmentsNatural(fragments, locale, 'CONCISE');
    const pfxCtx = locale === 'zh-Hans' ? ctxInfo.zhPrefix : ctxInfo.enPrefix;
    const isRefusal = hasExplicitRefusal(combinedFlow) || countNegations(combinedFlow) > 0;
    const isUrgent = hasUrgentIntent(combinedFlow);
    const hasPriorTurn = Boolean(request.recentUtterances && request.recentUtterances.length > 0);
    const moodFrame = buildMoodAlignedLeadOrTail({
      locale,
      mood,
      intensity,
      isRefusal,
      isUrgent,
      regenIndex,
    });

    let raw: Array<{ id: string; label: string; speech: string; icon: IconId }>;

    if (mode === 'COMPOSE') {
      const moodShaped =
        mood !== 'NEUTRAL' && (moodFrame.prefix || moodFrame.suffix)
          ? applyLeadTail(combinedFlow, locale, moodFrame.prefix, moodFrame.suffix)
          : '';
      raw =
        locale === 'zh-Hans'
          ? [
              {
                id: `${request.seedPhrase.id}-l4-compose-1`,
                label: moodShaped ? moodFrame.labelZh : '自然组合',
                speech: `${pfxCtx}${moodShaped || combinedFlow}`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-l4-compose-2`,
                label: isUrgent ? '优先处理' : '礼貌组合',
                speech: isUrgent ? `请优先留意：${combinedFlow}` : `麻烦您一下，${combinedFlow}`,
                icon: isUrgent ? 'alert' : 'heart',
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
                label: moodShaped ? moodFrame.labelEn : 'Combined Flow',
                speech: `${pfxCtx}${
                  pfxCtx ? lowerFirstLatin(moodShaped || combinedFlow) : moodShaped || combinedFlow
                }`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-l4-compose-2`,
                label: isUrgent ? 'Prompt Attention' : 'Polite Combined',
                speech: isUrgent
                  ? `Please help promptly - ${lowerFirstLatin(combinedFlow)}`
                  : `When you have a moment, ${lowerFirstLatin(combinedFlow)}`,
                icon: isUrgent ? 'alert' : 'heart',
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
      const contBridgeEn = hasPriorTurn ? 'Building on what I just shared, ' : pfxCtx;
      const contBridgeZh = hasPriorTurn ? '顺着刚才说的，' : pfxCtx;
      raw =
        locale === 'zh-Hans'
          ? [
              {
                id: `${request.seedPhrase.id}-l4-cont-1`,
                label: '继续补充',
                speech: `${pfxCtx || contBridgeZh}${core}，请听我继续说完。`,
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
                speech: `${pfxCtx || contBridgeEn}${
                  pfxCtx || contBridgeEn ? lowerFirstLatin(core) : core
                } - please let me add one more thought.`,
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
      // REPHRASE (supports classic templates + mood/intensity/context alignment)
      raw = this.templates.slice(0, 3).map((rawTpl, idx) => {
        const tpl = localizeL4Template(rawTpl, locale);
        let composed = combinedFlow;
        if (idx === 0 && mood !== 'NEUTRAL' && (moodFrame.prefix || moodFrame.suffix)) {
          composed = applyLeadTail(combinedFlow, locale, moodFrame.prefix, moodFrame.suffix);
        } else if (tpl.prefix) {
          composed = `${tpl.prefix}${lowerFirstLatin(combinedFlow)}`;
        } else if (tpl.suffix) {
          composed = `${stripTerminalPunct(combinedFlow)}${tpl.suffix}`;
        }
        if (idx === 0 && ctxTag !== 'NONE') {
          composed = `${pfxCtx}${lowerFirstLatin(composed)}`;
        }
        return {
          id: `${request.seedPhrase.id}-${tpl.id}`,
          label: idx === 0 && mood !== 'NEUTRAL' ? (locale === 'zh-Hans' ? moodFrame.labelZh : moodFrame.labelEn) : tpl.label,
          speech: composed,
          icon: tpl.icon,
        };
      });
    }

    if (regenIndex > 0 && raw.length > 1) {
      const shift = regenIndex % raw.length;
      raw = [...raw.slice(shift), ...raw.slice(0, shift)];
    }

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: raw,
      seedPhrase: request.seedPhrase,
      companionPhrases: request.companionPhrases,
      locale,
      sourceAdapterId: this.adapterId,
      isOfflineStub: true,
      provenance: 'OFFLINE',
      mood: mood !== 'NEUTRAL' ? mood : undefined,
      intensity: mood !== 'NEUTRAL' ? intensity : undefined,
      allowPaceHedgeOnUrgent: request.tone === 'PATIENT_PACE',
    });
    return valid;
  }
}

/**
 * 2) Deterministic Local Mock AI Provider (zero network, zero cost, provenance = MOCK).
 * Supports COMPOSE, REPHRASE, and CONTINUE across up to 3 selected fragments in EN & zh-Hans,
 * integrating personality, mood, intensity, explicit context, and urgency preservation.
 */
export class MockIntelligentL4Provider {
  public readonly adapterId = 'mock-local-l4-v0.5.2';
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
    const mood: VoiceMood = request.mood ?? request.personality?.defaultMood ?? 'NEUTRAL';
    const intensity: VoiceIntensity =
      request.intensity ?? request.personality?.defaultIntensity ?? 'NORMAL';
    const regenIndex = request.regenIndex ?? 0;

    const pfx = locale === 'zh-Hans' ? ctxInfo.zhPrefix : ctxInfo.enPrefix;
    const fragments = [request.seedPhrase, ...(request.companionPhrases ?? [])].slice(0, 3);
    const combined = joinFragmentsNatural(fragments, locale, 'FLOW');
    const combinedConcise = joinFragmentsNatural(fragments, locale, 'CONCISE');
    const stripped = stripTerminalPunct(combined);
    const isRefusal = hasExplicitRefusal(combined) || countNegations(combined) > 0;
    const isUrgent = hasUrgentIntent(combined);
    const hasPriorTurn = Boolean(request.recentUtterances && request.recentUtterances.length > 0);
    const moodFrame = buildMoodAlignedLeadOrTail({
      locale,
      mood,
      intensity,
      isRefusal,
      isUrgent,
      regenIndex,
    });
    const moodStyledBase =
      mood !== 'NEUTRAL' && (moodFrame.prefix || moodFrame.suffix)
        ? applyLeadTail(combined, locale, moodFrame.prefix, moodFrame.suffix)
        : combined;

    let raw: Array<{ id: string; label: string; speech: string; icon: IconId }>;

    if (mode === 'COMPOSE') {
      raw =
        locale === 'zh-Hans'
          ? [
              {
                id: `${request.seedPhrase.id}-mc-1`,
                label: mood !== 'NEUTRAL' ? moodFrame.labelZh : '连贯组合',
                speech: `${pfx}${moodStyledBase}`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-mc-2`,
                label: tone === 'DIRECT_CONCISE' ? '简明要点' : '温和组合',
                speech: tone === 'DIRECT_CONCISE' ? combinedConcise : `如果方便的话，${combined}`,
                icon: 'heart',
              },
              {
                id: `${request.seedPhrase.id}-mc-3`,
                label: isUrgent && tone !== 'PATIENT_PACE' ? '请尽快协助' : '从容表达',
                speech:
                  isUrgent && tone !== 'PATIENT_PACE'
                    ? `${stripped}，请尽快帮我处理一下。`
                    : `${stripped}，不用着急，请听我慢慢说。`,
                icon: isUrgent && tone !== 'PATIENT_PACE' ? 'alert' : 'clock',
              },
            ]
          : [
              {
                id: `${request.seedPhrase.id}-mc-1`,
                label: mood !== 'NEUTRAL' ? moodFrame.labelEn : 'Cohesive',
                speech: `${pfx}${pfx ? lowerFirstLatin(moodStyledBase) : moodStyledBase}`,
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
                label: isUrgent && tone !== 'PATIENT_PACE' ? 'Prompt Help' : 'Patient Pace',
                speech:
                  isUrgent && tone !== 'PATIENT_PACE'
                    ? `${stripped} - please help me with this promptly.`
                    : `${stripped} - no rush, let's take it step by step.`,
                icon: isUrgent && tone !== 'PATIENT_PACE' ? 'alert' : 'clock',
              },
            ];
    } else if (mode === 'CONTINUE') {
      const contLeadEn = pfx || (hasPriorTurn ? 'Following up on that, ' : '');
      const contLeadZh = pfx || (hasPriorTurn ? '顺着刚才说的，' : '');
      const coreStyled = stripTerminalPunct(moodStyledBase);
      raw =
        locale === 'zh-Hans'
          ? [
              {
                id: `${request.seedPhrase.id}-mcont-1`,
                label: '继续展开',
                speech: `${contLeadZh}${coreStyled}，我还想补充一点。`,
                icon: 'speech',
              },
              {
                id: `${request.seedPhrase.id}-mcont-2`,
                label: '商量安排',
                speech: `${stripped}，我们商量一下接下来怎么做吧。`,
                icon: 'question',
              },
              {
                id: `${request.seedPhrase.id}-mcont-3`,
                label: '确认理解',
                speech: `${stripped}，请跟我确认一下您的理解。`,
                icon: 'check',
              },
            ]
          : [
              {
                id: `${request.seedPhrase.id}-mcont-1`,
                label: 'Add Context',
                speech: `${contLeadEn}${
                  contLeadEn ? lowerFirstLatin(coreStyled) : coreStyled
                } - please let me share one more detail.`,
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
      // REPHRASE tailored by mood, intensity, tone + explicitContext
      if (locale === 'zh-Hans') {
        raw =
          mood !== 'NEUTRAL' && (moodFrame.prefix || moodFrame.suffix)
            ? [
                {
                  id: `${request.seedPhrase.id}-mr-1`,
                  label: moodFrame.labelZh,
                  speech: `${pfx}${moodStyledBase}`,
                  icon: 'spark',
                },
                {
                  id: `${request.seedPhrase.id}-mr-2`,
                  label: tone === 'DIRECT_CONCISE' ? '直接清晰' : '温和沟通',
                  speech: tone === 'DIRECT_CONCISE' ? combinedConcise : `劳烦您留意：${combined}`,
                  icon: 'speech',
                },
                {
                  id: `${request.seedPhrase.id}-mr-3`,
                  label: '确认表达',
                  speech: `${stripped}，请知悉。`,
                  icon: 'check',
                },
              ]
            : tone === 'WARM_POLITE'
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
          mood !== 'NEUTRAL' && (moodFrame.prefix || moodFrame.suffix)
            ? [
                {
                  id: `${request.seedPhrase.id}-mr-1`,
                  label: moodFrame.labelEn,
                  speech: `${pfx}${pfx ? lowerFirstLatin(moodStyledBase) : moodStyledBase}`,
                  icon: 'spark',
                },
                {
                  id: `${request.seedPhrase.id}-mr-2`,
                  label: tone === 'DIRECT_CONCISE' ? 'Direct' : 'Considerate',
                  speech:
                    tone === 'DIRECT_CONCISE'
                      ? combinedConcise
                      : `Please hear me clearly - ${lowerFirstLatin(combined)}`,
                  icon: 'speech',
                },
                {
                  id: `${request.seedPhrase.id}-mr-3`,
                  label: 'Clear Check',
                  speech: `${stripped} - thank you for listening.`,
                  icon: 'check',
                },
              ]
            : tone === 'WARM_POLITE'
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
                    speech: isUrgent
                      ? `Please help me right away - ${lowerFirstLatin(combined)}`
                      : `When it suits you, ${lowerFirstLatin(combined)}`,
                    icon: 'wave',
                  },
                  {
                    id: `${request.seedPhrase.id}-mr-3`,
                    label: 'Gentle Check',
                    speech: isUrgent
                      ? `${stripped}, please help me now.`
                      : `${stripped}, whenever you have a moment.`,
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

    if (regenIndex > 0 && raw.length > 1) {
      const shift = regenIndex % raw.length;
      raw = [...raw.slice(shift), ...raw.slice(0, shift)];
    }

    const { valid } = validateAndSanitizeL4Candidates({
      rawCandidates: raw,
      seedPhrase: request.seedPhrase,
      companionPhrases: request.companionPhrases,
      locale,
      sourceAdapterId: this.adapterId,
      isOfflineStub: false,
      provenance: 'MOCK',
      mood: mood !== 'NEUTRAL' ? mood : undefined,
      intensity: mood !== 'NEUTRAL' ? intensity : undefined,
      allowPaceHedgeOnUrgent: tone === 'PATIENT_PACE',
    });
    return valid;
  }

  async generateAsync(
    request: L4ExpansionRequest,
    signal?: AbortSignal
  ): Promise<L4Candidate[]> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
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
 * Validates loopback URL, session token auth, configurable Gemini/Claude model ID format,
 * bounded token budget, and live-API approval gate without invoking paid upstream completions.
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

  const isClaude = params.settings.provider === 'CLAUDE_GATEWAY';
  const targetProvider = isClaude ? 'claude' : 'gemini';
  const targetModelId = (
    isClaude ? params.settings.claudeModelId : params.settings.geminiModelId
  ).trim();
  if (!MODEL_ID_REGEX.test(targetModelId)) {
    return {
      ok: false,
      provenance: 'UNREACHABLE',
      latencyMs: 0,
      detail: `Invalid ${targetProvider} model ID "${targetModelId}" (3-64 alphanumeric/._:- chars).`,
    };
  }

  const tokenBudget = clampTokenBudget(params.settings.maxOutputTokens);
  const liveApproved = Boolean(params.settings.liveApiApproved);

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
      body: JSON.stringify({
        provider: targetProvider,
        modelId: targetModelId,
        maxOutputTokens: tokenBudget,
        liveApproved,
      }),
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
    const data = (await resp.json()) as {
      provenance?: string;
      geminiKeyPresent?: boolean;
      claudeKeyPresent?: boolean;
      validatedModelId?: string;
      tokenBudget?: number;
    };
    const keyPresent = isClaude ? Boolean(data.claudeKeyPresent) : Boolean(data.geminiKeyPresent);
    const prov = data.provenance === 'LIVE' && liveApproved ? 'LIVE' : 'MOCK';
    return {
      ok: true,
      provenance: prov,
      latencyMs,
      validatedModelId: data.validatedModelId ?? targetModelId,
      tokenBudget: data.tokenBudget ?? tokenBudget,
      liveApproved,
      liveKeyPresent: keyPresent,
      detail: `Connected (${prov} · ${targetModelId} · budget ${tokenBudget} tok · ${latencyMs} ms)`,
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

interface CacheEntry {
  outcome: L4GenerationOutcome;
  storedAtMs: number;
}

const MAX_L4_CACHE_ENTRIES = 24;
const L4_CACHE_TTL_MS = 120_000;
const completedL4Cache = new Map<string, CacheEntry>();
const inFlightL4Requests = new Map<string, Promise<L4GenerationOutcome>>();

export function clearL4DeduplicationCache(): void {
  completedL4Cache.clear();
  inFlightL4Requests.clear();
}

export function computeL4RequestKey(
  request: L4ExpansionRequest,
  settings: AiExtensionSettings
): string {
  const fragIds = [request.seedPhrase, ...(request.companionPhrases ?? [])]
    .slice(0, 3)
    .map((f) => `${f.id}:${f.speech}`)
    .join('|');
  const modelId =
    settings.provider === 'CLAUDE_GATEWAY'
      ? settings.claudeModelId
      : settings.provider === 'GEMINI_GATEWAY'
        ? settings.geminiModelId
        : settings.provider;
  return [
    settings.provider,
    modelId,
    settings.liveApiApproved ? 'live-ok' : 'mock-only',
    clampTokenBudget(settings.maxOutputTokens),
    request.locale ?? 'en',
    request.mode ?? 'REPHRASE',
    request.explicitContext ?? settings.explicitContext,
    request.tone ?? settings.tone,
    request.mood ?? request.personality?.defaultMood ?? 'NEUTRAL',
    request.intensity ?? request.personality?.defaultIntensity ?? 'NORMAL',
    request.personality?.personaSummary ?? '',
    request.regenIndex ?? 0,
    fragIds,
  ].join('::');
}

/**
 * Orchestrates L4 generation across OFFLINE_TEMPLATES, MOCK_LOCAL, GEMINI_GATEWAY, and CLAUDE_GATEWAY
 * with bounded token budgets, request deduplication, cancellation (`AbortSignal`),
 * accurate OFFLINE / MOCK / LIVE provenance, and automatic offline fallback.
 */
export async function generateL4CandidatesWithFallback(params: {
  request: L4ExpansionRequest;
  settings: AiExtensionSettings;
  sessionToken?: string;
  offlineAdapter: OfflineStubLlmAdapter;
  mockProvider?: MockIntelligentL4Provider;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  bypassCache?: boolean;
}): Promise<L4GenerationOutcome> {
  const startedAt = performance.now();
  const locale = params.request.locale ?? 'en';
  const mode: L4Mode = params.request.mode ?? 'REPHRASE';
  const tokenBudget = clampTokenBudget(params.settings.maxOutputTokens);
  const fragments = [params.request.seedPhrase, ...(params.request.companionPhrases ?? [])].slice(
    0,
    3
  );
  const combinedSource = fragments.map((f) => f.speech).join(' ').slice(0, MAX_INPUT_CHARS);
  const inputChars = combinedSource.length;
  const estimatedPromptTokens = estimateTokenCount(combinedSource) + 48;

  const buildOfflineResult = (
    fallbackUsed: boolean,
    fallbackReason?: L4GenerationOutcome['fallbackReason'],
    noticeText?: string,
    cancelled = false
  ): L4GenerationOutcome => {
    const candidates = params.offlineAdapter.expandSeed(params.request);
    const outputChars = candidates.reduce((a, c) => a + c.speech.length, 0);
    return {
      candidates,
      providerUsed: 'OFFLINE_TEMPLATES',
      provenance: 'OFFLINE',
      modelId: 'offline-templates-v0.5.2',
      fallbackUsed,
      fallbackReason,
      cancelled: cancelled || undefined,
      latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
      usage: { inputChars, outputChars, estimatedPromptTokens, tokenBudget },
      notice:
        noticeText ??
        (locale === 'zh-Hans'
          ? `离线模板 · ${mode}`
          : `Offline · ${mode.toLowerCase()}`),
    };
  };

  if (params.signal?.aborted) {
    return buildOfflineResult(true, 'CANCELLED', 'Cancelled -> Offline', true);
  }

  if (params.settings.provider === 'OFFLINE_TEMPLATES') {
    return buildOfflineResult(false);
  }

  // Deduplication check (skipped only when caller sets bypassCache explicitly)
  const useCache = !params.bypassCache && !params.fetchImpl;
  const reqKey = computeL4RequestKey(params.request, params.settings);
  if (!params.bypassCache) {
    const cached = completedL4Cache.get(reqKey);
    if (cached && useCache && Date.now() - cached.storedAtMs <= L4_CACHE_TTL_MS) {
      return {
        ...cached.outcome,
        deduplicated: true,
        latencyMs: 0,
        notice: `${cached.outcome.notice} · DEDUP (0 ms)`,
      };
    }
    const existingInFlight = useCache ? inFlightL4Requests.get(reqKey) : undefined;
    if (existingInFlight) {
      const shared = await existingInFlight;
      if (params.signal?.aborted) {
        return buildOfflineResult(true, 'CANCELLED', 'Cancelled -> Offline', true);
      }
      return {
        ...shared,
        deduplicated: true,
        notice: `${shared.notice} · DEDUP`,
      };
    }
  }

  const executeGeneration = async (): Promise<L4GenerationOutcome> => {
    const timeoutMs = Math.max(300, Math.min(10000, params.settings.timeoutMs || 3500));
    const controller = new AbortController();
    let callerCancelled = false;
    const onCallerAbort = () => {
      callerCancelled = true;
      controller.abort();
    };
    params.signal?.addEventListener('abort', onCallerAbort, { once: true });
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
        const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
        return {
          candidates: cands,
          providerUsed: 'MOCK_LOCAL',
          provenance: 'MOCK',
          modelId: 'mock-local-v0.5.2',
          fallbackUsed: false,
          latencyMs,
          usage: { inputChars, outputChars, estimatedPromptTokens, tokenBudget },
          notice:
            locale === 'zh-Hans'
              ? `模拟生成 (MOCK · ${latencyMs} ms) · ${cands.length} 项`
              : `MOCK · ${mode.toLowerCase()} (${cands.length} · ${latencyMs} ms)`,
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
      const mood = params.request.mood ?? params.request.personality?.defaultMood ?? 'NEUTRAL';
      const intensity =
        params.request.intensity ?? params.request.personality?.defaultIntensity ?? 'NORMAL';

      const resp = await fetchFn(params.settings.gatewayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-MT-Request-Key': reqKey.slice(0, 120),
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
          mood,
          intensity,
          personaSummary: (params.request.personality?.personaSummary ?? '').slice(0, 80),
          maxOutputTokens: tokenBudget,
          liveApproved: Boolean(params.settings.liveApiApproved),
          regenIndex: params.request.regenIndex ?? 0,
          fragments: fragments.map((f) => ({
            id: f.id,
            label: f.label,
            speech: f.speech.slice(0, 200),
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
        deduplicated?: boolean;
        usage?: Partial<L4UsageStats>;
        candidates?: Array<{ id?: string; label?: string; speech?: string; icon?: IconId }>;
      };

      // Honest provenance: only mark LIVE if gateway verified a live upstream completion AND liveApiApproved!
      const actualProvenance: L4Provenance =
        (body.provenance === 'LIVE' || body.mode === 'live') &&
        Boolean(params.settings.liveApiApproved)
          ? 'LIVE'
          : 'MOCK';
      const reportedModelId = body.modelId || requestedModelId;

      const { valid } = validateAndSanitizeL4Candidates({
        rawCandidates: Array.isArray(body.candidates) ? body.candidates : [],
        seedPhrase: params.request.seedPhrase,
        companionPhrases: params.request.companionPhrases,
        locale,
        sourceAdapterId: `${providerSlug}-gateway-${actualProvenance.toLowerCase()}`,
        isOfflineStub: false,
        provenance: actualProvenance,
        mood: mood !== 'NEUTRAL' ? mood : undefined,
        intensity: mood !== 'NEUTRAL' ? intensity : undefined,
        allowPaceHedgeOnUrgent:
          (params.request.tone ?? params.settings.tone) === 'PATIENT_PACE',
      });

      if (valid.length === 0) {
        return buildOfflineResult(
          true,
          'SAFETY_VALIDATION_REJECTED',
          'Candidate safety filter -> Offline'
        );
      }

      const outputChars = valid.reduce((a, c) => a + c.speech.length, 0);
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      return {
        candidates: valid,
        providerUsed: params.settings.provider,
        provenance: actualProvenance,
        modelId: reportedModelId,
        fallbackUsed: false,
        deduplicated: body.deduplicated || undefined,
        latencyMs,
        usage: {
          inputChars: body.usage?.inputChars ?? inputChars,
          outputChars: body.usage?.outputChars ?? outputChars,
          estimatedPromptTokens,
          tokenBudget,
          promptTokens: body.usage?.promptTokens,
          completionTokens: body.usage?.completionTokens,
        },
        notice: `${actualProvenance} · ${reportedModelId} (${valid.length} · ${latencyMs} ms)`,
      };
    } catch (err) {
      if (callerCancelled || params.signal?.aborted) {
        return buildOfflineResult(true, 'CANCELLED', 'Cancelled -> Offline', true);
      }
      const isAbort =
        err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
      return buildOfflineResult(
        true,
        isAbort ? 'TIMEOUT' : 'GATEWAY_ERROR',
        isAbort ? 'Gateway timeout -> Offline' : 'Gateway unreachable -> Offline'
      );
    } finally {
      clearTimeout(timeoutHandle);
      params.signal?.removeEventListener('abort', onCallerAbort);
    }
  };

  const runPromise = executeGeneration();
  if (useCache) {
    inFlightL4Requests.set(reqKey, runPromise);
  }
  try {
    const outcome = await runPromise;
    if (useCache && !outcome.fallbackUsed && !outcome.cancelled) {
      if (completedL4Cache.size >= MAX_L4_CACHE_ENTRIES) {
        const oldestKey = completedL4Cache.keys().next().value;
        if (oldestKey) completedL4Cache.delete(oldestKey);
      }
      completedL4Cache.set(reqKey, { outcome, storedAtMs: Date.now() });
    }
    return outcome;
  } finally {
    if (useCache) {
      inFlightL4Requests.delete(reqKey);
    }
  }
}
