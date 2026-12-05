/**
 * Browser Speech Synthesis & subtle tactile Web Audio earcons.
 * Includes cancelSpeech() so Undo halts speech cleanly without re-speaking history.
 */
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
    osc.type = 'sine';

    const now = ctx.currentTime;
    const freqMap: Record<typeof kind, number> = {
      NEXT: 520,
      PREVIOUS: 466,
      SELECT: 660,
      CONFIRM: 784,
      REJECT: 240,
      UNDO: 392,
    };

    osc.frequency.setValueAtTime(freqMap[kind], now);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  } catch {
    // Ignore audio context autoplay blocks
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
  options: { rate?: number; pitch?: number; voiceURI?: string } = {}
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = options.rate ?? 0.92;
    utter.pitch = options.pitch ?? 1.0;
    utter.lang = 'en-GB';

    if (options.voiceURI) {
      const match = window.speechSynthesis
        .getVoices()
        .find((v) => v.voiceURI === options.voiceURI);
      if (match) {
        utter.voice = match;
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
