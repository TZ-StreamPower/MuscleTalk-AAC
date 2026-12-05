#!/usr/bin/env node
/**
 * MuscleTalk-AAC Optional Local Loopback L4 Gateway (v0.5.0)
 *
 * Security & Privacy Design:
 * - Binds strictly to 127.0.0.1:8787 (loopback only).
 * - Defaults to deterministic `--mock` mode with ZERO network calls and ZERO paid API usage.
 * - Optional `--live` mode reads GEMINI_API_KEY or ANTHROPIC_API_KEY strictly from local
 *   process environment variables (never stored in repository files or browser code) and
 *   only executes when an explicit POST /api/l4/generate request arrives from the local user.
 */
import http from 'node:http';

const PORT = Number(process.env.MT_L4_GATEWAY_PORT || 8787);
const LIVE_ENABLED = process.argv.includes('--live');

const SYSTEM_PROMPT = [
  'You are an assistive AAC utterance phraser for an adult user.',
  'Generate up to 3 concise first-person spoken variations of the provided seedPhrase (and optional companionPhrases) matching the requested locale (en or zh-Hans), explicitContext, and tone.',
  'STRICT SAFETY RULES:',
  '1. Preserve exact user intent. NEVER invent facts, numbers, dosages, times, medications, allergies, diagnoses, or personal preferences.',
  '2. Keep each speech string under 22 words (English) or 45 characters (Simplified Chinese).',
  '3. Return strict JSON: {"candidates":[{"label":"<=18 chars","speech":"..."}]}',
].join('\n');

function buildMockGatewayCandidates(payload) {
  const isZh = payload.locale === 'zh-Hans';
  const core = String(payload.seedPhrase?.speech ?? '').trim();
  const paired = String(payload.companionPhrases?.[0]?.speech ?? '').trim();
  if (!core) return [];

  if (isZh) {
    return [
      { label: '自然表达', speech: paired ? `${core.replace(/[。！？]+$/, '')}，另外${paired}` : core },
      { label: '礼貌沟通', speech: `麻烦您一下，${core}` },
      { label: '从容确认', speech: `${core.replace(/[。！？]+$/, '')}，请给我一点时间确认。` },
    ];
  }
  const lowered = core.startsWith('I ') || core.startsWith("I'") ? core : core.charAt(0).toLowerCase() + core.slice(1);
  return [
    {
      label: 'Clear & Natural',
      speech: paired ? `${core.replace(/[.!?]+$/, '')}, and ${paired.charAt(0).toLowerCase() + paired.slice(1)}` : core,
    },
    { label: 'Polite Framing', speech: `If you have a moment, ${lowered}` },
    { label: 'Patient Pace', speech: `${core.replace(/[.!?]+$/, '')} - please give me a moment.` },
  ];
}

async function forwardLiveProvider(payload) {
  const userPrompt = JSON.stringify({
    locale: payload.locale,
    tone: payload.tone,
    explicitContext: payload.explicitContext,
    seedPhrase: payload.seedPhrase,
    companionPhrases: payload.companionPhrases ?? [],
  });

  if (payload.provider === 'gemini') {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY not set in local environment');
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
        }),
      }
    );
    if (!r.ok) throw new Error(`Upstream Gemini HTTP ${r.status}`);
    const data = await r.json();
    const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    return JSON.parse(txt).candidates ?? [];
  }

  if (payload.provider === 'claude') {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY not set in local environment');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-5-haiku-latest',
        max_tokens: 300,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!r.ok) throw new Error(`Upstream Claude HTTP ${r.status}`);
    const data = await r.json();
    const txt = data?.content?.[0]?.text ?? '{}';
    return JSON.parse(txt).candidates ?? [];
  }

  throw new Error(`Unsupported provider: ${String(payload.provider)}`);
}

export function createLocalL4GatewayServer(opts = { liveEnabled: LIVE_ENABLED }) {
  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== 'POST' || req.url !== '/api/l4/generate') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 16384) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payload too large' }));
        return;
      }
    }

    try {
      const payload = JSON.parse(raw);
      const candidates = opts.liveEnabled
        ? await forwardLiveProvider(payload)
        : buildMockGatewayCandidates(payload);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ mode: opts.liveEnabled ? 'live' : 'mock', candidates }));
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Gateway generation failed',
        })
      );
    }
  });
}

if (process.argv[1] && process.argv[1].endsWith('local-l4-gateway.mjs')) {
  const srv = createLocalL4GatewayServer({ liveEnabled: LIVE_ENABLED });
  srv.listen(PORT, '127.0.0.1', () => {
    console.log(
      `MuscleTalk L4 Local Gateway listening on http://127.0.0.1:${PORT}/api/l4/generate (mode=${LIVE_ENABLED ? 'live-env-keys' : 'mock-offline'})`
    );
  });
}
