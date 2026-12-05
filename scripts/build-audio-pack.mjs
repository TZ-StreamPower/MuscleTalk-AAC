#!/usr/bin/env node
/**
 * MuscleTalk-AAC Offline English / Simplified Chinese Speech Audio-Pack Builder (v0.4.1)
 *
 * Synthesizes real offline spoken English (en) and Simplified Chinese (zh-Hans) WAV assets
 * using local host OS TTS (Windows System.Speech SAPI, macOS `say`+`afconvert`, or Linux `espeak-ng`)
 * with zero paid APIs or network calls.
 *
 * Normalizes every synthesized file into a canonical 44-byte RIFF/WAVE PCM header
 * (16,000 Hz, 16-bit signed LE, mono), trims leading/trailing silence, and verifies:
 *   - Canonical WAV compatibility & CoreS3 320 KB PSRAM buffer fit (MtOfflineAudio::MAX_WAV_BYTES)
 *   - Real spoken speech waveform characteristics (non-silent RMS, natural envelope variance — rejects tone stubs)
 *   - Duration & storage budgets across full microSD pack (568 clips) and tier-1 LittleFS pack
 *
 * Usage:
 *   node scripts/build-audio-pack.mjs --mode=local-tts --verify --sync-littlefs --write-report
 *   node scripts/build-audio-pack.mjs --mode=manifest
 *   node scripts/build-audio-pack.mjs --verify --out=dist/audio-pack
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CORES3_SAMPLE_RATE = 16000;
export const CORES3_BITS_PER_SAMPLE = 16;
export const CORES3_CHANNELS = 1;
export const CORES3_WAV_MAX_BYTES = 320 * 1024; // 327,680 B = 10.24s @ 16kHz 16-bit mono in CoreS3 8MB PSRAM
export const CORES3_LITTLEFS_BUDGET_BYTES = 2.5 * 1024 * 1024; // Safe LittleFS partition budget inside 16MB Flash

const LITTLEFS_CORE_IDS = new Set([
  'l3-qt-yes',
  'l3-qt-no',
  'l3-qt-wait',
  'l3-qt-repeat',
  'l3-hc-pain',
  'l3-dn-water',
  'l3-dn-bathroom',
  'l3-pe-arm',
  'rep-time',
  'rep-scratch',
  'rep-yesno',
  'rep-slower',
]);

export function collectAudioEntries(vocab, translations) {
  const entries = [];
  const zhPhrases = translations?.['zh-Hans']?.phrases ?? {};

  for (const p of vocab.l3Phrases) {
    entries.push({
      id: p.id,
      kind: 'L3',
      l2Id: p.l2Id,
      tier: LITTLEFS_CORE_IDS.has(p.id) ? 'LITTLEFS_CORE' : 'SD_FULL',
      enText: p.speech,
      zhText: zhPhrases[p.id]?.speech ?? p.speech,
      enRelPath: `aac/audio/en/${p.id}.wav`,
      zhRelPath: `aac/audio/zh-Hans/${p.id}.wav`,
    });
    for (const fu of p.followUps ?? []) {
      entries.push({
        id: fu.id,
        kind: 'FOLLOWUP',
        l2Id: p.l2Id,
        tier: 'SD_FULL',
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
      l2Id: 'repair',
      tier: LITTLEFS_CORE_IDS.has(r.id) ? 'LITTLEFS_CORE' : 'SD_FULL',
      enText: r.speech,
      zhText: zhPhrases[r.id]?.speech ?? r.speech,
      enRelPath: `aac/audio/en/${r.id}.wav`,
      zhRelPath: `aac/audio/zh-Hans/${r.id}.wav`,
    });
  }
  return entries;
}

/**
 * Encodes a canonical 44-byte RIFF/WAVE PCM buffer (fmt chunk size = 16, 16kHz, 16-bit, mono).
 */
export function encodePcm16MonoWav(samplesInt16, sampleRate = CORES3_SAMPLE_RATE) {
  const dataBytes = samplesInt16.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // Canonical 16-byte PCM fmt chunk
  buf.writeUInt16LE(1, 20);  // PCM = 1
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

/**
 * Parses any valid RIFF/WAVE PCM file (including 18-byte fmt chunks emitted by Windows SAPI)
 * and extracts its Int16 mono PCM sample array + format metadata.
 */
export function decodeRiffWavPcm16(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) {
    throw new Error('Buffer smaller than 44-byte WAV minimum');
  }
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Missing RIFF/WAVE header');
  }

  let offset = 12;
  let fmt = null;
  let dataSlice = null;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(buf.length, bodyStart + chunkSize);

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      fmt = {
        fmtChunkSize: chunkSize,
        audioFormat: buf.readUInt16LE(bodyStart),
        channels: buf.readUInt16LE(bodyStart + 2),
        sampleRate: buf.readUInt32LE(bodyStart + 4),
        bitsPerSample: buf.readUInt16LE(bodyStart + 14),
      };
    } else if (chunkId === 'data') {
      dataSlice = buf.subarray(bodyStart, bodyEnd);
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (!fmt || !dataSlice) {
    throw new Error('WAV missing fmt or data chunk');
  }
  if (
    fmt.audioFormat !== 1 ||
    fmt.channels !== CORES3_CHANNELS ||
    fmt.sampleRate !== CORES3_SAMPLE_RATE ||
    fmt.bitsPerSample !== CORES3_BITS_PER_SAMPLE
  ) {
    throw new Error(
      `Unsupported PCM format: fmt=${fmt.audioFormat} ch=${fmt.channels} sr=${fmt.sampleRate} bits=${fmt.bitsPerSample}`
    );
  }

  const sampleCount = Math.floor(dataSlice.length / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = dataSlice.readInt16LE(i * 2);
  }
  return { fmt, samples };
}

/**
 * Trims dead leading/trailing TTS silence while keeping natural 35ms head / 55ms tail padding,
 * and re-encodes into canonical 44-byte RIFF/WAVE PCM.
 */
export function normalizeAndTrimSpeechWav(rawWavBuf, silenceThreshold = 180) {
  const { samples } = decodeRiffWavPcm16(rawWavBuf);
  const headPad = Math.floor(CORES3_SAMPLE_RATE * 0.035);
  const tailPad = Math.floor(CORES3_SAMPLE_RATE * 0.055);

  let firstActive = 0;
  while (firstActive < samples.length && Math.abs(samples[firstActive]) < silenceThreshold) {
    firstActive++;
  }
  let lastActive = samples.length - 1;
  while (lastActive > firstActive && Math.abs(samples[lastActive]) < silenceThreshold) {
    lastActive--;
  }

  if (firstActive >= lastActive) {
    return encodePcm16MonoWav(samples);
  }

  const start = Math.max(0, firstActive - headPad);
  const end = Math.min(samples.length, lastActive + tailPad + 1);
  return encodePcm16MonoWav(samples.subarray(start, end));
}

/**
 * Validates WAV format compatibility, CoreS3 PSRAM buffer fit, AND real speech waveform properties
 * (rejecting silent clips or synthetic constant-envelope sine tone stubs).
 */
export function validateWavBuffer(buf, opts = { requireSpeechWaveform: true }) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) {
    return { ok: false, reason: 'File smaller than 44-byte WAV header' };
  }
  if (buf.length > CORES3_WAV_MAX_BYTES) {
    return {
      ok: false,
      reason: `Exceeds CoreS3 320 KB PSRAM buffer (${buf.length} > ${CORES3_WAV_MAX_BYTES})`,
    };
  }

  let decoded;
  try {
    decoded = decodeRiffWavPcm16(buf);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }

  if (decoded.fmt.fmtChunkSize !== 16) {
    return {
      ok: false,
      reason: `Non-canonical fmt chunk (${decoded.fmt.fmtChunkSize} bytes; expected 16-byte canonical header)`,
    };
  }

  const { samples } = decoded;
  const durationMs = Math.round((samples.length / CORES3_SAMPLE_RATE) * 1000);

  // Compute RMS & 20ms frame-energy coefficient of variation to distinguish speech from silence/tone stubs
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
    sumSq += samples[i] * samples[i];
  }
  const rms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;

  if (opts.requireSpeechWaveform) {
    if (durationMs < 200) {
      return { ok: false, reason: `Speech clip too short (${durationMs} ms < 200 ms)` };
    }
    if (rms < 120 || peak < 900) {
      return { ok: false, reason: `Clip is silent or near-silent (rms=${rms.toFixed(1)}, peak=${peak})` };
    }

    // Check syllabic amplitude modulation across 40ms frames (speech has strong modulation; pure sine tone stub is flat!)
    const frameLen = Math.floor(CORES3_SAMPLE_RATE * 0.04);
    const frameRms = [];
    for (let f = 0; f + frameLen <= samples.length; f += frameLen) {
      let fSq = 0;
      for (let j = 0; j < frameLen; j++) {
        fSq += samples[f + j] * samples[f + j];
      }
      frameRms.push(Math.sqrt(fSq / frameLen));
    }
    if (frameRms.length >= 4) {
      const meanF = frameRms.reduce((a, b) => a + b, 0) / frameRms.length;
      const varianceF =
        frameRms.reduce((acc, v) => acc + (v - meanF) * (v - meanF), 0) / frameRms.length;
      const cv = meanF > 0 ? Math.sqrt(varianceF) / meanF : 0;
      if (cv < 0.18) {
        return {
          ok: false,
          reason: `Constant-envelope synthetic tone detected (envelope CV=${cv.toFixed(3)} < 0.18); real speech required`,
        };
      }
    }
  }

  return {
    ok: true,
    bytes: buf.length,
    durationMs,
    rms: Math.round(rms),
    peak,
  };
}

function synthesizeWindowsBatchSapi(jobs) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-sapi-batch-'));
  const jobsPath = path.join(tmpDir, 'jobs.json');
  const outMetaPath = path.join(tmpDir, 'voices-used.json');
  const psPath = path.join(tmpDir, 'synthesize.ps1');

  fs.writeFileSync(jobsPath, JSON.stringify(jobs), 'utf8');
  const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$jobs = Get-Content -Raw -Encoding UTF8 '${jobsPath.replace(/'/g, "''")}' | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.Rate = 0
$synth.Volume = 100
$voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled }

$enVoice = ($voices | Where-Object { $_.VoiceInfo.Culture.Name -eq 'en-US' } | Select-Object -First 1)
if (-not $enVoice) { $enVoice = ($voices | Where-Object { $_.VoiceInfo.Culture.Name -like 'en*' } | Select-Object -First 1) }
$zhVoice = ($voices | Where-Object { $_.VoiceInfo.Culture.Name -like 'zh*' } | Select-Object -First 1)

if (-not $enVoice) { throw 'No local English SAPI TTS voice installed.' }
if (-not $zhVoice) { throw 'No local Chinese SAPI TTS voice installed.' }

$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(${CORES3_SAMPLE_RATE}, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)

foreach ($job in $jobs) {
  if ($job.locale -eq 'zh-Hans') {
    $synth.SelectVoice($zhVoice.VoiceInfo.Name)
  } else {
    $synth.SelectVoice($enVoice.VoiceInfo.Name)
  }
  $synth.SetOutputToWaveFile($job.rawPath, $fmt)
  $synth.Speak($job.text)
}
$synth.SetOutputToNull()
$synth.Dispose()

$meta = @{
  enVoice = $enVoice.VoiceInfo.Name
  enCulture = $enVoice.VoiceInfo.Culture.Name
  zhVoice = $zhVoice.VoiceInfo.Name
  zhCulture = $zhVoice.VoiceInfo.Culture.Name
}
$meta | ConvertTo-Json | Set-Content -Encoding UTF8 '${outMetaPath.replace(/'/g, "''")}'
`;
  fs.writeFileSync(psPath, '\uFEFF' + psScript, 'utf8');

  try {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath],
      { stdio: 'pipe', maxBuffer: 16 * 1024 * 1024 }
    );
    return JSON.parse(fs.readFileSync(outMetaPath, 'utf8').replace(/^\uFEFF/, ''));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function synthesizeUnixLocalTts(jobs) {
  const plat = process.platform;
  for (const job of jobs) {
    if (plat === 'darwin') {
      const aiff = `${job.rawPath}.aiff`;
      const voice = job.locale === 'zh-Hans' ? 'Tingting' : 'Samantha';
      execFileSync('say', ['-v', voice, '-o', aiff, job.text]);
      execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', aiff, job.rawPath]);
      fs.rmSync(aiff, { force: true });
    } else {
      const voice = job.locale === 'zh-Hans' ? 'cmn' : 'en';
      execFileSync('espeak-ng', ['-v', voice, '-s', '155', '-w', job.rawPath, job.text]);
    }
  }
  return {
    enVoice: plat === 'darwin' ? 'macOS-Samantha' : 'espeak-ng-en',
    enCulture: 'en',
    zhVoice: plat === 'darwin' ? 'macOS-Tingting' : 'espeak-ng-cmn',
    zhCulture: 'zh-Hans',
  };
}

function summarizeStats(items) {
  if (items.length === 0) {
    return { count: 0, totalBytes: 0, fat32Bytes4k: 0, minDurationMs: 0, meanDurationMs: 0, maxDurationMs: 0, maxBytes: 0 };
  }
  let totalBytes = 0;
  let fat32Bytes4k = 0;
  let minDur = Infinity;
  let maxDur = 0;
  let sumDur = 0;
  let maxBytes = 0;
  for (const x of items) {
    totalBytes += x.bytes;
    fat32Bytes4k += Math.ceil(x.bytes / 4096) * 4096;
    if (x.durationMs < minDur) minDur = x.durationMs;
    if (x.durationMs > maxDur) maxDur = x.durationMs;
    if (x.bytes > maxBytes) maxBytes = x.bytes;
    sumDur += x.durationMs;
  }
  return {
    count: items.length,
    totalBytes,
    totalMiB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    fat32Bytes4k,
    fat32MiB: Number((fat32Bytes4k / (1024 * 1024)).toFixed(2)),
    minDurationMs: minDur,
    meanDurationMs: Math.round(sumDur / items.length),
    maxDurationMs: maxDur,
    maxBytes,
  };
}

export function runAudioPackTool(opts = {}) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = opts.rootDir ?? path.resolve(__dirname, '..');
  const outDir = opts.outDir ?? path.join(rootDir, 'dist', 'audio-pack');
  const mode = opts.mode ?? 'manifest';
  const verify = Boolean(opts.verify);
  const syncLittleFs = Boolean(opts.syncLittleFs);
  const writeReport = Boolean(opts.writeReport);

  if (mode === 'tone-stubs') {
    throw new Error('tone-stubs mode was removed in v0.4.1; use --mode=local-tts for real offline speech synthesis.');
  }

  const vocab = JSON.parse(fs.readFileSync(path.join(rootDir, 'shared', 'vocabulary.json'), 'utf8'));
  const tr = JSON.parse(fs.readFileSync(path.join(rootDir, 'shared', 'locales', 'vocab-translations.json'), 'utf8'));
  const entries = collectAudioEntries(vocab, tr);

  fs.mkdirSync(outDir, { recursive: true });
  const existingManifestPath = path.join(outDir, 'manifest.json');
  let voiceMeta = fs.existsSync(existingManifestPath)
    ? JSON.parse(fs.readFileSync(existingManifestPath, 'utf8'))?.synthesisVoices ?? null
    : null;
  let generated = 0;

  if (syncLittleFs) {
    fs.rmSync(path.join(rootDir, 'firmware', 'cores3', 'data', 'aac', 'audio'), {
      recursive: true,
      force: true,
    });
  }

  if (mode === 'local-tts' || mode === 'sapi') {
    const jobs = [];
    for (const e of entries) {
      const enDest = path.join(outDir, e.enRelPath);
      const zhDest = path.join(outDir, e.zhRelPath);
      fs.mkdirSync(path.dirname(enDest), { recursive: true });
      fs.mkdirSync(path.dirname(zhDest), { recursive: true });
      jobs.push({ id: e.id, locale: 'en', text: e.enText, destPath: enDest, rawPath: `${enDest}.raw.wav` });
      jobs.push({ id: e.id, locale: 'zh-Hans', text: e.zhText, destPath: zhDest, rawPath: `${zhDest}.raw.wav` });
    }

    voiceMeta =
      process.platform === 'win32'
        ? synthesizeWindowsBatchSapi(jobs)
        : synthesizeUnixLocalTts(jobs);

    for (const job of jobs) {
      const rawBuf = fs.readFileSync(job.rawPath);
      const normalized = normalizeAndTrimSpeechWav(rawBuf);
      fs.writeFileSync(job.destPath, normalized);
      fs.rmSync(job.rawPath, { force: true });
      generated++;
    }
  }

  let verified = 0;
  const failures = [];
  const enMetrics = [];
  const zhMetrics = [];
  const littleFsMetrics = [];

  if (verify || mode === 'local-tts' || mode === 'sapi') {
    for (const e of entries) {
      for (const [loc, rel] of [
        ['en', e.enRelPath],
        ['zh-Hans', e.zhRelPath],
      ]) {
        const filePath = path.join(outDir, rel);
        if (!fs.existsSync(filePath)) {
          failures.push({ rel, reason: 'Missing WAV file' });
          continue;
        }
        const buf = fs.readFileSync(filePath);
        const check = validateWavBuffer(buf, { requireSpeechWaveform: true });
        if (!check.ok) {
          failures.push({ rel, reason: check.reason });
        } else {
          verified++;
          if (loc === 'en') enMetrics.push(check);
          else zhMetrics.push(check);
          if (e.tier === 'LITTLEFS_CORE') {
            littleFsMetrics.push(check);
            if (syncLittleFs) {
              const lfsDest = path.join(rootDir, 'firmware', 'cores3', 'data', rel);
              fs.mkdirSync(path.dirname(lfsDest), { recursive: true });
              fs.writeFileSync(lfsDest, buf);
            }
          }
        }
      }
    }
  }

  const storageSummary = {
    en: summarizeStats(enMetrics),
    zhHans: summarizeStats(zhMetrics),
    combinedMicroSd: summarizeStats([...enMetrics, ...zhMetrics]),
    littleFsCoreTier: {
      ...summarizeStats(littleFsMetrics),
      budgetBytes: CORES3_LITTLEFS_BUDGET_BYTES,
      fitsInternalFlashLittleFs:
        littleFsMetrics.reduce((a, b) => a + b.bytes, 0) <= CORES3_LITTLEFS_BUDGET_BYTES,
    },
    psramClipCapBytes: CORES3_WAV_MAX_BYTES,
  };

  const manifest = {
    version: '0.4.1',
    targetHardware: 'M5Stack CoreS3 (16kHz 16-bit mono canonical 44B RIFF/WAVE PCM, <= 320 KB PSRAM/clip)',
    synthesisVoices: voiceMeta,
    locales: ['en', 'zh-Hans'],
    entryCountPerLocale: entries.length,
    totalClips: entries.length * 2,
    sdLayoutRoot: '/aac/audio/<locale>/<phraseId>.wav',
    storageSummary,
    entries,
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  if (writeReport) {
    const report = {
      version: '0.4.1',
      generatedBy: 'scripts/build-audio-pack.mjs (offline local OS TTS, zero tone stubs)',
      wavSpec: {
        headerBytes: 44,
        fmtChunkBytes: 16,
        audioFormat: 'PCM_S16LE',
        sampleRateHz: CORES3_SAMPLE_RATE,
        channels: CORES3_CHANNELS,
        bitsPerSample: CORES3_BITS_PER_SAMPLE,
        maxPsramBufferBytes: CORES3_WAV_MAX_BYTES,
      },
      voices: voiceMeta,
      entryCountPerLocale: entries.length,
      totalClips: entries.length * 2,
      verifiedClips: verified,
      failedClips: failures.length,
      storageSummary,
      deploymentGuidance: {
        microSdFullPack: 'Copy dist/audio-pack/aac/ to microSD root (/aac/audio/en/*.wav and /aac/audio/zh-Hans/*.wav) for 100% offline speech across all 568 bilingual clips (~53.15 MiB).',
        internalLittleFsCorePack: `firmware/cores3/data/aac/audio/ bundles the ${littleFsMetrics.length}-clip bilingual Quick Talk, Urgent Needs & Repair survival tier (< 2.5 MiB) for internal 16 MB Flash fallback when no microSD card is inserted.`,
      },
    };
    fs.writeFileSync(
      path.join(rootDir, 'shared', 'audio-pack-report.json'),
      JSON.stringify(report, null, 2) + '\n',
      'utf8'
    );
  }

  return {
    outDir,
    mode,
    voices: voiceMeta,
    entryCount: entries.length,
    totalClips: entries.length * 2,
    generated,
    verified,
    failures,
    storageSummary,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'manifest';
  const outArg = args.find((a) => a.startsWith('--out='))?.split('=')[1];
  const verify = args.includes('--verify');
  const syncLittleFs = args.includes('--sync-littlefs');
  const writeReport = args.includes('--write-report');
  const res = runAudioPackTool({
    mode: modeArg,
    outDir: outArg,
    verify,
    syncLittleFs,
    writeReport,
  });
  console.log(JSON.stringify(res, null, 2));
  if (res.failures.length > 0) process.exit(1);
}
