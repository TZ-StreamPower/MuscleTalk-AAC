import { localizeL4Template } from './i18n';
import { L3Phrase, L4Candidate, L4StubTemplate, LocaleCode } from './types';

export interface L4ExpansionRequest {
  seedPhrase: L3Phrase;
  locale?: LocaleCode;
  recentUtterances: string[];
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

export class OfflineStubLlmAdapter implements LlmExpansionAdapter {
  public readonly adapterId = 'offline-template-stub-v0.3';
  public readonly isLiveLlm = false;

  private readonly templates: L4StubTemplate[];

  constructor(templates: L4StubTemplate[]) {
    this.templates = templates;
  }

  expandSeed(request: L4ExpansionRequest): L4Candidate[] {
    const locale = request.locale ?? 'en';
    const base = request.seedPhrase.speech.trim();

    return this.templates.map((rawTpl) => {
      const tpl = localizeL4Template(rawTpl, locale);
      let composed = base;
      if (tpl.prefix) {
        composed = `${tpl.prefix}${lowerFirstForLatin(base, locale)}`;
      } else if (tpl.suffix) {
        composed = `${base}${tpl.suffix}`;
      }
      return {
        id: `${request.seedPhrase.id}-${tpl.id}`,
        label: tpl.label,
        speech: composed,
        icon: tpl.icon,
        sourceAdapterId: this.adapterId,
        isOfflineStub: true,
      };
    });
  }
}
