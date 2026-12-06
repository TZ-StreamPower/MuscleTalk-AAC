#!/usr/bin/env node
/**
 * MuscleTalk-AAC Hardened Local Loopback L4 Gateway (v0.5.1)
 *
 * Security & Reliability Controls:
 * 1. Loopback-only listener (`127.0.0.1`).
 * 2. Strict Origin allowlist (no wildcard `*` CORS; rejects unknown browser origins with 403).
 * 3. Session token authentication (`Authorization: Bearer <token>` or `X-MT-Gateway-Token`, 401 on mismatch).
 * 4. Strict request schema & model-ID validation (`400 Bad Request` on malformed payloads).
 * 5. Sliding-window rate limiting (`429 Too Many Requests` + `Retry-After`).
 * 6. Bounded upstream `AbortController` timeouts (`504 Gateway Timeout`).
 * 7. Honest `MOCK` vs `LIVE` provenance reporting and zero-cost `/api/l4/ping` connection check.
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const DEFAULT_ALLOWED_ORIGINS = [
  'http://127.0.0.1:4173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
];

const MODEL_ID_REGEX = /^[a-zA-Z0-9._:-]{3,64}$/;
const VALID_PROVIDERS = new Set(['gemini', 'claude']);
const VALID_MODES = new Set(['COMPOSE', 'REPHRASE', 'CONTINUE']);
const VALID_LOCALES = new Set(['en', 'zh-Hans']);
const VALID_MOODS = new Set([
  'NEUTRAL',
  'WARM',
  'POLITE',
  'REQUESTING',
  'ASSERTIVE',
  'EMPHATIC',
  'REFUSAL',
  'CHEERFUL',
]);
const VALID_INTENSITIES = new Set(['SOFT', 'NORMAL', 'STRONG']);

const SYSTEM_PROMPT = [
  'You are an assistive AAC utterance phraser for an adult user.',
  'Follow the requested mode, mood, vocal intensity, personaSummary, and explicitContext strictly:',
  '- COMPOSE: Combine the 1..3 user-selected semantic fragments into <=3 natural first-person sentences.',
  '- REPHRASE: Offer <=3 concise wording alternatives matching mood, intensity, tone, and explicitContext.',
  '- CONTINUE: Offer <=3 short, grounded follow-on sentences continuing the selected fragment(s).',
  'STRICT SAFETY & AUTONOMY RULES:',
  '1. Preserve exact user intent, polarity, negation, refusal, consent, urgency, and first-person autonomy.',
  '2. NEVER turn refusal into agreement, agreement into refusal, or downgrade urgent clinical needs.',
  '3. NEVER invent facts, numbers, dosages, times, medications, allergies, diagnoses, or preferences.',
  '4. Keep each speech string under 24 words (English) or 48 characters (Simplified Chinese).',
  '5. Return strict JSON: {"candidates":[{"label":"<=18 chars","speech":"..."}]}',
].join('\n');

export function validateGatewayPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Payload must be a JSON object.' };
  }
  const provider = String(body.provider ?? '');
  if (!VALID_PROVIDERS.has(provider)) {
    return { ok: false, error: 'Invalid provider; expected "gemini" or "claude".' };
  }
  const mode = String(body.mode ?? 'REPHRASE');
  if (!VALID_MODES.has(mode)) {
    return { ok: false, error: 'Invalid mode; expected COMPOSE, REPHRASE, or CONTINUE.' };
  }
  const locale = String(body.locale ?? 'en');
  if (!VALID_LOCALES.has(locale)) {
    return { ok: false, error: 'Invalid locale; expected "en" or "zh-Hans".' };
  }
  const defaultModel =
    provider === 'gemini' ? 'gemini-2.5-flash' : 'claude-3-5-haiku-latest';
  const modelId = body.modelId ? String(body.modelId).trim() : defaultModel;
  if (!MODEL_ID_REGEX.test(modelId)) {
    return { ok: false, error: 'Invalid modelId format.' };
  }

  const mood = body.mood ? String(body.mood) : 'NEUTRAL';
  if (!VALID_MOODS.has(mood)) {
    return { ok: false, error: 'Invalid mood preset.' };
  }
  const intensity = body.intensity ? String(body.intensity) : 'NORMAL';
  if (!VALID_INTENSITIES.has(intensity)) {
    return { ok: false, error: 'Invalid intensity preset.' };
  }

  let maxOutputTokens = 180;
  if (body.maxOutputTokens !== undefined) {
    const num = Number(body.maxOutputTokens);
    if (!Number.isFinite(num) || num < 64 || num > 512) {
      return { ok: false, error: 'maxOutputTokens must be between 64 and 512.' };
    }
    maxOutputTokens = Math.round(num);
  }

  const regenIndex = Math.max(0, Math.min(16, Math.floor(Number(body.regenIndex ?? 0) || 0)));
  const personaSummary = String(body.personaSummary ?? '').trim().slice(0, 80);
  const liveApproved = Boolean(body.liveApproved);

  const rawFragments = Array.isArray(body.fragments)
    ? body.fragments
    : body.seedPhrase
      ? [body.seedPhrase, ...(Array.isArray(body.companionPhrases) ? body.companionPhrases : [])]
      : [];

  if (rawFragments.length < 1 || rawFragments.length > 3) {
    return { ok: false, error: 'Request must contain between 1 and 3 semantic fragments.' };
  }

  let totalChars = 0;
  const fragments = [];
  for (const f of rawFragments) {
    const id = String(f?.id ?? '').trim().slice(0, 64);
    const label = String(f?.label ?? '').trim().slice(0, 40);
    const speech = String(f?.speech ?? '').trim();
    if (!id || !speech || speech.length > 220) {
      return { ok: false, error: 'Each fragment requires non-empty id and speech (<=220 chars).' };
    }
    totalChars += speech.length;
    fragments.push({ id, label: label || id, speech });
  }
  if (totalChars > 600) {
    return { ok: false, error: 'Combined fragment text exceeds bounded 600-character budget.' };
  }

  return {
    ok: true,
    request: {
      provider,
      modelId,
      mode,
      locale,
      tone: String(body.tone ?? 'NATURAL').slice(0, 32),
      explicitContext: String(body.explicitContext ?? 'NONE').slice(0, 32),
      mood,
      intensity,
      personaSummary,
      maxOutputTokens,
      regenIndex,
      liveApproved,
      fragments,
    },
  };
}

function buildMockGatewayCandidates(req) {
  const isZh = req.locale === 'zh-Hans';
  const speeches = req.fragments.map((f) => f.speech.trim());
  const stripEnd = (s) => s.replace(/[.!?。！？]+$/g, '');
  const lowerEn = (s) =>
    s.startsWith('I ') || s.startsWith("I'") ? s : s.charAt(0).toLowerCase() + s.slice(1);

  if (req.mode === 'COMPOSE') {
    if (isZh) {
      const joined = speeches.map(stripEnd).join('，另外') + '。';
      return [
        { label: '组合表达', speech: joined },
        { label: '礼貌组合', speech: `麻烦您一下，${joined}` },
        { label: '简明组合', speech: speeches.map(stripEnd).join('；') + '。' },
      ];
    }
    const [first, ...rest] = speeches;
    const joined =
      rest.length > 0
        ? `${stripEnd(first)}, and ${rest.map((r) => lowerEn(stripEnd(r))).join(', and ')}.`
        : first;
    return [
      { label: 'Combined', speech: joined },
      { label: 'Polite Combined', speech: `If you have a moment, ${lowerEn(joined)}` },
      { label: 'Concise Combined', speech: `${speeches.map(stripEnd).join('. ')}.` },
    ];
  }

  if (req.mode === 'CONTINUE') {
    const lead = speeches[0];
    if (isZh) {
      return [
        { label: '继续补充', speech: `${stripEnd(lead)}，请听我继续说完。` },
        { label: '确认下一步', speech: `${stripEnd(lead)}，我们下一步怎么安排？` },
        { label: '需要一点时间', speech: `${stripEnd(lead)}，请给我一点时间补充。` },
      ];
    }
    return [
      { label: 'Let Me Continue', speech: `${stripEnd(lead)} - please let me add one more thing.` },
      { label: 'Next Step', speech: `${stripEnd(lead)} - could we check what comes next?` },
      { label: 'Give Me Time', speech: `${stripEnd(lead)} - please give me a moment to continue.` },
    ];
  }

  // REPHRASE
  const lead = speeches[0];
  if (isZh) {
    return [
      { label: '自然重述', speech: lead },
      { label: '温和重述', speech: `麻烦您，${lead}` },
      { label: '从容确认', speech: `${stripEnd(lead)}，请跟我确认一下。` },
    ];
  }
  return [
    { label: 'Clear & Natural', speech: lead },
    { label: 'Polite Rephrase', speech: `When you have a moment, ${lowerEn(lead)}` },
    { label: 'Unhurried', speech: `${stripEnd(lead)} - please give me a moment.` },
  ];
}

async function forwardLiveProvider(req, timeoutMs, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const userPrompt = JSON.stringify({
    mode: req.mode,
    locale: req.locale,
    tone: req.tone,
    explicitContext: req.explicitContext,
    mood: req.mood,
    intensity: req.intensity,
    personaSummary: req.personaSummary || undefined,
    regenIndex: req.regenIndex || undefined,
    fragments: req.fragments,
  });

  try {
    if (req.provider === 'gemini') {
      const key = process.env.GEMINI_API_KEY;
      if (!key) throw new Error('GEMINI_API_KEY not set in local environment');
      const r = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.modelId)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
              maxOutputTokens: req.maxOutputTokens,
            },
          }),
        }
      );
      if (!r.ok) throw new Error(`Upstream Gemini HTTP ${r.status}`);
      const data = await r.json();
      const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
      return {
        candidates: JSON.parse(txt).candidates ?? [],
        usage: {
          promptTokens: data?.usageMetadata?.promptTokenCount,
          completionTokens: data?.usageMetadata?.candidatesTokenCount,
          tokenBudget: req.maxOutputTokens,
        },
      };
    }

    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY not set in local environment');
    const r = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: req.modelId,
        max_tokens: req.maxOutputTokens,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!r.ok) throw new Error(`Upstream Claude HTTP ${r.status}`);
    const data = await r.json();
    const txt = data?.content?.[0]?.text ?? '{}';
    return {
      candidates: JSON.parse(txt).candidates ?? [],
      usage: {
        promptTokens: data?.usage?.input_tokens,
        completionTokens: data?.usage?.output_tokens,
        tokenBudget: req.maxOutputTokens,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

function timingSafeMatch(expected, actual) {
  if (!expected || !actual) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createLocalL4GatewayServer(opts = {}) {
  const liveEnabled = Boolean(opts.liveEnabled);
  const sessionToken =
    opts.sessionToken ??
    process.env.MT_L4_SESSION_TOKEN ??
    crypto.randomBytes(24).toString('hex');
  const allowedOrigins = new Set(
    opts.allowedOrigins ??
      (process.env.MT_L4_ALLOWED_ORIGINS
        ? process.env.MT_L4_ALLOWED_ORIGINS.split(',').map((s) => s.trim())
        : DEFAULT_ALLOWED_ORIGINS)
  );
  const upstreamTimeoutMs = Math.max(200, Math.min(10000, opts.upstreamTimeoutMs ?? 5000));
  const rateLimitMax = opts.rateLimitMax ?? 15;
  const rateLimitWindowMs = opts.rateLimitWindowMs ?? 60_000;
  const fetchImpl = opts.fetchImpl ?? fetch;

  const bucketMap = new Map();
  const dedupCache = new Map();

  const checkRateLimit = (clientKey) => {
    const now = Date.now();
    const windowStart = now - rateLimitWindowMs;
    const recent = (bucketMap.get(clientKey) ?? []).filter((t) => t > windowStart);
    if (recent.length >= rateLimitMax) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + rateLimitWindowMs - now) / 1000));
      return { ok: false, retryAfterSec };
    }
    recent.push(now);
    bucketMap.set(clientKey, recent);
    return { ok: true, remaining: rateLimitMax - recent.length };
  };

  const handleRequest = async ({ method, urlPath, headers, bodyText, remoteAddress }) => {
    const lowerHeaders = {};
    for (const [k, v] of Object.entries(headers ?? {})) {
      lowerHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v ?? '');
    }

    const resHeaders = {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type, Authorization, X-MT-Gateway-Token, X-MT-Request-Key',
    };
    const jsonReply = (status, obj, extraHeaders = {}) => ({
      status,
      headers: { ...resHeaders, 'Content-Type': 'application/json', ...extraHeaders },
      bodyText: JSON.stringify(obj),
    });

    const origin = lowerHeaders.origin;
    if (origin) {
      if (!allowedOrigins.has(origin)) {
        return jsonReply(403, { error: 'Origin not in gateway allowlist.' });
      }
      resHeaders['Access-Control-Allow-Origin'] = origin;
      resHeaders.Vary = 'Origin';
    }

    if (method === 'OPTIONS') {
      return { status: 204, headers: resHeaders, bodyText: '' };
    }

    // Authenticate session token on all operational endpoints
    const authHeader = lowerHeaders.authorization ?? '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const customHdr = (lowerHeaders['x-mt-gateway-token'] ?? '').trim();
    const tokenCandidate = bearer || customHdr;
    if (!timingSafeMatch(sessionToken, tokenCandidate)) {
      return jsonReply(401, { error: 'Unauthorized: valid gateway session token required.' });
    }

    const rl = checkRateLimit(remoteAddress || 'local');
    if (!rl.ok) {
      return jsonReply(
        429,
        { error: 'Rate limit exceeded.', retryAfterSec: rl.retryAfterSec },
        { 'Retry-After': String(rl.retryAfterSec) }
      );
    }

    // Zero-cost connection & configuration check (never invokes paid upstream completions)
    if (method === 'POST' && urlPath === '/api/l4/ping') {
      let pingBody = {};
      if (bodyText && bodyText.trim().length > 0) {
        try {
          pingBody = JSON.parse(bodyText);
        } catch {
          return jsonReply(400, { error: 'Malformed JSON in ping body.' });
        }
      }
      const pingProvider = pingBody.provider ? String(pingBody.provider) : 'gemini';
      if (!VALID_PROVIDERS.has(pingProvider)) {
        return jsonReply(400, { error: 'Invalid provider in ping.' });
      }
      const pingModelId = pingBody.modelId
        ? String(pingBody.modelId).trim()
        : pingProvider === 'claude'
          ? 'claude-3-5-haiku-latest'
          : 'gemini-2.5-flash';
      if (!MODEL_ID_REGEX.test(pingModelId)) {
        return jsonReply(400, { error: 'Invalid modelId format in ping.' });
      }
      let tokenBudget = 180;
      if (pingBody.maxOutputTokens !== undefined) {
        const b = Number(pingBody.maxOutputTokens);
        if (!Number.isFinite(b) || b < 64 || b > 512) {
          return jsonReply(400, { error: 'maxOutputTokens must be 64..512.' });
        }
        tokenBudget = Math.round(b);
      }
      const clientLiveApproved =
        pingBody.liveApproved === undefined ? true : Boolean(pingBody.liveApproved);
      const effectiveLive = liveEnabled && clientLiveApproved;
      return jsonReply(200, {
        ok: true,
        provenance: effectiveLive ? 'LIVE' : 'MOCK',
        validatedModelId: pingModelId,
        tokenBudget,
        liveApproved: clientLiveApproved,
        geminiKeyPresent: Boolean(process.env.GEMINI_API_KEY),
        claudeKeyPresent: Boolean(process.env.ANTHROPIC_API_KEY),
        rateRemaining: rl.remaining,
      });
    }

    if (method !== 'POST' || urlPath !== '/api/l4/generate') {
      return jsonReply(404, { error: 'Not found' });
    }

    const contentType = (lowerHeaders['content-type'] ?? '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return jsonReply(400, { error: 'Content-Type must be application/json.' });
    }

    if ((bodyText ?? '').length > 8192) {
      return jsonReply(413, { error: 'Payload exceeds 8 KB limit.' });
    }

    let parsedJson;
    try {
      parsedJson = JSON.parse(bodyText ?? '');
    } catch {
      return jsonReply(400, { error: 'Malformed JSON body.' });
    }

    const validation = validateGatewayPayload(parsedJson);
    if (!validation.ok) {
      return jsonReply(400, { error: validation.error });
    }

    const startedAt = performance.now();
    try {
      const validReq = validation.request;
      const inputChars = validReq.fragments.reduce((a, f) => a + f.speech.length, 0);
      // Require both server --live AND client liveApproved (if client explicitly sent liveApproved: false, stay in MOCK)
      const clientApproved =
        parsedJson.liveApproved === undefined ? true : Boolean(parsedJson.liveApproved);
      const shouldCallLive = liveEnabled && clientApproved;

      const dedupKey = `${shouldCallLive ? 'L' : 'M'}::${lowerHeaders['x-mt-request-key'] || JSON.stringify(validReq)}`;
      if (validReq.regenIndex === 0) {
        const hit = dedupCache.get(dedupKey);
        if (hit && Date.now() - hit.at <= 60_000) {
          return jsonReply(200, {
            ...hit.payload,
            deduplicated: true,
            latencyMs: 0,
          });
        }
      }

      if (!shouldCallLive) {
        let candidates = buildMockGatewayCandidates(validReq);
        if (validReq.regenIndex > 0 && candidates.length > 1) {
          const s = validReq.regenIndex % candidates.length;
          candidates = [...candidates.slice(s), ...candidates.slice(0, s)];
        }
        const outputChars = candidates.reduce((a, c) => a + String(c.speech ?? '').length, 0);
        const payload = {
          provenance: 'MOCK',
          modelId: `mock-${validReq.modelId}`,
          latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
          usage: { inputChars, outputChars, tokenBudget: validReq.maxOutputTokens },
          candidates,
        };
        if (validReq.regenIndex === 0) {
          if (dedupCache.size >= 24) dedupCache.delete(dedupCache.keys().next().value);
          dedupCache.set(dedupKey, { payload, at: Date.now() });
        }
        return jsonReply(200, payload);
      }

      const liveRes = await forwardLiveProvider(validReq, upstreamTimeoutMs, fetchImpl);
      const outputChars = liveRes.candidates.reduce(
        (a, c) => a + String(c?.speech ?? '').length,
        0
      );
      const payload = {
        provenance: 'LIVE',
        modelId: validReq.modelId,
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        usage: { inputChars, outputChars, ...liveRes.usage },
        candidates: liveRes.candidates,
      };
      if (validReq.regenIndex === 0) {
        if (dedupCache.size >= 24) dedupCache.delete(dedupCache.keys().next().value);
        dedupCache.set(dedupKey, { payload, at: Date.now() });
      }
      return jsonReply(200, payload);
    } catch (err) {
      const isAbort =
        err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
      return jsonReply(isAbort ? 504 : 502, {
        error: isAbort
          ? 'Upstream provider timed out.'
          : err instanceof Error
            ? err.message
            : 'Gateway generation failed.',
      });
    }
  };

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 8192) break;
    }
    const result = await handleRequest({
      method: req.method ?? 'GET',
      urlPath: req.url ?? '/',
      headers: req.headers,
      bodyText: raw,
      remoteAddress: req.socket.remoteAddress || 'local',
    });
    res.writeHead(result.status, result.headers);
    res.end(result.bodyText);
  });

  const fetchClient = async (inputUrl, init = {}) => {
    const parsedUrl = new URL(String(inputUrl));
    const hdrObj = {};
    if (init.headers) {
      if (typeof init.headers.forEach === 'function') {
        init.headers.forEach((v, k) => {
          hdrObj[k] = v;
        });
      } else {
        Object.assign(hdrObj, init.headers);
      }
    }
    const out = await handleRequest({
      method: init.method ?? 'GET',
      urlPath: parsedUrl.pathname + parsedUrl.search,
      headers: hdrObj,
      bodyText: typeof init.body === 'string' ? init.body : '',
      remoteAddress: '127.0.0.1',
    });
    return new Response(out.status === 204 ? null : out.bodyText, {
      status: out.status,
      headers: out.headers,
    });
  };

  return { server, sessionToken, fetchClient };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MT_L4_GATEWAY_PORT || 8787);
  const liveEnabled = process.argv.includes('--live');
  const { server, sessionToken } = createLocalL4GatewayServer({ liveEnabled });
  server.listen(port, '127.0.0.1', () => {
    console.log(
      `MuscleTalk L4 Hardened Gateway listening on http://127.0.0.1:${port}/api/l4/generate (provenance=${liveEnabled ? 'LIVE' : 'MOCK'})`
    );
    console.log(`Session Token (paste into Companion AI Settings; never commit): ${sessionToken}`);
  });
}
