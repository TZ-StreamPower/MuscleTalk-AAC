import rawPresets from '@shared/voice-presets.json';
import {
  checkIntentPreserved,
  countNegations,
  hasExplicitRefusal,
  lowerFirstLatin,
  polishText,
  stripTerminalPunct,
} from './intentGuards';
import {
  KokoroVoiceId,
  LocaleCode,
  MoodPreset,
  VoiceIntensity,
  VoiceMood,
  VoicePersonality,
  VoiceProsody,
} from './types';

export const ALL_KOKORO_VOICES: KokoroVoiceId[] = [
  'willow',
  'atlas',
  'reed',
  'nova',
];

export const KOKORO_VOICE_LABELS: Record<
  KokoroVoiceId,
  { en: string; zh: string }
> = {
  willow: { en: 'Willow', zh: 'Willow · 温润' },
  atlas: { en: 'Atlas', zh: 'Atlas · 沉稳' },
  reed: { en: 'Reed', zh: 'Reed · 清晰' },
  nova: { en: 'Nova', zh: 'Nova · 明朗' },
};

export const ALL_VOICE_MOODS: VoiceMood[] = [
  'NEUTRAL',
  'WARM',
  'POLITE',
  'REQUESTING',
  'ASSERTIVE',
  'EMPHATIC',
  'REFUSAL',
  'CHEERFUL',
];

export const ALL_VOICE_INTENSITIES: VoiceIntensity[] = [
  'SOFT',
  'NORMAL',
  'STRONG',
];

export const MOOD_LABELS: Record<VoiceMood, { en: string; zh: string }> = {
  NEUTRAL: { en: 'Neutral', zh: '平和默认' },
  WARM: { en: 'Warm', zh: '温暖亲切' },
  POLITE: { en: 'Polite', zh: '礼貌客气' },
  REQUESTING: { en: 'Requesting', zh: '请求协助' },
  ASSERTIVE: { en: 'Assertive', zh: '坚定清晰' },
  EMPHATIC: { en: 'Emphatic', zh: '重点强调' },
  REFUSAL: { en: 'Refusal', zh: '明确婉拒' },
  CHEERFUL: { en: 'Cheerful', zh: '轻松愉快' },
};

export const INTENSITY_LABELS: Record<VoiceIntensity, { en: string; zh: string }> = {
  SOFT: { en: 'Soft', zh: '轻柔' },
  NORMAL: { en: 'Normal', zh: '标准' },
  STRONG: { en: 'Strong', zh: '加强' },
};

const DISTRESS_OR_CLINICAL_URGENT =
  /\b(pain|hurt|ache|dizzy|nauseous|drowsy|breath|bleeding|choking|emergency)\b|疼|痛|难受|头晕|恶心|呼吸|流血|紧急/i;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function createDefaultVoicePersonality(): VoicePersonality {
  const basePresets = structuredClone(rawPresets.presets) as Record<
    VoiceMood,
    MoodPreset
  >;
  return {
    voiceId: 'willow',
    enVoiceId: 'willow',
    zhVoiceId: 'willow',
    defaultMood: 'NEUTRAL',
    defaultIntensity: 'NORMAL',
    favouriteMoods: ['NEUTRAL', 'WARM', 'POLITE', 'ASSERTIVE'],
    pitchOffsetSt: 0,
    rateScale: 1.0,
    volume: 0.9,
    resetMoodAfterSpeech: true,
    personaSummary: '',
    presets: basePresets,
  };
}

export function isKokoroVoiceId(val: unknown): val is KokoroVoiceId {
  return ALL_KOKORO_VOICES.includes(val as KokoroVoiceId);
}

export function resolveProfileVoiceId(
  personality: Partial<VoicePersonality> | undefined,
  locale?: LocaleCode
): KokoroVoiceId {
  const base = isKokoroVoiceId(personality?.voiceId)
    ? personality.voiceId
    : 'willow';
  if (locale === 'zh-Hans') {
    return isKokoroVoiceId(personality?.zhVoiceId)
      ? personality.zhVoiceId
      : base;
  }
  return isKokoroVoiceId(personality?.enVoiceId)
    ? personality.enVoiceId
    : base;
}

export function normalizeVoicePersonality(
  partial?: Partial<VoicePersonality>
): VoicePersonality {
  const def = createDefaultVoicePersonality();
  if (!partial) return def;
  const presets: Record<VoiceMood, MoodPreset> = { ...def.presets };
  if (partial.presets) {
    for (const m of ALL_VOICE_MOODS) {
      if (partial.presets[m]) {
        presets[m] = {
          pitchSt: clamp(Number(partial.presets[m].pitchSt ?? 0), -4, 4),
          rate: clamp(Number(partial.presets[m].rate ?? 0), -0.4, 0.4),
          volumeFactor: clamp(Number(partial.presets[m].volumeFactor ?? 1), 0.4, 1.0),
        };
      }
    }
  }
  const favs = Array.isArray(partial.favouriteMoods)
    ? partial.favouriteMoods.filter((m): m is VoiceMood => ALL_VOICE_MOODS.includes(m))
    : def.favouriteMoods;
  const rawSummary = typeof partial.personaSummary === 'string' ? partial.personaSummary.trim().slice(0, 80) : '';
  const voiceId = isKokoroVoiceId(partial.voiceId) ? partial.voiceId : def.voiceId!;
  const enVoiceId = isKokoroVoiceId(partial.enVoiceId) ? partial.enVoiceId : voiceId;
  const zhVoiceId = isKokoroVoiceId(partial.zhVoiceId) ? partial.zhVoiceId : voiceId;

  return {
    voiceId,
    enVoiceId,
    zhVoiceId,
    defaultMood: ALL_VOICE_MOODS.includes(partial.defaultMood as VoiceMood)
      ? (partial.defaultMood as VoiceMood)
      : def.defaultMood,
    defaultIntensity: ALL_VOICE_INTENSITIES.includes(
      partial.defaultIntensity as VoiceIntensity
    )
      ? (partial.defaultIntensity as VoiceIntensity)
      : def.defaultIntensity,
    favouriteMoods: favs.length > 0 ? favs : def.favouriteMoods,
    pitchOffsetSt: clamp(Number(partial.pitchOffsetSt ?? 0), -3, 3),
    rateScale: clamp(Number(partial.rateScale ?? 1.0), 0.7, 1.3),
    volume: clamp(Number(partial.volume ?? 0.9), 0.3, 1.0),
    resetMoodAfterSpeech:
      typeof partial.resetMoodAfterSpeech === 'boolean'
        ? partial.resetMoodAfterSpeech
        : true,
    personaSummary: rawSummary,
    presets,
  };
}

/**
 * Computes bounded browser TTS / SAPI prosody parameters from profile personality,
 * selected mood preset, and vocal intensity (`SOFT` / `NORMAL` / `STRONG`).
 */
export function computeBoundedProsody(params: {
  personality?: VoicePersonality;
  mood: VoiceMood;
  intensity: VoiceIntensity;
  baseRate?: number;
  basePitch?: number;
}): VoiceProsody {
  const pers = normalizeVoicePersonality(params.personality);
  const preset = pers.presets[params.mood] ?? pers.presets.NEUTRAL;
  const scale =
    (rawPresets.intensityScale as Record<VoiceIntensity, { expr: number; volume: number }>)[
      params.intensity
    ] ?? { expr: 1.0, volume: 1.0 };

  const totalSemitones = clamp(
    pers.pitchOffsetSt + preset.pitchSt * scale.expr,
    -6,
    6
  );
  // Semitone to Web Speech pitch multiplier (~2^(st/12)), clamped to safe natural bounds
  const pitch = Number(
    clamp((params.basePitch ?? 1.0) * Math.pow(2, totalSemitones / 12), 0.65, 1.45).toFixed(2)
  );
  const rate = Number(
    clamp(
      (params.baseRate ?? 0.95) * pers.rateScale + preset.rate * scale.expr,
      0.65,
      1.35
    ).toFixed(2)
  );
  const volume = Number(
    clamp(pers.volume * preset.volumeFactor * scale.volume, 0.3, 1.0).toFixed(2)
  );

  return { pitch, rate, volume };
}

/**
 * Applies optional expressive mood & intensity while strictly separating:
 *   1) Communicative intent (`baseSpeech` — never rewritten or inverted)
 *   2) Wording style (light prefix/suffix framing only when semantically compatible)
 *   3) Vocal intensity & prosody (`SOFT` / `NORMAL` / `STRONG`)
 *
 * Hard Safety Guarantees:
 * - Agreement/affirmative phrases NEVER receive refusal framing (`REFUSAL` applies firm prosody only).
 * - Refusal or pain/distress phrases NEVER receive cheerful/celebratory suffixes.
 * - Any candidate failing `checkIntentPreserved` falls back immediately to verbatim `baseSpeech`.
 */
const REGEN_ALT_RULES: Record<
  'en' | 'zh-Hans',
  Record<VoiceMood, Array<{ prefix?: string; suffix?: string }>>
> = {
  en: {
    NEUTRAL: [
      {},
      { prefix: 'Just to share clearly - ' },
      { suffix: ' Please let me know.' },
    ],
    WARM: [
      { suffix: ' Thank you.' },
      { prefix: 'I appreciate your patience - ' },
      { suffix: ' I really appreciate your help.' },
    ],
    POLITE: [
      { prefix: 'Excuse me, when you can - ' },
      { prefix: 'Pardon me - ' },
      { prefix: 'May I share this politely - ' },
    ],
    REQUESTING: [
      { suffix: ' Could you help me with this, please?' },
      { prefix: 'Could I ask for a hand - ' },
      { suffix: ' Please assist me with this.' },
    ],
    ASSERTIVE: [
      { prefix: 'I want to be clear - ' },
      { prefix: 'Let me state clearly - ' },
      { suffix: ' I mean this clearly.' },
    ],
    EMPHATIC: [
      { suffix: ' This is important.' },
      { prefix: 'Please hear me clearly - ' },
      { suffix: ' Please pay close attention to this.' },
    ],
    REFUSAL: [
      { prefix: 'I want to be clear - ' },
      { prefix: 'My answer is firm - ' },
      { suffix: ' Please respect my choice.' },
    ],
    CHEERFUL: [
      { suffix: ' Thanks!' },
      { prefix: 'Glad to say - ' },
      { suffix: ' That feels really good!' },
    ],
  },
  'zh-Hans': {
    NEUTRAL: [
      {},
      { prefix: '我想清楚表达：' },
      { suffix: '，请知悉。' },
    ],
    WARM: [
      { suffix: '，谢谢。' },
      { prefix: '感谢您的耐心，' },
      { suffix: '，非常感谢您的照顾。' },
    ],
    POLITE: [
      { prefix: '麻烦您，' },
      { prefix: '不好意思打扰一下，' },
      { prefix: '劳烦您听我说：' },
    ],
    REQUESTING: [
      { suffix: '，能请你帮我一下吗？' },
      { prefix: '想请您帮个忙：' },
      { suffix: '，拜托您协助我处理。' },
    ],
    ASSERTIVE: [
      { prefix: '我想说清楚：' },
      { prefix: '请允许我明确说明：' },
      { suffix: '，这是我的明确意愿。' },
    ],
    EMPHATIC: [
      { suffix: '，这对我很重要。' },
      { prefix: '请务必留意：' },
      { suffix: '，请认真对待这件事。' },
    ],
    REFUSAL: [
      { prefix: '我想明确表示：' },
      { prefix: '我的决定很明确：' },
      { suffix: '，请尊重我的意愿。' },
    ],
    CHEERFUL: [
      { suffix: '，谢谢！' },
      { prefix: '很高兴跟您说：' },
      { suffix: '，感觉真不错！' },
    ],
  },
};

export function applyExpressiveVoice(params: {
  baseSpeech: string;
  locale: LocaleCode;
  mood: VoiceMood;
  intensity: VoiceIntensity;
  personality?: VoicePersonality;
  baseRate?: number;
  basePitch?: number;
  alreadyStyledFor?: { mood: VoiceMood; intensity: VoiceIntensity };
  variantIndex?: number;
}): {
  speech: string;
  prosody: VoiceProsody;
  wordingChanged: boolean;
  safetyHeldVerbatim: boolean;
  notice: string | null;
} {
  const base = params.baseSpeech.trim();
  const locKey: 'en' | 'zh-Hans' = params.locale === 'zh-Hans' ? 'zh-Hans' : 'en';
  const variantIdx = Math.max(0, Math.floor(params.variantIndex ?? 0));
  const prosody = computeBoundedProsody({
    personality: params.personality,
    mood: params.mood,
    intensity: params.intensity,
    baseRate: params.baseRate,
    basePitch: params.basePitch,
  });

  if (!base) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: false,
      notice: null,
    };
  }

  // Prevent redundant double-wrapping when L4 candidate was already generated for this exact mood & intensity
  if (
    variantIdx === 0 &&
    params.alreadyStyledFor &&
    params.alreadyStyledFor.mood === params.mood &&
    params.alreadyStyledFor.intensity === params.intensity
  ) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: false,
      notice: null,
    };
  }

  if (params.mood === 'NEUTRAL' && variantIdx === 0) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: false,
      notice: null,
    };
  }

  const baseHasRefusal = hasExplicitRefusal(base) || countNegations(base) > 0;
  const baseHasDistress = DISTRESS_OR_CLINICAL_URGENT.test(base);

  // Guard 1: Never apply REFUSAL wording to an affirmative / non-refusal statement!
  if (params.mood === 'REFUSAL' && !baseHasRefusal) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: true,
      notice:
        locKey === 'zh-Hans'
          ? '已保持原句用词（不改变肯定/中性意图，仅调整语音语气）'
          : 'Wording kept verbatim to preserve non-refusal intent (prosody applied)',
    };
  }

  // Guard 2: Never append CHEERFUL / celebratory suffixes to a refusal or pain/symptom report!
  if (
    (params.mood === 'CHEERFUL' || params.mood === 'WARM') &&
    (baseHasRefusal || baseHasDistress)
  ) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: true,
      notice:
        locKey === 'zh-Hans'
          ? '已保持原句用词（保护拒绝或不适表达不被弱化）'
          : 'Wording kept verbatim to preserve refusal/symptom clarity',
    };
  }

  let ruleTable: { prefix?: string; suffix?: string } | undefined;
  if (variantIdx > 0) {
    const alts = REGEN_ALT_RULES[locKey][params.mood];
    ruleTable = alts[variantIdx % alts.length];
  } else {
    ruleTable = (rawPresets.wording as Record<string, any>)[locKey]?.[params.mood]?.[
      params.intensity
    ] as { prefix?: string; suffix?: string } | undefined;
  }

  if (!ruleTable || (!ruleTable.prefix && !ruleTable.suffix)) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: false,
      notice: null,
    };
  }

  let candidate = base;
  if (ruleTable.prefix) {
    candidate =
      locKey === 'zh-Hans'
        ? `${ruleTable.prefix}${base}`
        : `${ruleTable.prefix}${lowerFirstLatin(base)}`;
  }
  if (ruleTable.suffix) {
    // Avoid appending a question suffix onto a sentence that is already a question
    const isAlreadyQuestion = /[?？]$/.test(base);
    if (!(isAlreadyQuestion && /[?？]$/.test(ruleTable.suffix.trim()))) {
      candidate =
        locKey === 'zh-Hans'
          ? `${stripTerminalPunct(candidate)}${ruleTable.suffix}`
          : `${stripTerminalPunct(candidate)}.${ruleTable.suffix}`;
    }
  }

  const polished = polishText(candidate, params.locale);
  const guard = checkIntentPreserved({
    sourceText: base,
    candidateText: polished,
    requireVerbatim: true,
  });

  if (!guard.ok) {
    return {
      speech: base,
      prosody,
      wordingChanged: false,
      safetyHeldVerbatim: true,
      notice: 'Intent guard kept original wording verbatim',
    };
  }

  return {
    speech: polished,
    prosody,
    wordingChanged: polished !== base,
    safetyHeldVerbatim: false,
    notice: null,
  };
}
