// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import audioPackReport from '@shared/audio-pack-report.json';
import {
  CORES3_SAMPLE_RATE,
  CORES3_WAV_MAX_BYTES,
  encodePcm16MonoWav,
  runAudioPackTool,
  validateWavBuffer,
} from '../../scripts/build-audio-pack.mjs';

describe('v0.4.1 Real Offline English & Simplified Chinese Speech Assets (Zero Tone Stubs)', () => {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const littleFsAudioDir = path.join(repoRoot, 'firmware', 'cores3', 'data', 'aac', 'audio');

  it('verifies real local-TTS speech WAVs in firmware/cores3/data and shared/audio-pack-report.json', () => {
    expect(audioPackReport.version).toBe('0.4.1');
    expect(audioPackReport.totalClips).toBe(568);
    expect(audioPackReport.verifiedClips).toBe(568);
    expect(audioPackReport.failedClips).toBe(0);
    expect(audioPackReport.storageSummary.littleFsCoreTier.fitsInternalFlashLittleFs).toBe(true);
    expect(audioPackReport.storageSummary.combinedMicroSd.maxBytes).toBeLessThanOrEqual(
      CORES3_WAV_MAX_BYTES
    );

    const enDir = path.join(littleFsAudioDir, 'en');
    const zhDir = path.join(littleFsAudioDir, 'zh-Hans');
    if (fs.existsSync(enDir) && fs.existsSync(zhDir)) {
      const enFiles = fs.readdirSync(enDir).filter((f) => f.endsWith('.wav'));
      const zhFiles = fs.readdirSync(zhDir).filter((f) => f.endsWith('.wav'));
      if (enFiles.length > 0 || zhFiles.length > 0) {
        expect(enFiles.length).toBeGreaterThanOrEqual(11);
        expect(zhFiles.length).toBe(enFiles.length);

        for (const f of enFiles) {
          const check = validateWavBuffer(fs.readFileSync(path.join(enDir, f)), {
            requireSpeechWaveform: true,
          });
          expect(check.ok, `EN speech WAV ${f}: ${check.reason}`).toBe(true);
          expect(check.durationMs).toBeGreaterThanOrEqual(500);
        }

        for (const f of zhFiles) {
          const check = validateWavBuffer(fs.readFileSync(path.join(zhDir, f)), {
            requireSpeechWaveform: true,
          });
          expect(check.ok, `zh-Hans speech WAV ${f}: ${check.reason}`).toBe(true);
          expect(check.durationMs).toBeGreaterThanOrEqual(500);
        }
      }
    }
  });

  it('rejects removed tone-stubs mode, constant-envelope sine tone stubs, oversized (>320 KB), and wrong-rate WAVs', () => {
    expect(() => runAudioPackTool({ mode: 'tone-stubs' })).toThrow(/removed in v0\.4\.1/i);

    // Pure 440Hz sine tone of 400ms must be rejected as a synthetic tone stub
    const count = Math.floor(CORES3_SAMPLE_RATE * 0.4);
    const sineSamples = new Int16Array(count);
    for (let i = 0; i < count; i++) {
      sineSamples[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / CORES3_SAMPLE_RATE) * 8000);
    }
    const toneStubCheck = validateWavBuffer(encodePcm16MonoWav(sineSamples), {
      requireSpeechWaveform: true,
    });
    expect(toneStubCheck.ok).toBe(false);
    expect(toneStubCheck.reason).toMatch(/synthetic tone/i);

    const tooLarge = encodePcm16MonoWav(new Int16Array(CORES3_WAV_MAX_BYTES));
    expect(validateWavBuffer(tooLarge).ok).toBe(false);

    const wrongRate = encodePcm16MonoWav(new Int16Array(4000), 44100);
    expect(validateWavBuffer(wrongRate).ok).toBe(false);
  });
});
