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
  LocaleCode,
  MoodPreset,
  VoiceIntensity,
  VoiceMood,
  VoicePersonality,
  VoiceProsody,
} from './types';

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
    defaultMood: 'NEUTRAL',
    defaultIntensity: 'NORMAL',
    favouriteMoods: ['NEUTRAL', 'WARM', 'POLITE', 'ASSERTIVE'],
    pitchOffsetSt: 0,
    rateScale: 1.0,
    volume: 0.9,
    resetMoodAfterSpeech: true,
    presets: basePresets,
  };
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

  return {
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
export function applyExpressiveVoice(params: {
  baseSpeech: string;
  locale: LocaleCode;
  mood: VoiceMood;
  intensity: VoiceIntensity;
  personality?: VoicePersonality;
  baseRate?: number;
  basePitch?: number;
}): {
  speech: string;
  prosody: VoiceProsody;
  wordingChanged: boolean;
  safetyHeldVerbatim: boolean;
  notice: string | null;
} {
  const base = params.baseSpeech.trim();
  const locKey: 'en' | 'zh-Hans' = params.locale === 'zh-Hans' ? 'zh-Hans' : 'en';
  const prosody = computeBoundedProsody({
    personality: params.personality,
    mood: params.mood,
    intensity: params.intensity,
    baseRate: params.baseRate,
    basePitch: params.basePitch,
  });

  if (params.mood === 'NEUTRAL' || !base) {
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

  const ruleTable = (rawPresets.wording as Record<string, any>)[locKey]?.[params.mood]?.[
    params.intensity
  ] as { prefix?: string; suffix?: string } | undefined;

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
