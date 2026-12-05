// @ts-nocheck
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CORES3_WAV_MAX_BYTES,
  encodePcm16MonoWav,
  runAudioPackTool,
  validateWavBuffer,
} from '../../scripts/build-audio-pack.mjs';

describe('v0.4.0 Offline English & Simplified Chinese Audio-Pack Tooling', () => {
  it('generates and validates 16kHz 16-bit mono WAV packs for all 284 EN + zh-Hans entries within 96 KB PSRAM cap', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-audiopack-'));
    try {
      const res = runAudioPackTool({
        outDir: tmpDir,
        mode: 'tone-stubs',
        verify: true,
      });
      expect(res.entryCount).toBe(284);
      expect(res.totalClips).toBe(568);
      expect(res.generated).toBe(568);
      expect(res.verified).toBe(568);
      expect(res.failures).toHaveLength(0);

      const manifest = JSON.parse(
        fs.readFileSync(path.join(tmpDir, 'manifest.json'), 'utf8')
      );
      expect(manifest.locales).toEqual(['en', 'zh-Hans']);
      expect(manifest.entries[0].enRelPath).toMatch(/^aac\/audio\/en\/.+\.wav$/);
      expect(manifest.entries[0].zhRelPath).toMatch(
        /^aac\/audio\/zh-Hans\/.+\.wav$/
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects oversized (>96 KB) or non-16kHz WAV buffers', () => {
    const tooLarge = encodePcm16MonoWav(new Int16Array(CORES3_WAV_MAX_BYTES));
    expect(validateWavBuffer(tooLarge).ok).toBe(false);

    const wrongRate = encodePcm16MonoWav(new Int16Array(160), 44100);
    expect(validateWavBuffer(wrongRate).ok).toBe(false);
  });
});
