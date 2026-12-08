import rawKokoroSpec from '@shared/kokoro-voices.json';
import { resolveProfileVoiceId } from './expressiveVoice';
import {
  KokoroVoiceId,
  LocaleCode,
  VoiceIntensity,
  VoiceMood,
  VoicePersonality,
} from './types';

export interface KokoroVoiceDescriptor {
  id: KokoroVoiceId;
  name: string;
  nameZh: string;
  taglineEn: string;
  taglineZh: string;
  register: string;
  en: {
    kokoroVoice: string;
    langCode: string;
    qualityGrade?: string;
    baseSpeed: number;
    measuredF0Hz: number;
    sha256: string;
    previewText: string;
    previewPath: string;
  };
  'zh-Hans': {
    kokoroVoice: string;
    langCode: string;
    baseSpeed: number;
    measuredF0Hz: number;
    sha256: string;
    previewText: string;
    previewPath: string;
  };
}

export type KokoroAudioSource =
  | 'IDLE'
  | 'CACHE_24K'
  | 'PACK_24K'
  | 'AUDITION_24K'
  | 'LOCAL_SYNTH_24K'
  | 'UNAVAILABLE';

export interface KokoroPlaybackDiagnostics {
  engine: 'kokoro-82m-local';
  sampleRateHz: 24000;
  serviceUrl: string;
  serviceOnline: boolean | null;
  cachedClips: number;
  cacheHits: number;
  lastVoiceId: KokoroVoiceId;
  lastLocale: 'en' | 'zh-Hans';
  lastSource: KokoroAudioSource;
  lastLatencyMs: number | null;
}

export interface SpeakKokoroOptions {
  phraseId?: string;
  voiceId?: KokoroVoiceId;
  personality?: Partial<VoicePersonality>;
  mood?: VoiceMood;
  intensity?: VoiceIntensity;
  rate?: number;
  pitch?: number;
  volume?: number;
  voiceURI?: string;
  voiceLocale?: LocaleCode;
  serviceUrl?: string;
  fetchImpl?: typeof fetch;
}

const MAX_CACHE_ENTRIES = 128;
const AUDITION_PHRASE_SET = new Set<string>(rawKokoroSpec.auditionPhrases);
const AUDITION_EXPRESSIVE_SET = new Set<string>(
  rawKokoroSpec.auditionExpressiveVariants.map(
    (x) => `${x.id}--${x.mood.toLowerCase()}-${x.intensity.toLowerCase()}`
  )
);

const wavCache = new Map<string, ArrayBuffer>();
let sharedAudioCtx: AudioContext | null = null;
let activeSessionId = 0;
let activeAbortCtrl: AbortController | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeBlobUrl: string | null = null;

const diagnostics: KokoroPlaybackDiagnostics = {
  engine: 'kokoro-82m-local',
  sampleRateHz: 24000,
  serviceUrl: rawKokoroSpec.localServiceUrl,
  serviceOnline: null,
  cachedClips: 0,
  cacheHits: 0,
  lastVoiceId: 'willow',
  lastLocale: 'en',
  lastSource: 'IDLE',
  lastLatencyMs: null,
};

export function getKokoroVoiceCatalog(): KokoroVoiceDescriptor[] {
  return rawKokoroSpec.voices as KokoroVoiceDescriptor[];
}

export function getKokoroDiagnostics(): KokoroPlaybackDiagnostics {
  return { ...diagnostics, cachedClips: wavCache.size };
}

export function clearKokoroAudioCache(): void {
  wavCache.clear();
  diagnostics.cachedClips = 0;
  diagnostics.cacheHits = 0;
}

function getCachedWav(key: string): ArrayBuffer | null {
  const hit = wavCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  wavCache.delete(key);
  wavCache.set(key, hit);
  diagnostics.cacheHits += 1;
  diagnostics.cachedClips = wavCache.size;
  return hit;
}

function putCachedWav(key: string, buf: ArrayBuffer): void {
  if (wavCache.has(key)) {
    wavCache.delete(key);
  }
  wavCache.set(key, buf);
  while (wavCache.size > MAX_CACHE_ENTRIES) {
    const oldest = wavCache.keys().next().value;
    if (oldest !== undefined) wavCache.delete(oldest);
  }
  diagnostics.cachedClips = wavCache.size;
}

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

function stopActiveAudioNodes(): void {
  if (activeSourceNode) {
    try {
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Ignore already-stopped node
    }
    activeSourceNode = null;
  }
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {
      // Ignore
    }
    activeHtmlAudio = null;
  }
  if (activeBlobUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
    try {
      URL.revokeObjectURL(activeBlobUrl);
    } catch {
      // Ignore
    }
    activeBlobUrl = null;
  }
}

/**
 * Restrained precision click-wheel & tactile selection earcons.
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

/**
 * Immediately cancels any active 24 kHz Kokoro playback AND aborts any in-flight
 * local Kokoro synthesis HTTP request so stale dynamic L4 audio can never play.
 */
export function cancelSpeech(): void {
  activeSessionId += 1;
  if (activeAbortCtrl) {
    try {
      activeAbortCtrl.abort();
    } catch {
      // Ignore
    }
    activeAbortCtrl = null;
  }
  stopActiveAudioNodes();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

async function playWavArrayBuffer(
  wavBuf: ArrayBuffer,
  sessionId: number,
  volume: number,
  playbackRate: number
): Promise<boolean> {
  if (sessionId !== activeSessionId) return false;
  const boundedVol = Math.min(1.0, Math.max(0.25, volume));
  const boundedRate = Math.min(1.16, Math.max(0.84, playbackRate));

  const ctx = getAudioCtx();
  if (ctx && typeof ctx.decodeAudioData === 'function') {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const decoded = await ctx.decodeAudioData(wavBuf.slice(0));
      if (sessionId !== activeSessionId) return false;
      stopActiveAudioNodes();
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = decoded;
      src.playbackRate.value = boundedRate;
      gain.gain.value = boundedVol;
      src.connect(gain);
      gain.connect(ctx.destination);
      activeSourceNode = src;
      src.onended = () => {
        if (activeSourceNode === src) activeSourceNode = null;
      };
      src.start(0);
      return true;
    } catch {
      // Fall through to HTMLAudioElement WAV playback
    }
  }

  if (typeof Audio !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    if (sessionId !== activeSessionId) return false;
    stopActiveAudioNodes();
    const blob = new Blob([wavBuf.slice(0)], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    activeBlobUrl = url;
    const audio = new Audio(url);
    audio.volume = boundedVol;
    audio.playbackRate = boundedRate;
    activeHtmlAudio = audio;
    await audio.play();
    return true;
  }

  return false;
}

function normalizeKokoroLocale(locale?: LocaleCode): 'en' | 'zh-Hans' {
  return locale === 'zh-Hans' ? 'zh-Hans' : 'en';
}

export function resolveBundledKokoroAssetUrl(params: {
  voiceId: KokoroVoiceId;
  locale: 'en' | 'zh-Hans';
  phraseId?: string;
  mood?: VoiceMood;
  intensity?: VoiceIntensity;
  isPreview?: boolean;
}): { url: string; source: 'AUDITION_24K' | 'PACK_24K' } | null {
  const { voiceId, locale, phraseId, mood = 'NEUTRAL', intensity = 'NORMAL', isPreview } = params;
  if (isPreview) {
    return {
      url: `/audio/kokoro-audition/${voiceId}/${locale}/preview.wav`,
      source: 'AUDITION_24K',
    };
  }
  if (!phraseId) return null;

  const exprSlug = `${phraseId}--${mood.toLowerCase()}-${intensity.toLowerCase()}`;
  if (AUDITION_EXPRESSIVE_SET.has(exprSlug)) {
    return {
      url: `/audio/kokoro-audition/${voiceId}/expressive/${locale}/${exprSlug}.wav`,
      source: 'AUDITION_24K',
    };
  }
  if (
    mood === 'NEUTRAL' &&
    intensity === 'NORMAL' &&
    AUDITION_PHRASE_SET.has(phraseId)
  ) {
    return {
      url: `/audio/kokoro-audition/${voiceId}/${locale}/${phraseId}.wav`,
      source: 'AUDITION_24K',
    };
  }
  return null;
}

/**
 * Core async Kokoro 24 kHz Web synthesis + cache + cancellation pipeline.
 * Never calls paid APIs or Windows SAPI.
 */
export async function synthesizeAndPlayKokoro(
  text: string,
  options: SpeakKokoroOptions & { isPreview?: boolean } = {}
): Promise<{ ok: boolean; source: KokoroAudioSource; cancelled?: boolean }> {
  const cleanText = text.trim();
  if (!cleanText) return { ok: false, source: 'UNAVAILABLE' };

  cancelSpeech();
  const sessionId = activeSessionId;
  const abortCtrl = new AbortController();
  activeAbortCtrl = abortCtrl;

  const loc = normalizeKokoroLocale(options.voiceLocale);
  const voiceId: KokoroVoiceId =
    options.voiceId ?? resolveProfileVoiceId(options.personality, loc);
  const mood: VoiceMood = options.mood ?? 'NEUTRAL';
  const intensity: VoiceIntensity = options.intensity ?? 'NORMAL';
  const volume = options.volume ?? options.personality?.volume ?? 0.92;
  const rate = options.rate ?? 1.0;
  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);

  diagnostics.lastVoiceId = voiceId;
  diagnostics.lastLocale = loc;

  const cacheKey = options.isPreview
    ? `preview|${voiceId}|${loc}`
    : `${voiceId}|${loc}|${mood}|${intensity}|${Math.round(rate * 100)}|${cleanText}`;

  const t0 = performance.now();
  const cached = getCachedWav(cacheKey);
  if (cached) {
    diagnostics.lastSource = 'CACHE_24K';
    diagnostics.lastLatencyMs = 0;
    const played = await playWavArrayBuffer(cached, sessionId, volume, 1.0);
    return { ok: played, source: 'CACHE_24K' };
  }

  if (!fetchFn) {
    diagnostics.lastSource = 'UNAVAILABLE';
    return { ok: false, source: 'UNAVAILABLE' };
  }

  // 1. Check bundled 24 kHz Kokoro audition / voice-pack WAVs first
  const bundled = resolveBundledKokoroAssetUrl({
    voiceId,
    locale: loc,
    phraseId: options.phraseId,
    mood,
    intensity,
    isPreview: options.isPreview,
  });

  if (bundled) {
    try {
      const resp = await fetchFn(bundled.url, { signal: abortCtrl.signal });
      if (abortCtrl.signal.aborted || sessionId !== activeSessionId) {
        return { ok: false, source: bundled.source, cancelled: true };
      }
      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > 44) {
          putCachedWav(cacheKey, buf);
          diagnostics.lastSource = bundled.source;
          diagnostics.lastLatencyMs = Math.round(performance.now() - t0);
          const played = await playWavArrayBuffer(buf, sessionId, volume, rate);
          return { ok: played, source: bundled.source };
        }
      }
    } catch (err) {
      if (abortCtrl.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return { ok: false, source: bundled.source, cancelled: true };
      }
    }
  }

  // 2. Dynamic local Kokoro neural synthesis (L4 candidates, custom phrases, non-bundled clips)
  const baseUrl = (options.serviceUrl ?? rawKokoroSpec.localServiceUrl).replace(/\/+$/, '');
  try {
    const resp = await fetchFn(`${baseUrl}/api/kokoro/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText,
        voiceId,
        locale: loc,
        speed: Math.min(1.25, Math.max(0.75, rate)),
        intensity,
        sampleRate: 24000,
      }),
      signal: abortCtrl.signal,
    });
    if (abortCtrl.signal.aborted || sessionId !== activeSessionId) {
      return { ok: false, source: 'LOCAL_SYNTH_24K', cancelled: true };
    }
    if (!resp.ok) {
      diagnostics.serviceOnline = false;
      diagnostics.lastSource = 'UNAVAILABLE';
      return { ok: false, source: 'UNAVAILABLE' };
    }
    const buf = await resp.arrayBuffer();
    if (abortCtrl.signal.aborted || sessionId !== activeSessionId) {
      return { ok: false, source: 'LOCAL_SYNTH_24K', cancelled: true };
    }
    diagnostics.serviceOnline = true;
    diagnostics.lastSource = 'LOCAL_SYNTH_24K';
    diagnostics.lastLatencyMs = Math.round(performance.now() - t0);
    putCachedWav(cacheKey, buf);
    const played = await playWavArrayBuffer(buf, sessionId, volume, 1.0);
    return { ok: played, source: 'LOCAL_SYNTH_24K' };
  } catch (err) {
    if (abortCtrl.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, source: 'LOCAL_SYNTH_24K', cancelled: true };
    }
    diagnostics.serviceOnline = false;
    diagnostics.lastSource = 'UNAVAILABLE';
    return { ok: false, source: 'UNAVAILABLE' };
  }
}

export async function checkKokoroServiceHealth(
  serviceUrl: string = rawKokoroSpec.localServiceUrl,
  fetchImpl?: typeof fetch
): Promise<{ online: boolean; device?: string; cachedClips?: number }> {
  const fn = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fn) return { online: false };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1800);
    const resp = await fn(`${serviceUrl.replace(/\/+$/, '')}/api/kokoro/health`, {
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) {
      diagnostics.serviceOnline = false;
      return { online: false };
    }
    const data = (await resp.json()) as {
      ok?: boolean;
      device?: string;
      cachedClips?: number;
    };
    const online = Boolean(data.ok);
    diagnostics.serviceOnline = online;
    return { online, device: data.device, cachedClips: data.cachedClips };
  } catch {
    diagnostics.serviceOnline = false;
    return { online: false };
  }
}

export function playKokoroVoicePreview(
  voiceId: KokoroVoiceId,
  locale: 'en' | 'zh-Hans',
  volume = 0.92
): void {
  const entry = getKokoroVoiceCatalog().find((v) => v.id === voiceId);
  const previewText = entry ? entry[locale].previewText : 'Hello.';
  void synthesizeAndPlayKokoro(previewText, {
    voiceId,
    voiceLocale: locale,
    volume,
    isPreview: true,
  });
}

/**
 * Primary synchronous-dispatch speech entrypoint used by AAC utterances & settings previews.
 * Routes all speech through local 24 kHz Kokoro neural TTS (bundled packs + local daemon + cache).
 */
export function speakUtterance(
  text: string,
  options: SpeakKokoroOptions = {}
): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  void synthesizeAndPlayKokoro(text, options);
  return true;
}

export function getAvailableVoices(): KokoroVoiceDescriptor[] {
  return getKokoroVoiceCatalog();
}
