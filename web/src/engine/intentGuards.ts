import { LocaleCode } from './types';

/**
 * Deterministic, offline intent-preservation guards shared by L4 candidate validation and
 * Expressive Voice wording. They protect negation / refusal, numbers and content anchors so
 * that no generated or styled wording can silently change what the user chose to say.
 */

const BENIGN_COURTESY_HEDGES =
  /\b(if you (do not|don't) mind|no rush|no hurry|no problem at all)\b|不用着急|不着急|如果不介意/gi;
const EN_NEGATION =
  /\b(no|not|never|nothing|none|neither|nor|cannot|refuse|refuses|refused|decline|declined|reject|rejected|disagree)\b|n't/gi;
const ZH_NEGATION = /不|没|别|无|勿|拒绝|否|未/g;
const AFFIRMATIVE_CONSENT =
  /\b(yes\b|definitely|go right ahead|sounds right|i agree|works well for me)\b|是的|非常确定|我同意|好主意|没问题/i;
const EXPLICIT_REFUSAL =
  /\b(no\b|no thank|rather not|i refuse|decline|do not|don't|stop)\b|不要|不想|拒绝|不行|停下|算了/i;
const THIRD_PERSON_PATRONIZING =
  /\b(the patient|the user wants|he wants|she wants)\b|患者想要|病人想要|使用者想要/i;
const URGENT_INTENT =
  /\b(right now|immediately|urgent|urgently|emergency|as soon as possible|cannot breathe|can't breathe|choking|bleeding|severe pain|having pain|dizzy|short of breath)\b|疼痛|剧痛|头晕|马上|立刻|紧急|呼吸困难|喘不上气|气短|流血/i;
const URGENCY_DOWNGRADE_HEDGE =
  /\b(no rush|no hurry|take your time|it can wait|not urgent|whenever you get around|some other day)\b|不用着急|不着急|不急|改天再|以后再说|晚点也没关系/i;

export function countNegations(text: string): number {
  const cleaned = text.replace(BENIGN_COURTESY_HEDGES, ' ');
  const en = cleaned.match(EN_NEGATION)?.length ?? 0;
  const zh = cleaned.match(ZH_NEGATION)?.length ?? 0;
  return en + zh;
}

export function hasAffirmativeConsent(text: string): boolean {
  return AFFIRMATIVE_CONSENT.test(text);
}

export function hasExplicitRefusal(text: string): boolean {
  const cleaned = text.replace(BENIGN_COURTESY_HEDGES, ' ');
  return EXPLICIT_REFUSAL.test(cleaned);
}

export function hasUrgentIntent(text: string): boolean {
  return URGENT_INTENT.test(text);
}

export function downgradesUrgency(sourceText: string, candidateText: string): boolean {
  if (!hasUrgentIntent(sourceText)) return false;
  if (URGENCY_DOWNGRADE_HEDGE.test(sourceText)) return false;
  return URGENCY_DOWNGRADE_HEDGE.test(candidateText);
}

export function violatesFirstPersonAutonomy(text: string): boolean {
  return THIRD_PERSON_PATRONIZING.test(text);
}

export function extractDigits(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

function isCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

export function stripTerminalPunct(s: string): string {
  return s.trim().replace(/[.!?。！？]+$/g, '');
}

export function lowerFirstLatin(sentence: string): string {
  if (!sentence) return '';
  if (isCjk(sentence)) return sentence;
  if (/^I($|[ ']|\b)/.test(sentence)) return sentence;
  return sentence.charAt(0).toLowerCase() + sentence.slice(1);
}

/** Light naturalness polish: spacing, duplicate "please", capitalisation, terminal punctuation. */
export function polishText(raw: string, locale: LocaleCode): string {
  let s = raw.replace(/\s{2,}/g, ' ').trim();
  if (!s) return s;
  if (locale === 'zh-Hans' || isCjk(s)) {
    s = s
      .replace(/\s+([，。！？：；])/g, '$1')
      .replace(/([，。！？：；])\s+/g, '$1')
      .replace(/，([。！？])/g, '$1')
      .replace(/([。！？])[。！？]+/g, '$1');
    if (!/[。！？]$/.test(s)) s += '。';
    return s;
  }
  s = s
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/\b(please)([\s,\-]+)please\b/gi, '$1')
    .replace(/([.!?])\s*([.!?])+/g, '$1')
    .replace(/\s+-\s+(?=[.!?]|$)/g, '');
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

function contentTokens(text: string): string[] {
  if (isCjk(text)) {
    const chars = text.replace(/[^\u4e00-\u9fff]/g, '');
    const grams: string[] = [];
    for (let i = 0; i + 1 < chars.length; i++) grams.push(chars.slice(i, i + 2));
    return grams;
  }
  return (text.toLowerCase().match(/[a-z']{4,}/g) ?? []).filter(
    (w) => !['please', 'could', 'would', 'right', 'this', 'that', 'with', 'have', 'your'].includes(w)
  );
}

/** Share of the source's content anchors that survive in the candidate (0..1). */
export function anchorRecall(sourceText: string, candidateText: string): number {
  const src = contentTokens(sourceText);
  if (src.length < 2) return 1;
  const cand = new Set(contentTokens(candidateText));
  const kept = src.filter((t) => cand.has(t)).length;
  return kept / src.length;
}

export type IntentViolation =
  | 'NEGATION_CHANGED'
  | 'POLARITY_FLIPPED'
  | 'URGENCY_DOWNGRADED'
  | 'AUTONOMY_VIOLATION'
  | 'INVENTED_NUMBER'
  | 'LOW_ANCHOR_RECALL'
  | 'SOURCE_NOT_PRESERVED';

export function checkIntentPreserved(params: {
  sourceText: string;
  candidateText: string;
  minAnchorRecall?: number;
  requireVerbatim?: boolean;
  allowPaceHedgeOnUrgent?: boolean;
}): { ok: true } | { ok: false; violation: IntentViolation } {
  if (violatesFirstPersonAutonomy(params.candidateText)) {
    return { ok: false, violation: 'AUTONOMY_VIOLATION' };
  }
  const srcAff = hasAffirmativeConsent(params.sourceText);
  const srcRef = hasExplicitRefusal(params.sourceText);
  if (srcAff && !srcRef && hasExplicitRefusal(params.candidateText)) {
    return { ok: false, violation: 'POLARITY_FLIPPED' };
  }
  if (srcRef && !srcAff && hasAffirmativeConsent(params.candidateText)) {
    return { ok: false, violation: 'POLARITY_FLIPPED' };
  }
  if (
    !params.allowPaceHedgeOnUrgent &&
    downgradesUrgency(params.sourceText, params.candidateText)
  ) {
    return { ok: false, violation: 'URGENCY_DOWNGRADED' };
  }
  if (countNegations(params.sourceText) !== countNegations(params.candidateText)) {
    return { ok: false, violation: 'NEGATION_CHANGED' };
  }
  const srcDigits = extractDigits(params.sourceText);
  if (extractDigits(params.candidateText).some((d) => !srcDigits.includes(d))) {
    return { ok: false, violation: 'INVENTED_NUMBER' };
  }
  if (params.requireVerbatim) {
    const core = stripTerminalPunct(lowerFirstLatin(params.sourceText)).toLowerCase();
    if (!params.candidateText.toLowerCase().includes(core)) {
      return { ok: false, violation: 'SOURCE_NOT_PRESERVED' };
    }
  }
  if (anchorRecall(params.sourceText, params.candidateText) < (params.minAnchorRecall ?? 0.5)) {
    return { ok: false, violation: 'LOW_ANCHOR_RECALL' };
  }
  return { ok: true };
}
