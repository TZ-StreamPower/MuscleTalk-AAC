import rawRegistry from '@shared/locales/registry.json';
import rawUiStrings from '@shared/locales/ui-strings.json';
import rawVocabPacks from '@shared/locales/vocab-translations.json';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  L4StubTemplate,
  LocaleCode,
} from './types';

export interface LanguageDescriptor {
  code: LocaleCode;
  nativeName: string;
  englishName: string;
  dir: 'ltr' | 'rtl';
  script: string;
  tier: 'COMPLETE' | 'EXTENDED_CORE' | 'EXTENSIBLE_SLOT';
  webUiSupport: string;
  webVocabSupport: string;
  webVoiceBcp47: string;
  cores3Font: string;
  cores3Support: string;
  notes: string;
}

export const LANGUAGE_REGISTRY: LanguageDescriptor[] =
  rawRegistry.languages as LanguageDescriptor[];

export const DEVICE_SUPPORTED_LOCALES: LocaleCode[] = [
  'en',
  'zh-Hans',
  'es',
  'fr',
  'de',
  'pt',
];

type UiDict = Record<string, string>;
const UI_STRINGS = rawUiStrings as Record<string, UiDict>;

interface VocabPack {
  l1?: Record<string, { label: string; shortLabel: string; subtitle: string }>;
  l2?: Record<string, { label: string; shortLabel: string; subtitle?: string }>;
  phrases?: Record<string, { label: string; speech: string }>;
  l4?: Record<string, { label: string; prefix?: string; suffix?: string }>;
}

const VOCAB_PACKS = rawVocabPacks as unknown as Record<string, VocabPack>;

export function getLanguageDescriptor(code: LocaleCode): LanguageDescriptor {
  return (
    LANGUAGE_REGISTRY.find((l) => l.code === code) ?? LANGUAGE_REGISTRY[0]
  );
}

export function tUi(key: string, locale: LocaleCode): string {
  return UI_STRINGS[locale]?.[key] ?? UI_STRINGS.en[key] ?? key;
}

export function localizeL1(cat: L1Category, locale: LocaleCode): L1Category {
  if (locale === 'en') return cat;
  const tr = VOCAB_PACKS[locale]?.l1?.[cat.id];
  if (!tr) return cat;
  return {
    ...cat,
    label: tr.label,
    shortLabel: tr.shortLabel,
    subtitle: tr.subtitle,
  };
}

export function localizeL2(sub: L2Subcategory, locale: LocaleCode): L2Subcategory {
  if (locale === 'en') return sub;
  const tr = VOCAB_PACKS[locale]?.l2?.[sub.id];
  if (!tr) return sub;
  return {
    ...sub,
    label: tr.label,
    shortLabel: tr.shortLabel,
    subtitle: tr.subtitle ?? sub.subtitle,
  };
}

export function localizeFollowUp(
  item: FollowUpItem,
  locale: LocaleCode
): FollowUpItem {
  if (locale === 'en') return item;
  const tr = VOCAB_PACKS[locale]?.phrases?.[item.id];
  if (!tr) return item;
  return {
    ...item,
    label: tr.label,
    speech: tr.speech,
  };
}

export function localizePhrase(phrase: L3Phrase, locale: LocaleCode): L3Phrase {
  const inlineTr = phrase.translations?.[locale];
  const packTr = locale === 'en' ? undefined : VOCAB_PACKS[locale]?.phrases?.[phrase.id];
  const tr = inlineTr ?? packTr;

  return {
    ...phrase,
    label: tr ? tr.label : phrase.label,
    speech: tr ? tr.speech : phrase.speech,
    followUps: phrase.followUps.map((fu) => localizeFollowUp(fu, locale)),
  };
}

export function localizeL4Template(
  tpl: L4StubTemplate,
  locale: LocaleCode
): L4StubTemplate {
  if (locale === 'en') return tpl;
  const tr = VOCAB_PACKS[locale]?.l4?.[tpl.id];
  if (!tr) return tpl;
  return {
    ...tpl,
    label: tr.label,
    prefix: tr.prefix,
    suffix: tr.suffix,
  };
}

export function computeVocabCoveragePct(
  phrases: L3Phrase[],
  locale: LocaleCode
): number {
  if (locale === 'en') return 100;
  if (phrases.length === 0) return 0;
  const pack = VOCAB_PACKS[locale]?.phrases ?? {};
  let translatedCount = 0;
  for (const ph of phrases) {
    if (ph.translations?.[locale] || pack[ph.id]) {
      translatedCount++;
    }
  }
  return Math.round((translatedCount / phrases.length) * 100);
}
