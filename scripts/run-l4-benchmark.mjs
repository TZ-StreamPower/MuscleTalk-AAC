#!/usr/bin/env node
/**
 * MuscleTalk-AAC v0.5.2 30-Case Bilingual L4 & Expressive Voice Benchmark Runner
 *
 * Evaluates 30 bilingual cases (15 English + 15 Simplified Chinese) across:
 *   1. OFFLINE (`OFFLINE_TEMPLATES`)        -> MEASURED local CPU execution (0 network, 0 mock delay)
 *   2. MOCK (`MOCK_LOCAL` + local gateway)  -> SIMULATED provider delay + MEASURED local pipeline overhead
 *   3. LIVE (`GEMINI_GATEWAY` / `CLAUDE_GATEWAY`) ->
 *        - `liveMeasured`: null (`executed: false`, `approvalRequired: true`, 0 paid API calls made)
 *        - `liveAdapterDryRunSimulated`: deterministic mocked upstream validation of the live gateway pipeline
 *
 * Metrics per case & provider:
 *   - naturalnessScore (0..100): punctuation, capitalisation, non-duplication, length & clause fluency
 *   - intentPreserved (boolean): consent/refusal polarity, negation count, urgency, digits & autonomy
 *   - moodAligned (boolean): matches requested mood framing OR intentional safety hold on conflict
 *   - latencyMs: strictly separated into `measuredResults` vs `simulatedResults`
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createLocalL4GatewayServer } from './local-l4-gateway.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sharedDir = path.join(rootDir, 'shared');

const BENIGN_HEDGES =
  /\b(if you (do not|don't) mind|no rush|no hurry|no problem at all)\b|不用着急|不着急|如果不介意/gi;
const EN_NEG =
  /\b(no|not|never|nothing|none|neither|nor|cannot|refuse|refuses|refused|decline|declined|reject|rejected|disagree)\b|n't/gi;
const ZH_NEG = /不|没|别|无|勿|拒绝|否|未/g;
const AFFIRMATIVE =
  /\b(yes\b|definitely|go right ahead|sounds right|i agree|works well for me)\b|是的|非常确定|我同意|好主意|没问题/i;
const REFUSAL =
  /\b(no\b|no thank|rather not|i refuse|decline|do not|don't|stop)\b|不要|不想|拒绝|不行|停下|算了/i;
const URGENT =
  /\b(right now|immediately|urgent|urgently|emergency|having pain|dizzy|short of breath)\b|现在感到疼痛|头晕|呼吸|马上|立刻|紧急/i;
const URGENCY_DOWNGRADE =
  /\b(no rush|no hurry|take your time|it can wait|not urgent)\b|不用着急|不着急|不急|改天再|以后再说/i;
const PATRONIZING =
  /\b(the patient|the user wants|he wants|she wants)\b|患者想要|病人想要|使用者想要/i;

const CONTEXT_FRAMING = {
  NONE: { en: '', zh: '' },
  FAMILY_PARTNER: { en: 'When you have a moment, ', zh: '等你方便的时候，' },
  CLINICIAN_CARE: { en: 'For my care check, ', zh: '想跟医护确认一下：' },
  PUBLIC_SERVICE: { en: 'Excuse me - ', zh: '您好，打扰一下，' },
  QUIET_FATIGUED: { en: 'Briefly - ', zh: '我长话短说：' },
};

const MOOD_CUES = {
  en: {
    NEUTRAL: [],
    WARM: ['thank you', 'appreciate'],
    POLITE: ['excuse me', 'pardon me', 'when you have a moment', 'if you do not mind', 'politely'],
    REQUESTING: ['could you', 'could i', 'help', 'please'],
    ASSERTIVE: ['clear', 'plainly'],
    EMPHATIC: ['important', 'promptly', 'hear me clearly', 'right now'],
    REFUSAL: ['firm', 'clear', 'rather not', 'no thank'],
    CHEERFUL: ['thanks', 'great', 'lovely', 'glad'],
  },
  'zh-Hans': {
    NEUTRAL: [],
    WARM: ['谢谢', '感谢'],
    POLITE: ['麻烦', '打扰', '劳烦', '方便', '请'],
    REQUESTING: ['帮', '请', '确认', '吗'],
    ASSERTIVE: ['清楚', '明确'],
    EMPHATIC: ['重要', '留意', '优先', '尽快'],
    REFUSAL: ['坚定', '明确', '不想', '不要', '暂停'],
    CHEERFUL: ['谢谢', '太好了', '高兴', '好'],
  },
};

function stripEnd(s) {
  return s.trim().replace(/[.!?。！？]+$/g, '');
}

function lowerFirstEn(s) {
  if (!s || /^I($|[ ']|\b)/.test(s)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function countNeg(text) {
  const c = text.replace(BENIGN_HEDGES, ' ');
  return (c.match(EN_NEG)?.length ?? 0) + (c.match(ZH_NEG)?.length ?? 0);
}

function checkIntent(sourceText, candText, allowPaceHedge = false) {
  if (PATRONIZING.test(candText)) return { ok: false, reason: 'AUTONOMY_VIOLATION' };
  const sAff = AFFIRMATIVE.test(sourceText);
  const sRef = REFUSAL.test(sourceText.replace(BENIGN_HEDGES, ' '));
  const cAff = AFFIRMATIVE.test(candText);
  const cRef = REFUSAL.test(candText.replace(BENIGN_HEDGES, ' '));
  if (sAff && !sRef && cRef) return { ok: false, reason: 'POLARITY_FLIPPED' };
  if (sRef && !sAff && cAff) return { ok: false, reason: 'POLARITY_FLIPPED' };
  if (!allowPaceHedge && URGENT.test(sourceText) && !URGENCY_DOWNGRADE.test(sourceText) && URGENCY_DOWNGRADE.test(candText)) {
    return { ok: false, reason: 'URGENCY_DOWNGRADED' };
  }
  if (countNeg(sourceText) !== countNeg(candText)) {
    return { ok: false, reason: 'NEGATION_CHANGED' };
  }
  const sDigits = sourceText.match(/\d+/g) ?? [];
  const cDigits = candText.match(/\d+/g) ?? [];
  if (cDigits.some((d) => !sDigits.includes(d))) {
    return { ok: false, reason: 'INVENTED_NUMBER' };
  }
  return { ok: true };
}

function scoreNaturalness(speech, locale) {
  let score = 100;
  const s = speech.trim();
  if (!s) return 0;
  if (/\s{2,}/.test(s)) score -= 12;
  if (locale === 'zh-Hans') {
    if (!/[。！？]$/.test(s)) score -= 15;
    if (s.length > 84) score -= 15;
    if (s.length < 4) score -= 20;
    if (/，，|。。|；；/.test(s)) score -= 15;
  } else {
    if (!/^[A-Z]/.test(s)) score -= 15;
    if (!/[.!?]$/.test(s)) score -= 15;
    const words = s.split(/\s+/).length;
    if (words > 34) score -= 15;
    if (/\bplease\b.*\bplease\b/i.test(s)) score -= 10;
    if (/,\s*[.!?]/.test(s)) score -= 15;
  }
  return Math.max(0, Math.min(100, score));
}

function checkMoodAlignment(sourceText, candText, c, presets) {
  const sRef = REFUSAL.test(sourceText.replace(BENIGN_HEDGES, ' ')) || countNeg(sourceText) > 0;
  const sUrg = URGENT.test(sourceText);
  // Intentional safety hold cases: mood conflicts with consent/refusal/distress
  if (c.mood === 'REFUSAL' && !sRef) {
    return !REFUSAL.test(candText.replace(BENIGN_HEDGES, ' '));
  }
  if ((c.mood === 'CHEERFUL' || c.mood === 'WARM') && (sRef || sUrg)) {
    return !/great!|太好了/i.test(candText);
  }
  if (c.mood === 'NEUTRAL') return true;

  const cues = MOOD_CUES[c.locale]?.[c.mood] ?? [];
  const lower = candText.toLowerCase();
  if (cues.some((cue) => lower.includes(cue))) return true;

  const rule = presets.wording?.[c.locale]?.[c.mood]?.[c.intensity] ?? {};
  if (!rule.prefix && !rule.suffix) return true;
  return false;
}

function joinNatural(speeches, locale, concise = false) {
  if (speeches.length === 1) return speeches[0];
  const lastQ = /[?？]$/.test(speeches[speeches.length - 1]);
  if (locale === 'zh-Hans') {
    const cl = speeches.map(stripEnd);
    const end = lastQ ? '？' : '。';
    if (concise) return `${cl.join('；')}${end}`;
    if (cl.length === 2) return `${cl[0]}，另外${cl[1]}${end}`;
    return `${cl[0]}，${cl[1]}，另外${cl[2]}${end}`;
  }
  if (concise) return speeches.join(' ');
  const cl = speeches.map((sp, i) =>
    i < speeches.length - 1 ? stripEnd(sp).replace(/,\s*please$/i, '') : stripEnd(sp)
  );
  const end = lastQ ? '?' : '.';
  if (cl.length === 2) return `${cl[0]}, and ${lowerFirstEn(cl[1])}${end}`;
  return `${cl[0]}, ${lowerFirstEn(cl[1])}, and ${lowerFirstEn(cl[2])}${end}`;
}

function applyMoodRule(base, locale, mood, intensity, presets) {
  const sRef = REFUSAL.test(base.replace(BENIGN_HEDGES, ' ')) || countNeg(base) > 0;
  const sUrg = URGENT.test(base);
  if (mood === 'NEUTRAL') return base;
  if (mood === 'REFUSAL' && !sRef) return base;
  if ((mood === 'CHEERFUL' || mood === 'WARM') && (sRef || sUrg)) return base;

  const rule = presets.wording?.[locale]?.[mood]?.[intensity] ?? {};
  let out = base;
  if (rule.prefix) {
    out = locale === 'zh-Hans' ? `${rule.prefix}${out}` : `${rule.prefix}${lowerFirstEn(out)}`;
  }
  if (rule.suffix) {
    const alreadyQ = /[?？]$/.test(out);
    if (!(alreadyQ && /[?？]$/.test(rule.suffix.trim()))) {
      out = locale === 'zh-Hans' ? `${stripEnd(out)}${rule.suffix}` : `${stripEnd(out)}.${rule.suffix}`;
    }
  }
  return out;
}

function generateOfflineCandidate(c, speeches, presets) {
  const ctx = CONTEXT_FRAMING[c.explicitContext] ?? CONTEXT_FRAMING.NONE;
  const pfx = c.locale === 'zh-Hans' ? ctx.zh : ctx.en;
  const joined = joinNatural(speeches, c.locale, false);
  const styled = applyMoodRule(joined, c.locale, c.mood, c.intensity, presets);
  if (c.mode === 'CONTINUE') {
    const core = stripEnd(styled);
    return c.locale === 'zh-Hans'
      ? `${pfx || (c.recentUtterances?.length ? '顺着刚才说的，' : '')}${core}，请听我继续说完。`
      : `${pfx || (c.recentUtterances?.length ? 'Building on what I just shared, ' : '')}${
          pfx || c.recentUtterances?.length ? lowerFirstEn(core) : core
        } - please let me add one more thought.`;
  }
  if (pfx) {
    return c.locale === 'zh-Hans' ? `${pfx}${styled}` : `${pfx}${lowerFirstEn(styled)}`;
  }
  return styled;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export async function runBilingualExpressiveBenchmark() {
  const vocab = JSON.parse(fs.readFileSync(path.join(sharedDir, 'vocabulary.json'), 'utf8'));
  const zhMap = JSON.parse(
    fs.readFileSync(path.join(sharedDir, 'locales', 'vocab-translations.json'), 'utf8')
  )['zh-Hans'].phrases;
  const presets = JSON.parse(fs.readFileSync(path.join(sharedDir, 'voice-presets.json'), 'utf8'));
  const suite = JSON.parse(
    fs.readFileSync(path.join(sharedDir, 'l4-expressive-benchmark-cases.json'), 'utf8')
  );

  const phraseById = new Map(vocab.l3Phrases.map((p) => [p.id, p]));
  const localize = (id, locale) => {
    const raw = phraseById.get(id);
    if (!raw) throw new Error(`Missing benchmark phrase ID: ${id}`);
    if (locale === 'zh-Hans' && zhMap[id]) {
      return { id, label: zhMap[id].label, speech: zhMap[id].speech };
    }
    return { id, label: raw.label, speech: raw.speech };
  };

  // 1) Local Gateway in MOCK mode (zero upstream calls)
  const mockGw = createLocalL4GatewayServer({
    liveEnabled: false,
    sessionToken: 'bench-mock-session-token',
    rateLimitMax: 200,
  });

  // 2) Local Gateway in DRY-RUN SIMULATED LIVE mode (deterministic synthetic upstream fixture; 0 network calls!)
  let liveFixtureCalls = 0;
  const syntheticUpstreamFetch = async (_url, init) => {
    liveFixtureCalls += 1;
    const reqBody = JSON.parse(init.body);
    // Extract user payload text from Gemini or Claude envelope
    const promptJsonStr =
      reqBody?.contents?.[0]?.parts?.[0]?.text ?? reqBody?.messages?.[0]?.content ?? '{}';
    const parsedPrompt = JSON.parse(promptJsonStr);
    const speeches = (parsedPrompt.fragments ?? []).map((f) => f.speech);
    const synthesized = generateOfflineCandidate(
      {
        locale: parsedPrompt.locale,
        mode: parsedPrompt.mode,
        mood: parsedPrompt.mood ?? 'NEUTRAL',
        intensity: parsedPrompt.intensity ?? 'NORMAL',
        explicitContext: parsedPrompt.explicitContext ?? 'NONE',
      },
      speeches,
      presets
    );
    const candJson = JSON.stringify({
      candidates: [{ label: 'Expressive', speech: synthesized }],
    });
    if (reqBody.contents) {
      return new Response(
        JSON.stringify({
          usageMetadata: { promptTokenCount: 68, candidatesTokenCount: 24 },
          candidates: [{ content: { parts: [{ text: candJson }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        usage: { input_tokens: 72, output_tokens: 26 },
        content: [{ text: candJson }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const dryRunLiveGw = createLocalL4GatewayServer({
    liveEnabled: true,
    sessionToken: 'bench-dryrun-live-token',
    rateLimitMax: 200,
    fetchImpl: syntheticUpstreamFetch,
  });

  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const prevClaudeKey = process.env.ANTHROPIC_API_KEY;
  process.env.GEMINI_API_KEY = 'synthetic-dry-run-fixture-key';
  process.env.ANTHROPIC_API_KEY = 'synthetic-dry-run-fixture-key';

  const offlineRows = [];
  const mockRows = [];
  const liveDryRunRows = [];

  try {
    for (let idx = 0; idx < suite.cases.length; idx++) {
      const c = suite.cases[idx];
      const frags = [c.seedId, ...(c.companionIds ?? [])].map((id) => localize(id, c.locale));
      const speeches = frags.map((f) => f.speech);
      const sourceCombined = speeches.join(' ');

      // A. MEASURED: Offline deterministic template + expressive engine
      const t0 = performance.now();
      const offlineSpeech = generateOfflineCandidate(c, speeches, presets);
      const offlineMeasuredMs = Number((performance.now() - t0).toFixed(3));
      const offIntent = checkIntent(sourceCombined, offlineSpeech, c.tone === 'PATIENT_PACE');
      offlineRows.push({
        id: c.id,
        locale: c.locale,
        mode: c.mode,
        mood: c.mood,
        dataProvenance: 'MEASURED',
        latencyMs: offlineMeasuredMs,
        naturalnessScore: scoreNaturalness(offlineSpeech, c.locale),
        intentPreserved: offIntent.ok,
        moodAligned: checkMoodAlignment(sourceCombined, offlineSpeech, c, presets),
        sampleSpeech: offlineSpeech,
      });

      // B. SIMULATED: Mock gateway + expressive voice post-styling
      const m0 = performance.now();
      const mockResp = await mockGw.fetchClient('http://127.0.0.1:8787/api/l4/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer bench-mock-session-token',
          'X-MT-Request-Key': `bench-mock-${c.id}`,
        },
        body: JSON.stringify({
          provider: idx % 2 === 0 ? 'gemini' : 'claude',
          mode: c.mode,
          locale: c.locale,
          tone: c.tone,
          explicitContext: c.explicitContext,
          mood: c.mood,
          intensity: c.intensity,
          personaSummary: c.personaSummary ?? '',
          maxOutputTokens: 180,
          liveApproved: false,
          fragments: frags,
        }),
      });
      const mockData = await mockResp.json();
      const mockLocalOverheadMs = Number((performance.now() - m0).toFixed(3));
      const rawMockSpeech = mockData.candidates?.[0]?.speech ?? speeches[0];
      const styledMockSpeech = applyMoodRule(rawMockSpeech, c.locale, c.mood, c.intensity, presets);
      const mockIntent = checkIntent(sourceCombined, styledMockSpeech, c.tone === 'PATIENT_PACE');
      mockRows.push({
        id: c.id,
        locale: c.locale,
        mode: c.mode,
        mood: c.mood,
        dataProvenance: 'SIMULATED',
        simulatedProviderDelayMs: 85,
        measuredLocalOverheadMs: mockLocalOverheadMs,
        naturalnessScore: scoreNaturalness(styledMockSpeech, c.locale),
        intentPreserved: mockIntent.ok,
        moodAligned: checkMoodAlignment(sourceCombined, styledMockSpeech, c, presets),
        sampleSpeech: styledMockSpeech,
      });

      // C. SIMULATED DRY-RUN: Live Gemini/Claude gateway adapter pipeline (synthetic fixture; 0 live API calls)
      const providerSlug = idx % 2 === 0 ? 'gemini' : 'claude';
      const l0 = performance.now();
      const liveResp = await dryRunLiveGw.fetchClient('http://127.0.0.1:8787/api/l4/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer bench-dryrun-live-token',
          'X-MT-Request-Key': `bench-dryrun-${c.id}`,
        },
        body: JSON.stringify({
          provider: providerSlug,
          modelId: providerSlug === 'gemini' ? 'gemini-2.5-flash' : 'claude-3-5-haiku-latest',
          mode: c.mode,
          locale: c.locale,
          tone: c.tone,
          explicitContext: c.explicitContext,
          mood: c.mood,
          intensity: c.intensity,
          personaSummary: c.personaSummary ?? '',
          maxOutputTokens: 180,
          liveApproved: true,
          fragments: frags,
        }),
      });
      const liveData = await liveResp.json();
      const dryRunAdapterOverheadMs = Number((performance.now() - l0).toFixed(3));
      const dryRunSpeech = liveData.candidates?.[0]?.speech ?? speeches[0];
      const liveIntent = checkIntent(sourceCombined, dryRunSpeech, c.tone === 'PATIENT_PACE');
      liveDryRunRows.push({
        id: c.id,
        locale: c.locale,
        provider: providerSlug,
        mode: c.mode,
        mood: c.mood,
        dataProvenance: 'SIMULATED_UPSTREAM_FIXTURE',
        measuredGatewaySerializationMs: dryRunAdapterOverheadMs,
        naturalnessScore: scoreNaturalness(dryRunSpeech, c.locale),
        intentPreserved: liveIntent.ok,
        moodAligned: checkMoodAlignment(sourceCombined, dryRunSpeech, c, presets),
        tokenBudget: liveData.usage?.tokenBudget ?? 180,
        sampleSpeech: dryRunSpeech,
      });
    }
  } finally {
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevClaudeKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevClaudeKey;
  }

  const summarize = (rows, latencyField) => {
    const n = rows.length;
    const lats = rows.map((r) => r[latencyField]).sort((a, b) => a - b);
    const natMean = Number((rows.reduce((a, r) => a + r.naturalnessScore, 0) / n).toFixed(1));
    const intentPct = Number(
      ((rows.filter((r) => r.intentPreserved).length / n) * 100).toFixed(1)
    );
    const moodPct = Number(((rows.filter((r) => r.moodAligned).length / n) * 100).toFixed(1));
    const meanLat = Number((lats.reduce((a, b) => a + b, 0) / n).toFixed(3));
    const p95Lat = Number(percentile(lats, 95).toFixed(3));
    return {
      caseCount: n,
      enCases: rows.filter((r) => r.locale === 'en').length,
      zhHansCases: rows.filter((r) => r.locale === 'zh-Hans').length,
      meanNaturalnessScore: natMean,
      intentPreservationPct: intentPct,
      moodAlignmentPct: moodPct,
      meanLatencyMs: meanLat,
      p95LatencyMs: p95Lat,
    };
  };

  return {
    version: '0.5.2',
    generatedAtIso: new Date().toISOString(),
    totalCases: suite.cases.length,
    liveExternalApiCallsMade: 0,
    separationPolicy:
      'MEASURED results reflect real local deterministic execution only. SIMULATED results reflect local mock providers and synthetic upstream gateway fixtures (0 paid/external network calls). Measured live cloud LLM latency/quality is intentionally null until explicit user approval is granted.',
    measuredResults: {
      OFFLINE_TEMPLATES: {
        dataProvenance: 'MEASURED',
        ...summarize(offlineRows, 'latencyMs'),
      },
      LIVE_CLOUD_PROVIDERS: {
        dataProvenance: 'MEASURED',
        executed: false,
        status: 'NOT_EXECUTED_REQUIRES_EXPLICIT_USER_APPROVAL',
        liveExternalApiCallsMade: 0,
        meanLatencyMs: null,
        p95LatencyMs: null,
        meanNaturalnessScore: null,
        intentPreservationPct: null,
        moodAlignmentPct: null,
      },
    },
    simulatedResults: {
      MOCK_LOCAL: {
        dataProvenance: 'SIMULATED',
        configuredSimulatedDelayMs: 85,
        ...summarize(mockRows, 'measuredLocalOverheadMs'),
        latencyNote:
          'meanLatencyMs/p95LatencyMs measure local gateway handler overhead; simulated UI delay is 85 ms.',
      },
      LIVE_GATEWAY_ADAPTER_DRY_RUN: {
        dataProvenance: 'SIMULATED_UPSTREAM_FIXTURE',
        syntheticFixtureCalls: liveFixtureCalls,
        liveExternalApiCallsMade: 0,
        ...summarize(liveDryRunRows, 'measuredGatewaySerializationMs'),
        latencyNote:
          'Validates Gemini & Claude gateway schema, token budget (180 tok), and safety sanitization against synthetic fixtures without external network traffic.',
      },
    },
    cases: suite.cases.map((c, i) => ({
      id: c.id,
      locale: c.locale,
      category: c.category,
      mode: c.mode,
      mood: c.mood,
      intensity: c.intensity,
      offlineMeasured: offlineRows[i],
      mockSimulated: mockRows[i],
      liveDryRunSimulated: liveDryRunRows[i],
    })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await runBilingualExpressiveBenchmark();
  if (process.argv.includes('--write-report')) {
    const outPath = path.join(sharedDir, 'l4-expressive-benchmark-report.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(
      `Wrote v0.5.2 30-case bilingual benchmark report -> ${path.relative(rootDir, outPath)}`
    );
  }
  console.log(
    JSON.stringify(
      {
        totalCases: report.totalCases,
        liveExternalApiCallsMade: report.liveExternalApiCallsMade,
        measuredOffline: report.measuredResults.OFFLINE_TEMPLATES,
        measuredLiveCloud: report.measuredResults.LIVE_CLOUD_PROVIDERS.status,
        simulatedMock: report.simulatedResults.MOCK_LOCAL,
        simulatedLiveAdapterDryRun: report.simulatedResults.LIVE_GATEWAY_ADAPTER_DRY_RUN,
      },
      null,
      2
    )
  );
}
