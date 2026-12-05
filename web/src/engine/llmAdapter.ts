import { L3Phrase, L4Candidate, L4StubTemplate } from './types';

export interface L4ExpansionRequest {
  seedPhrase: L3Phrase;
  recentUtterances: string[];
}

/**
 * Reserved adapter interface for future L4 extended expression generation
 * (e.g., local on-device SLM or clinician-approved assisted phrasing).
 * No live LLM or external network API is invoked in v0.2.0.
 */
export interface LlmExpansionAdapter {
  readonly adapterId: string;
  readonly isLiveLlm: boolean;
  expandSeed(request: L4ExpansionRequest): L4Candidate[];
}

function lowerFirst(sentence: string): string {
  if (!sentence) return '';
  if (sentence.startsWith('I ') || sentence.startsWith("I'")) {
    return sentence;
  }
  return sentence.charAt(0).toLowerCase() + sentence.slice(1);
}

export class OfflineStubLlmAdapter implements LlmExpansionAdapter {
  public readonly adapterId = 'offline-template-stub-v0.2';
  public readonly isLiveLlm = false;

  private readonly templates: L4StubTemplate[];

  constructor(templates: L4StubTemplate[]) {
    this.templates = templates;
  }

  expandSeed(request: L4ExpansionRequest): L4Candidate[] {
    const base = request.seedPhrase.speech.trim();
    return this.templates.map((tpl) => {
      let composed = base;
      if (tpl.prefix) {
        composed = `${tpl.prefix}${lowerFirst(base)}`;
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
