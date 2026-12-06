import { getLanguageDescriptor } from './i18n';
import { LocaleCode } from './types';

let sharedAudioCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Restrained iPod-inspired precision click-wheel & tactile selection earcons.
 */
export function playEarcon(
  kind: 'NEXT' | 'PREVIOUS' | 'SELECT' | 'CONFIRM' | 'REJECT' | 'UNDO'
): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const now = ctx.currentTime;
    const isTick = kind === 'NEXT' || kind === 'PREVIOUS';
    osc.type = isTick ? 'triangle' : 'sine';

    const freqMap: Record<typeof kind, number> = {
      NEXT: 1080,
      PREVIOUS: 960,
      SELECT: 720,
      CONFIRM: 880,
      REJECT: 230,
      UNDO: 420,
    };

    const durationSec = isTick ? 0.022 : 0.065;
    osc.frequency.setValueAtTime(freqMap[kind], now);
    gain.gain.setValueAtTime(isTick ? 0.035 : 0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.005);
  } catch {
    // Ignore autoplay blocks
  }
}

export function cancelSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }
}

export function speakUtterance(
  text: string,
  options: {
    rate?: number;
    pitch?: number;
    volume?: number;
    voiceURI?: string;
    voiceLocale?: LocaleCode;
  } = {}
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const desc = getLanguageDescriptor(options.voiceLocale ?? 'en');
    utter.rate = Math.min(1.35, Math.max(0.65, options.rate ?? 0.94));
    utter.pitch = Math.min(1.45, Math.max(0.65, options.pitch ?? 1.0));
    utter.volume = Math.min(1.0, Math.max(0.3, options.volume ?? 0.95));
    utter.lang = desc.webVoiceBcp47;

    const voices = window.speechSynthesis.getVoices();
    if (options.voiceURI) {
      const explicit = voices.find((v) => v.voiceURI === options.voiceURI);
      if (explicit) {
        utter.voice = explicit;
      }
    }
    if (!utter.voice && voices.length > 0) {
      const prefix = desc.webVoiceBcp47.split('-')[0].toLowerCase();
      const autoMatch =
        voices.find((v) => v.lang.toLowerCase() === desc.webVoiceBcp47.toLowerCase()) ??
        voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      if (autoMatch) {
        utter.voice = autoMatch;
      }
    }

    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  return window.speechSynthesis.getVoices();
}
