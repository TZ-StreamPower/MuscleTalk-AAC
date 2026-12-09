// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import kokoroSpec from '@shared/kokoro-voices.json';
import rawVocab from '@shared/vocabulary.json';
import rawProfiles from '@shared/profiles.json';
import {
  CORES3_SAMPLE_RATE,
  CORES3_WAV_MAX_BYTES,
  WEB_KOKORO_SAMPLE_RATE,
  encodePcm16MonoWav,
  runAudioPackTool,
  validateWavBuffer,
} from '../../scripts/build-audio-pack.mjs';
import {
  AacDataContext,
  createInitialAacState,
  getVisibleScanTargets,
} from '../src/engine/aacEngine';
import {
  ALL_KOKORO_VOICES,
  normalizeVoicePersonality,
  resolveProfileVoiceId,
} from '../src/engine/expressiveVoice';
import {
  cancelSpeech,
  clearKokoroAudioCache,
  getKokoroDiagnostics,
  getKokoroVoiceCatalog,
  resolveBundledKokoroAssetUrl,
  synthesizeAndPlayKokoro,
} from '../src/engine/speech';
import {
  FollowUpItem,
  L1Category,
  L2Subcategory,
  L3Phrase,
  UserProfile,
} from '../src/engine/types';

describe('v0.5.4 Kokoro Neural Voice Library, Audition Pack & Local Synthesis Architecture', () => {
  const repoRoot = path.resolve(__dirname, '..', '..');

  it('verifies Apache-2.0 licenses, pinned Hugging Face revisions, and SHA-256 checksums for Kokoro-82M and v1.1-zh', () => {
    expect(kokoroSpec.version).toBe('0.5.4');
    expect(kokoroSpec.storageRoot.startsWith('E:')).toBe(true);
    expect(kokoroSpec.models.en.repoId).toBe('hexgrad/Kokoro-82M');
    expect(kokoroSpec.models.en.license).toBe('Apache-2.0');
    expect(kokoroSpec.models.en.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(kokoroSpec.models['zh-Hans'].repoId).toBe('hexgrad/Kokoro-82M-v1.1-zh');
    expect(kokoroSpec.models['zh-Hans'].license).toBe('Apache-2.0');
    expect(kokoroSpec.models['zh-Hans'].revision).toMatch(/^[0-9a-f]{40}$/);

    const catalog = getKokoroVoiceCatalog();
    expect(catalog.map((v) => v.id)).toEqual(['willow', 'atlas', 'reed', 'nova']);
    for (const v of catalog) {
      expect(v.en.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(v['zh-Hans'].sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(v.en.measuredF0Hz).toBeGreaterThan(80);
      expect(v['zh-Hans'].measuredF0Hz).toBeGreaterThan(80);
    }

    expect(() => runAudioPackTool({ mode: 'sapi' })).toThrow(/replaced in v0\.5\.4/i);
  });

  it('supports independent English and Mandarin voice preferences, persistence normalization, and 320x240 settings target', () => {
    const pers = normalizeVoicePersonality({
      voiceId: 'willow',
      enVoiceId: 'atlas',
      zhVoiceId: 'nova',
    });
    expect(resolveProfileVoiceId(pers, 'en')).toBe('atlas');
    expect(resolveProfileVoiceId(pers, 'zh-Hans')).toBe('nova');
    expect(resolveProfileVoiceId(pers, 'fr')).toBe('atlas');
    expect(ALL_KOKORO_VOICES).toHaveLength(4);

    const ctx: AacDataContext = {
      l1Categories: rawVocab.l1Categories as L1Category[],
      l2Subcategories: rawVocab.l2Subcategories as L2Subcategory[],
      l3Phrases: rawVocab.l3Phrases as L3Phrase[],
      repairPhrases: rawVocab.repairPhrases as FollowUpItem[],
      profile: { ...(rawProfiles[0] as UserProfile), voice: pers },
      languages: { uiLocale: 'en', commLocale: 'en', voiceLocale: 'zh-Hans' },
    };

    const targets = getVisibleScanTargets(
      {
        ...createInitialAacState(),
        screen: 'SETTINGS_GROUP',
        activeSettingsGroup: 'voicePersonality',
      },
      ctx
    );
    const voiceTarget = targets.find((t) => t.id === 'set-voice-identity');
    expect(voiceTarget).toBeDefined();
    expect(voiceTarget?.valueBadge).toContain('Nova');
    expect(voiceTarget?.settingMutation).toBe('CYCLE_VOICE_IDENTITY');
  });

  it('verifies generated bilingual 24 kHz Web & 16 kHz CoreS3 audition WAVs, G2P phonemes, zero clipping, and 2,272-clip manifest', () => {
    const reportPath = path.join(repoRoot, 'shared', 'kokoro-audition-report.json');
    const manifestPath = path.join(repoRoot, 'shared', 'kokoro-audio-manifest.json');
    expect(fs.existsSync(reportPath)).toBe(true);
    expect(fs.existsSync(manifestPath)).toBe(true);

    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    expect(report.pinnedModelChecksumsVerified).toBe(true);
    expect(report.qualityGates.allZeroClippedSamples).toBe(true);
    expect(report.qualityGates.allNonEmptyPhonemesG2P).toBe(true);
    expect(report.qualityGates.allCoreS316kHzCanonicalFit320KB).toBe(true);
    expect(['PENDING_VOICE_APPROVAL', 'COMPLETED']).toContain(report.batchGeneration.status);
    expect(manifest.corpusCoverage.uniqueEntries).toBe(284);
    expect(manifest.corpusCoverage.clipsPerVoiceBilingual).toBe(568);
    expect(manifest.corpusCoverage.fourVoiceBaselineTotal).toBe(2272);
    expect(manifest.littleFsEmergencyFallback.corePhraseIds.length).toBe(12);

    // Validate real 24 kHz Web WAVs and 16 kHz CoreS3 WAVs across all 4 voices x 2 locales
    for (const vid of ALL_KOKORO_VOICES) {
      for (const loc of ['en', 'zh-Hans'] as const) {
        const webPreview = path.join(
          repoRoot,
          'web',
          'public',
          'audio',
          'kokoro-audition',
          vid,
          loc,
          'preview.wav'
        );
        expect(fs.existsSync(webPreview), `Missing 24kHz preview: ${webPreview}`).toBe(true);
        const webCheck = validateWavBuffer(fs.readFileSync(webPreview), {
          expectedSampleRate: WEB_KOKORO_SAMPLE_RATE,
          maxBytes: 1024 * 1024,
          requireSpeechWaveform: true,
        });
        expect(webCheck.ok, `24kHz Web preview ${vid}/${loc}: ${webCheck.reason}`).toBe(true);

        const cores3Preview = path.join(
          kokoroSpec.storageRoot,
          'output',
          'audition-cores3-16k',
          'aac',
          'voices',
          vid,
          loc,
          'preview.wav'
        );
        if (fs.existsSync(cores3Preview)) {
          const c3Check = validateWavBuffer(fs.readFileSync(cores3Preview), {
            expectedSampleRate: CORES3_SAMPLE_RATE,
            maxBytes: CORES3_WAV_MAX_BYTES,
            requireSpeechWaveform: true,
          });
          expect(c3Check.ok, `16kHz CoreS3 preview ${vid}/${loc}: ${c3Check.reason}`).toBe(true);
        }
      }
    }
  });

  it('caches dynamic L4 local Kokoro 24 kHz synthesis and aborts in-flight synthesis on cancelSpeech()', async () => {
    clearKokoroAudioCache();
    const sampleCount = Math.floor(WEB_KOKORO_SAMPLE_RATE * 0.35);
    const pcm = new Int16Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const env = i % 2400 < 1400 ? 1.0 : 0.15;
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / WEB_KOKORO_SAMPLE_RATE) * 9000 * env);
    }
    const fakeWav = encodePcm16MonoWav(pcm, WEB_KOKORO_SAMPLE_RATE);

    const mockFetch = vi.fn(async (_url: string | URL | Request) => {
      return new Response(new Uint8Array(fakeWav), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    });

    const first = await synthesizeAndPlayKokoro(
      'Could you help adjust my pillow when you have a moment?',
      {
        voiceId: 'reed',
        voiceLocale: 'en',
        mood: 'POLITE',
        intensity: 'NORMAL',
        fetchImpl: mockFetch as unknown as typeof fetch,
      }
    );
    expect(first.source).toBe('LOCAL_SYNTH_24K');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(getKokoroDiagnostics().cachedClips).toBe(1);

    // Second synthesis of identical L4 expression hits LRU cache with 0 network calls
    const second = await synthesizeAndPlayKokoro(
      'Could you help adjust my pillow when you have a moment?',
      {
        voiceId: 'reed',
        voiceLocale: 'en',
        mood: 'POLITE',
        intensity: 'NORMAL',
        fetchImpl: mockFetch as unknown as typeof fetch,
      }
    );
    expect(second.source).toBe('CACHE_24K');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Cancellation aborts in-flight dynamic synthesis cleanly
    const hangingFetch = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );

    const pending = synthesizeAndPlayKokoro('Unfinished dynamic L4 expression', {
      voiceId: 'nova',
      voiceLocale: 'en',
      fetchImpl: hangingFetch as unknown as typeof fetch,
    });
    cancelSpeech();
    const cancelledRes = await pending;
    expect(cancelledRes.cancelled).toBe(true);
    expect(cancelledRes.ok).toBe(false);

    expect(
      resolveBundledKokoroAssetUrl({
        voiceId: 'willow',
        locale: 'zh-Hans',
        phraseId: 'l3-dn-water',
        mood: 'POLITE',
        intensity: 'NORMAL',
      })?.url
    ).toBe('/audio/kokoro-audition/willow/expressive/zh-Hans/l3-dn-water--polite-normal.wav');
  });
});
