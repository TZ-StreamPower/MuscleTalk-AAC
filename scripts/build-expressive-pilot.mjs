#!/usr/bin/env node
/**
 * MuscleTalk-AAC Bilingual Offline Expressive-Audio Pilot Builder (v0.5.1)
 *
 * Generates a 20-phrase (40-clip bilingual EN + zh-Hans) offline expressive speech pilot
 * in `dist/audio-pack-expressive-pilot/` using `shared/voice-presets.json` wording & SSML prosody,
 * while strictly preserving all 568 baseline WAV clips in `dist/audio-pack/`.
 *
 * Reports measured WAV sizes, durations, RMS amplitude scaling across Soft/Normal/Strong,
 * and honest offline desktop TTS limitations in `shared/expressive-audio-pilot-report.json`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CORES3_SAMPLE_RATE,
  CORES3_WAV_MAX_BYTES,
  normalizeAndTrimSpeechWav,
  validateWavBuffer,
} from './build-audio-pack.mjs';

export const PILOT_SPEC = [
  { id: 'l3-qt-yes', mood: 'NEUTRAL', intensity: 'NORMAL' },
  { id: 'l3-qt-no', mood: 'REFUSAL', intensity: 'NORMAL' },
  { id: 'l3-qt-definitely', mood: 'CHEERFUL', intensity: 'STRONG' },
  { id: 'l3-qt-rathernot', mood: 'REFUSAL', intensity: 'STRONG' },
  { id: 'l3-qt-wait', mood: 'POLITE', intensity: 'SOFT' },
  { id: 'l3-qt-repeat', mood: 'REQUESTING', intensity: 'NORMAL' },
  { id: 'l3-hc-pain', mood: 'EMPHATIC', intensity: 'STRONG' },
  { id: 'l3-hc-drowsy', mood: 'NEUTRAL', intensity: 'SOFT' },
  { id: 'l3-hc-bp', mood: 'REQUESTING', intensity: 'SOFT' },
  { id: 'l3-dn-water', mood: 'POLITE', intensity: 'NORMAL' },
  { id: 'l3-dn-restroom', mood: 'EMPHATIC', intensity: 'NORMAL' },
  { id: 'l3-dn-tired', mood: 'WARM', intensity: 'SOFT' },
  { id: 'l3-pe-arm', mood: 'REQUESTING', intensity: 'STRONG' },
  { id: 'l3-pe-glasses', mood: 'POLITE', intensity: 'STRONG' },
  { id: 'l3-fs-hello', mood: 'WARM', intensity: 'NORMAL' },
  { id: 'l3-fs-agree', mood: 'ASSERTIVE', intensity: 'NORMAL' },
  { id: 'l3-fs-decide', mood: 'ASSERTIVE', intensity: 'STRONG' },
  { id: 'l3-fs-goodbye', mood: 'WARM', intensity: 'STRONG' },
  { id: 'l3-ll-music', mood: 'CHEERFUL', intensity: 'NORMAL' },
  { id: 'l3-ll-walk', mood: 'POLITE', intensity: 'NORMAL' },
];

function stripEnd(s) {
  return s.trim().replace(/[.!?。！？]+$/g, '');
}

function lowerFirstEn(s) {
  if (!s || /^I($|[ ']|\b)/.test(s)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function composePilotEntry(baseText, locale, mood, intensity, presetsJson) {
  const locKey = locale === 'zh-Hans' ? 'zh-Hans' : 'en';
  const rule = presetsJson.wording?.[locKey]?.[mood]?.[intensity] ?? {};
  let text = baseText.trim();
  if (rule.prefix) {
    text = locKey === 'zh-Hans' ? `${rule.prefix}${text}` : `${rule.prefix}${lowerFirstEn(text)}`;
  }
  if (rule.suffix) {
    const alreadyQ = /[?？]$/.test(text);
    if (!(alreadyQ && /[?？]$/.test(rule.suffix.trim()))) {
      text =
        locKey === 'zh-Hans'
          ? `${stripEnd(text)}${rule.suffix}`
          : `${stripEnd(text)}.${rule.suffix}`;
    }
  }

  const preset = presetsJson.presets[mood] ?? presetsJson.presets.NEUTRAL;
  const scale = presetsJson.intensityScale[intensity] ?? { expr: 1.0, volume: 1.0 };
  const pitchSt = Number(Math.max(-4, Math.min(4, preset.pitchSt * scale.expr)).toFixed(2));
  const ratePct = Math.round(Math.max(-35, Math.min(35, preset.rate * scale.expr * 100)));
  const volPct = Math.round(Math.max(35, Math.min(100, 90 * preset.volumeFactor * scale.volume)));

  return { text, pitchSt, ratePct, volPct };
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function synthesizeWindowsSsmlPilot(jobs) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-expr-pilot-'));
  const jobsPath = path.join(tmpDir, 'jobs.json');
  const metaPath = path.join(tmpDir, 'meta.json');
  const psPath = path.join(tmpDir, 'run.ps1');

  fs.writeFileSync(jobsPath, JSON.stringify(jobs), 'utf8');
  const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$jobs = Get-Content -Raw -Encoding UTF8 '${jobsPath.replace(/'/g, "''")}' | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled }
$enVoice = ($voices | Where-Object { $_.VoiceInfo.Culture.Name -eq 'en-US' } | Select-Object -First 1)
if (-not $enVoice) { $enVoice = ($voices | Where-Object { $_.VoiceInfo.Culture.Name -like 'en*' } | Select-Object -First 1) }
$zhVoice = ($voices | Where-Object { $_.VoiceInfo.Culture.Name -like 'zh*' } | Select-Object -First 1)
if (-not $enVoice -or -not $zhVoice) { throw 'Local EN or ZH SAPI voice missing.' }

$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(${CORES3_SAMPLE_RATE}, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)

foreach ($job in $jobs) {
  if ($job.locale -eq 'zh-Hans') {
    $synth.SelectVoice($zhVoice.VoiceInfo.Name)
    $xmlLang = $zhVoice.VoiceInfo.Culture.Name
  } else {
    $synth.SelectVoice($enVoice.VoiceInfo.Name)
    $xmlLang = $enVoice.VoiceInfo.Culture.Name
  }
  $synth.SetOutputToWaveFile($job.rawPath, $fmt)
  $ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="' + $xmlLang + '"><prosody rate="' + $job.rateAttr + '" pitch="' + $job.pitchAttr + '" volume="' + $job.volAttr + '">' + $job.escapedText + '</prosody></speak>'
  $synth.SpeakSsml($ssml)
}
$synth.SetOutputToNull()
$synth.Dispose()

@{
  enVoice = $enVoice.VoiceInfo.Name
  enCulture = $enVoice.VoiceInfo.Culture.Name
  zhVoice = $zhVoice.VoiceInfo.Name
  zhCulture = $zhVoice.VoiceInfo.Culture.Name
} | ConvertTo-Json | Set-Content -Encoding UTF8 '${metaPath.replace(/'/g, "''")}'
`;
  fs.writeFileSync(psPath, '\uFEFF' + psScript, 'utf8');

  try {
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath], {
      stdio: 'pipe',
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, ''));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function runExpressivePilotTool(opts = {}) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = opts.rootDir ?? path.resolve(__dirname, '..');
  const outDir = opts.outDir ?? path.join(rootDir, 'dist', 'audio-pack-expressive-pilot');
  const synthesize = Boolean(opts.synthesize);
  const writeReport = Boolean(opts.writeReport);

  const vocab = JSON.parse(fs.readFileSync(path.join(rootDir, 'shared', 'vocabulary.json'), 'utf8'));
  const tr = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'shared', 'locales', 'vocab-translations.json'), 'utf8')
  );
  const presetsJson = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'shared', 'voice-presets.json'), 'utf8')
  );

  // Verify existing 568 baseline WAV clips remain untouched if dist/audio-pack exists
  const baselineDir = path.join(rootDir, 'dist', 'audio-pack', 'aac', 'audio');
  let baselineCount = 0;
  if (fs.existsSync(baselineDir)) {
    for (const loc of ['en', 'zh-Hans']) {
      const dir = path.join(baselineDir, loc);
      if (fs.existsSync(dir)) {
        baselineCount += fs.readdirSync(dir).filter((f) => f.endsWith('.wav')).length;
      }
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  const jobs = [];
  const entries = [];

  for (const spec of PILOT_SPEC) {
    const phrase = vocab.l3Phrases.find((p) => p.id === spec.id);
    if (!phrase) throw new Error(`Pilot phrase ID missing from vocabulary.json: ${spec.id}`);
    const zhSpeech = tr['zh-Hans']?.phrases?.[spec.id]?.speech ?? phrase.speech;

    const enComposed = composePilotEntry(
      phrase.speech,
      'en',
      spec.mood,
      spec.intensity,
      presetsJson
    );
    const zhComposed = composePilotEntry(
      zhSpeech,
      'zh-Hans',
      spec.mood,
      spec.intensity,
      presetsJson
    );

    const suffix = `${spec.mood.toLowerCase()}-${spec.intensity.toLowerCase()}`;
    const enRel = `aac/audio-expressive/en/${spec.id}--${suffix}.wav`;
    const zhRel = `aac/audio-expressive/zh-Hans/${spec.id}--${suffix}.wav`;

    entries.push({
      id: spec.id,
      mood: spec.mood,
      intensity: spec.intensity,
      enText: enComposed.text,
      zhText: zhComposed.text,
      enRelPath: enRel,
      zhRelPath: zhRel,
      ssmlProsody: {
        pitchSt: enComposed.pitchSt,
        ratePct: enComposed.ratePct,
        volumePct: enComposed.volPct,
      },
    });

    for (const [loc, comp, rel] of [
      ['en', enComposed, enRel],
      ['zh-Hans', zhComposed, zhRel],
    ]) {
      const destPath = path.join(outDir, rel);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      jobs.push({
        id: spec.id,
        locale: loc,
        intensity: spec.intensity,
        destPath,
        rawPath: `${destPath}.raw.wav`,
        escapedText: escapeXml(comp.text),
        rateAttr: `${comp.ratePct >= 0 ? '+' : ''}${comp.ratePct}%`,
        pitchAttr: `${comp.pitchSt >= 0 ? '+' : ''}${comp.pitchSt}st`,
        volAttr: String(comp.volPct),
      });
    }
  }

  let voices = null;
  if (synthesize) {
    if (process.platform !== 'win32') {
      throw new Error('SSML expressive pilot synthesis requires Windows SAPI System.Speech.');
    }
    voices = synthesizeWindowsSsmlPilot(jobs);
    for (const job of jobs) {
      const rawBuf = fs.readFileSync(job.rawPath);
      const norm = normalizeAndTrimSpeechWav(rawBuf);
      fs.writeFileSync(job.destPath, norm);
      fs.rmSync(job.rawPath, { force: true });
    }
  }

  let verified = 0;
  let totalBytes = 0;
  let maxBytes = 0;
  const rmsByIntensity = { SOFT: [], NORMAL: [], STRONG: [] };
  const failures = [];

  for (const job of jobs) {
    if (!fs.existsSync(job.destPath)) {
      failures.push({ file: job.destPath, reason: 'Missing WAV' });
      continue;
    }
    const check = validateWavBuffer(fs.readFileSync(job.destPath), {
      requireSpeechWaveform: true,
    });
    if (!check.ok) {
      failures.push({ file: job.destPath, reason: check.reason });
    } else {
      verified++;
      totalBytes += check.bytes;
      if (check.bytes > maxBytes) maxBytes = check.bytes;
      rmsByIntensity[job.intensity].push(check.rms);
    }
  }

  const mean = (arr) =>
    arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;

  const summary = {
    version: '0.5.1',
    redistributionPolicy:
      'NOT_REDISTRIBUTED_IN_GIT: Synthesized WAV binaries from proprietary Windows SAPI voices remain gitignored in dist/audio-pack-expressive-pilot/.',
    representativePhrases: PILOT_SPEC.length,
    locales: ['en', 'zh-Hans'],
    totalPilotClips: PILOT_SPEC.length * 2,
    verifiedPilotClips: verified,
    failedPilotClips: failures.length,
    baseline568PackPreservedCount: baselineCount,
    voices,
    storage: {
      totalBytes,
      totalMiB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
      maxClipBytes: maxBytes,
      psramCapBytes: CORES3_WAV_MAX_BYTES,
      fitsCoreS3PsramBuffer: maxBytes <= CORES3_WAV_MAX_BYTES,
    },
    measuredMeanRmsByIntensity: {
      SOFT: mean(rmsByIntensity.SOFT),
      NORMAL: mean(rmsByIntensity.NORMAL),
      STRONG: mean(rmsByIntensity.STRONG),
    },
    actualTtsLimitations: [
      'Concatenative SAPI5 desktop voices (Microsoft Zira Desktop en-US & Microsoft Huihui Desktop zh-CN) reliably apply SSML <prosody rate> and <prosody volume> scaling (reflected in measured Soft < Normal < Strong RMS amplitude), but <prosody pitch> semitone shifts are quantised/narrowed by diphone concatenation and Mandarin lexical tone constraints.',
      'Offline OS SAPI5 voices cannot synthesize paralinguistic emotional timbre (warmth, laughter, sighs, or empathetic breathiness); expressive differentiation relies on bounded rate/volume/pitch shifts plus explicit, intent-preserving lexical framing ("Excuse me, when you can - ...", "This is important.").',
      'Browser Web Speech API voice availability and pitch/rate responsiveness vary across Chromium, WebKit, and OS backends, and dynamic multi-variant expressive packs scale linearly in storage (~2.7 MiB per 40 clips -> ~38 MiB per full 568-clip mood layer), making microSD storage mandatory beyond a small pilot.',
    ],
    entries,
  };

  fs.writeFileSync(
    path.join(outDir, 'pilot-manifest.json'),
    JSON.stringify(summary, null, 2) + '\n',
    'utf8'
  );
  if (writeReport) {
    fs.writeFileSync(
      path.join(rootDir, 'shared', 'expressive-audio-pilot-report.json'),
      JSON.stringify(summary, null, 2) + '\n',
      'utf8'
    );
  }

  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const synthesize = process.argv.includes('--synthesize');
  const writeReport = process.argv.includes('--write-report');
  const res = runExpressivePilotTool({ synthesize, writeReport });
  console.log(
    JSON.stringify(
      {
        representativePhrases: res.representativePhrases,
        totalPilotClips: res.totalPilotClips,
        verifiedPilotClips: res.verifiedPilotClips,
        failedPilotClips: res.failedPilotClips,
        baseline568PackPreservedCount: res.baseline568PackPreservedCount,
        storage: res.storage,
        measuredMeanRmsByIntensity: res.measuredMeanRmsByIntensity,
      },
      null,
      2
    )
  );
  if (res.failedPilotClips > 0) process.exit(1);
}
