#!/usr/bin/env node
/**
 * MuscleTalk-AAC Offline English / Simplified Chinese Audio-Pack Tooling (v0.4.0)
 *
 * Generates SD / LittleFS audio-pack manifests and validates 16 kHz / 16-bit / mono PCM
 * WAV files against CoreS3's 96 KB PSRAM clip buffer (MtOfflineAudio::wavBufferCap_).
 *
 * Modes:
 *   --mode=manifest    (default) Write manifest.json + SD card layout spec
 *   --mode=tone-stubs  Generate deterministic 16 kHz mono PCM WAV stubs for offline benching
 *   --mode=sapi        (Windows) Synthesize offline spoken EN/zh-Hans WAVs via System.Speech
 *   --verify           Validate existing WAV files in --out against CoreS3 audio constraints
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CORES3_SAMPLE_RATE = 16000;
export const CORES3_BITS_PER_SAMPLE = 16;
export const CORES3_CHANNELS = 1;
export const CORES3_WAV_MAX_BYTES = 96 * 1024; // MtOfflineAudio::wavBufferCap_

export function collectAudioEntries(vocab, translations) {
  const entries = [];
  const zhPhrases = translations?.['zh-Hans']?.phrases ?? {};

  for (const p of vocab.l3Phrases) {
    entries.push({
      id: p.id,
      kind: 'L3',
      enText: p.speech,
      zhText: zhPhrases[p.id]?.speech ?? p.speech,
      enRelPath: `aac/audio/en/${p.id}.wav`,
      zhRelPath: `aac/audio/zh-Hans/${p.id}.wav`,
    });
    for (const fu of p.followUps ?? []) {
      entries.push({
        id: fu.id,
        kind: 'FOLLOWUP',
        enText: fu.speech,
        zhText: zhPhrases[fu.id]?.speech ?? fu.speech,
        enRelPath: `aac/audio/en/${fu.id}.wav`,
        zhRelPath: `aac/audio/zh-Hans/${fu.id}.wav`,
      });
    }
  }

  for (const r of vocab.repairPhrases ?? []) {
    entries.push({
      id: r.id,
      kind: 'REPAIR',
      enText: r.speech,
      zhText: zhPhrases[r.id]?.speech ?? r.speech,
      enRelPath: `aac/audio/en/${r.id}.wav`,
      zhRelPath: `aac/audio/zh-Hans/${r.id}.wav`,
    });
  }
  return entries;
}

/**
 * Encodes a valid 16 kHz, 16-bit, mono PCM RIFF/WAVE buffer.
 */
export function encodePcm16MonoWav(samplesInt16, sampleRate = CORES3_SAMPLE_RATE) {
  const dataBytes = samplesInt16.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20);  // PCM format = 1
  buf.writeUInt16LE(CORES3_CHANNELS, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * CORES3_CHANNELS * 2, 28);
  buf.writeUInt16LE(CORES3_CHANNELS * 2, 32);
  buf.writeUInt16LE(CORES3_BITS_PER_SAMPLE, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samplesInt16.length; i++) {
    buf.writeInt16LE(samplesInt16[i], 44 + i * 2);
  }
  return buf;
}

export function validateWavBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) {
    return { ok: false, reason: 'File smaller than 44-byte WAV header' };
  }
  if (buf.length > CORES3_WAV_MAX_BYTES) {
    return {
      ok: false,
      reason: `Exceeds CoreS3 96 KB PSRAM buffer (${buf.length} > ${CORES3_WAV_MAX_BYTES})`,
    };
  }
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return { ok: false, reason: 'Invalid RIFF/WAVE header' };
  }
  const audioFmt = buf.readUInt16LE(20);
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bitsPerSample = buf.readUInt16LE(34);
  if (audioFmt !== 1 || channels !== CORES3_CHANNELS || sampleRate !== CORES3_SAMPLE_RATE || bitsPerSample !== CORES3_BITS_PER_SAMPLE) {
    return {
      ok: false,
      reason: `Expected PCM 16kHz/16-bit/mono, got fmt=${audioFmt} ch=${channels} sr=${sampleRate} bits=${bitsPerSample}`,
    };
  }
  return { ok: true, bytes: buf.length, durationMs: Math.round(((buf.length - 44) / 2 / sampleRate) * 1000) };
}

function makeToneStub(freqHz, durationMs = 180) {
  const count = Math.floor((CORES3_SAMPLE_RATE * durationMs) / 1000);
  const samples = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    const env = Math.min(1, i / 160, (count - i) / 160);
    samples[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / CORES3_SAMPLE_RATE) * 9000 * env);
  }
  return encodePcm16MonoWav(samples);
}

function synthesizeSapiWav(text, outPath, cultureHint) {
  const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like '${cultureHint}*' } | Select-Object -First 1
if ($voice) { $synth.SelectVoice($voice.VoiceInfo.Name) }
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(${CORES3_SAMPLE_RATE}, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth.SetOutputToWaveFile('${outPath.replace(/'/g, "''")}', $fmt)
$synth.Speak('${text.replace(/'/g, "''")}')
$synth.Dispose()
`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'ignore' });
}

export function runAudioPackTool(opts = {}) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = opts.rootDir ?? path.resolve(__dirname, '..');
  const outDir = opts.outDir ?? path.join(rootDir, 'dist', 'audio-pack');
  const mode = opts.mode ?? 'manifest';
  const verify = Boolean(opts.verify);

  const vocab = JSON.parse(fs.readFileSync(path.join(rootDir, 'shared', 'vocabulary.json'), 'utf8'));
  const tr = JSON.parse(fs.readFileSync(path.join(rootDir, 'shared', 'locales', 'vocab-translations.json'), 'utf8'));
  const entries = collectAudioEntries(vocab, tr);

  fs.mkdirSync(outDir, { recursive: true });
  const manifest = {
    version: '0.4.0',
    targetHardware: 'M5Stack CoreS3 (16kHz 16-bit mono PCM WAV, <= 96 KB/clip)',
    locales: ['en', 'zh-Hans'],
    entryCountPerLocale: entries.length,
    totalClips: entries.length * 2,
    sdLayoutRoot: '/aac/audio/<locale>/<phraseId>.wav',
    entries,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  let generated = 0;
  if (mode === 'tone-stubs' || mode === 'sapi') {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      for (const [loc, rel, text, freq] of [
        ['en', e.enRelPath, e.enText, 520 + (i % 12) * 24],
        ['zh-Hans', e.zhRelPath, e.zhText, 640 + (i % 12) * 24],
      ]) {
        const dest = path.join(outDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (mode === 'sapi') {
          synthesizeSapiWav(text, dest, loc === 'zh-Hans' ? 'zh' : 'en');
        } else {
          fs.writeFileSync(dest, makeToneStub(freq));
        }
        generated++;
      }
    }
  }

  let verified = 0;
  const failures = [];
  if (verify || mode === 'tone-stubs' || mode === 'sapi') {
    for (const e of entries) {
      for (const rel of [e.enRelPath, e.zhRelPath]) {
        const filePath = path.join(outDir, rel);
        if (!fs.existsSync(filePath)) {
          failures.push({ rel, reason: 'Missing WAV file' });
          continue;
        }
        const check = validateWavBuffer(fs.readFileSync(filePath));
        if (!check.ok) {
          failures.push({ rel, reason: check.reason });
        } else {
          verified++;
        }
      }
    }
  }

  return { outDir, mode, entryCount: entries.length, totalClips: entries.length * 2, generated, verified, failures };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'manifest';
  const outArg = args.find((a) => a.startsWith('--out='))?.split('=')[1];
  const verify = args.includes('--verify');
  const res = runAudioPackTool({ mode: modeArg, outDir: outArg, verify });
  console.log(JSON.stringify(res, null, 2));
  if (res.failures.length > 0) process.exit(1);
}
