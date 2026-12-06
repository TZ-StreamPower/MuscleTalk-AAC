// @ts-nocheck
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalL4GatewayServer } from '../../scripts/local-l4-gateway.mjs';
import {
  DEFAULT_AI_SETTINGS,
  generateL4CandidatesWithFallback,
  OfflineStubLlmAdapter,
  testGatewayConnection,
} from '../src/engine/llmAdapter';
import rawVocab from '@shared/vocabulary.json';

describe('v0.5.1 Hardened Local Loopback L4 Gateway (Mocked Upstream — Zero Live API Calls)', () => {
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  function startTestGateway(opts) {
    const built = createLocalL4GatewayServer(opts);
    return {
      baseUrl: 'http://127.0.0.1:8787',
      generateUrl: 'http://127.0.0.1:8787/api/l4/generate',
      token: built.sessionToken,
      fetchClient: built.fetchClient,
    };
  }

  it('enforces Origin allowlist (403), session bearer auth (401), payload validation (400), and rate limits (429)', async () => {
    const gw = startTestGateway({
      liveEnabled: false,
      sessionToken: 'secret-session-tok-123',
      allowedOrigins: ['http://127.0.0.1:4173'],
      rateLimitMax: 3,
      rateLimitWindowMs: 60000,
    });

    // 1. Disallowed Origin -> 403
    const badOrigin = await gw.fetchClient(gw.generateUrl, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example.com',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gw.token}`,
      },
      body: '{}',
    });
    expect(badOrigin.status).toBe(403);

    // 2. Missing / wrong token -> 401
    const badAuth = await gw.fetchClient(gw.generateUrl, {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:4173',
        'Content-Type': 'application/json',
        Authorization: 'Bearer wrong-token',
      },
      body: '{}',
    });
    expect(badAuth.status).toBe(401);

    // 3. Invalid schema (>3 fragments or bad modelId) -> 400
    const badSchema = await gw.fetchClient(gw.generateUrl, {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:4173',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gw.token}`,
      },
      body: JSON.stringify({
        provider: 'gemini',
        modelId: 'bad model id!!',
        mode: 'COMPOSE',
        locale: 'en',
        fragments: [{ id: 'a', speech: 'Hello' }],
      }),
    });
    expect(badSchema.status).toBe(400);

    // 4. Valid ping + valid mock generate consume remaining 2 slots, then 4th call hits 429 rate limit
    const pingRes = await testGatewayConnection({
      settings: { ...DEFAULT_AI_SETTINGS, gatewayUrl: gw.generateUrl },
      sessionToken: gw.token,
      fetchImpl: gw.fetchClient,
    });
    expect(pingRes.ok).toBe(true);
    expect(pingRes.provenance).toBe('MOCK');

    const okGen = await gw.fetchClient(gw.generateUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gw.token}`,
      },
      body: JSON.stringify({
        provider: 'gemini',
        modelId: 'gemini-2.5-flash',
        mode: 'COMPOSE',
        locale: 'en',
        fragments: [
          { id: 'l3-hc-pain', label: 'Pain', speech: 'I am having pain right now.' },
          { id: 'l3-dn-water', label: 'Water', speech: 'Could I have some water, please?' },
        ],
      }),
    });
    expect(okGen.status).toBe(200);
    const okJson = await okGen.json();
    expect(okJson.provenance).toBe('MOCK');
    expect(okJson.candidates).toHaveLength(3);

    // Exceed rateLimitMax (3) -> 429
    const limited = await gw.fetchClient(gw.generateUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gw.token}`,
      },
      body: JSON.stringify({
        provider: 'gemini',
        mode: 'REPHRASE',
        locale: 'en',
        fragments: [{ id: 'l3-qt-yes', speech: 'Yes, that sounds right.' }],
      }),
    });
    expect(limited.status).toBe(429);
  });

  it('distinguishes LIVE vs MOCK vs OFFLINE provenance accurately and handles upstream timeouts with mocked fetch', async () => {
    process.env.GEMINI_API_KEY = 'mock-unit-test-key-never-sent';
    const mockUpstream = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        usageMetadata: { promptTokenCount: 42, candidatesTokenCount: 28 },
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    candidates: [
                      {
                        label: 'Natural',
                        speech: 'I am having pain or discomfort right now, and could I have some water?',
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const gw = startTestGateway({
      liveEnabled: true,
      sessionToken: 'live-test-tok',
      fetchImpl: mockUpstream,
    });

    const offlineAdapter = new OfflineStubLlmAdapter(
      rawVocab.l4Extension.offlineStubTemplates
    );
    const pain = rawVocab.l3Phrases.find((p) => p.id === 'l3-hc-pain');
    const water = rawVocab.l3Phrases.find((p) => p.id === 'l3-dn-water');

    // Default liveApiApproved = false -> MUST stay in MOCK mode without invoking upstream!
    const unapprovedOutcome = await generateL4CandidatesWithFallback({
      request: {
        seedPhrase: pain,
        companionPhrases: [water],
        mode: 'COMPOSE',
        locale: 'en',
      },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'GEMINI_GATEWAY',
        geminiModelId: 'gemini-2.5-pro-exp',
        gatewayUrl: gw.generateUrl,
        privacyAllowExternalGateway: true,
        liveApiApproved: false,
      },
      sessionToken: gw.token,
      offlineAdapter,
      fetchImpl: gw.fetchClient,
    });
    expect(mockUpstream).toHaveBeenCalledTimes(0);
    expect(unapprovedOutcome.provenance).toBe('MOCK');

    // Explicit liveApiApproved = true -> calls mocked upstream once and marks LIVE
    const liveOutcome = await generateL4CandidatesWithFallback({
      request: {
        seedPhrase: pain,
        companionPhrases: [water],
        mode: 'COMPOSE',
        locale: 'en',
      },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'GEMINI_GATEWAY',
        geminiModelId: 'gemini-2.5-pro-exp',
        gatewayUrl: gw.generateUrl,
        privacyAllowExternalGateway: true,
        liveApiApproved: true,
      },
      sessionToken: gw.token,
      offlineAdapter,
      fetchImpl: gw.fetchClient,
    });

    expect(mockUpstream).toHaveBeenCalledTimes(1);
    expect(String(mockUpstream.mock.calls[0][0])).toContain('gemini-2.5-pro-exp');
    expect(liveOutcome.provenance).toBe('LIVE');
    expect(liveOutcome.fallbackUsed).toBe(false);
    expect(liveOutcome.modelId).toBe('gemini-2.5-pro-exp');
    expect(liveOutcome.usage.promptTokens).toBe(42);

    // Gateway deduplication: identical second call returns deduplicated=true without calling upstream again!
    const dedupOutcome = await generateL4CandidatesWithFallback({
      request: {
        seedPhrase: pain,
        companionPhrases: [water],
        mode: 'COMPOSE',
        locale: 'en',
      },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'GEMINI_GATEWAY',
        geminiModelId: 'gemini-2.5-pro-exp',
        gatewayUrl: gw.generateUrl,
        privacyAllowExternalGateway: true,
        liveApiApproved: true,
      },
      sessionToken: gw.token,
      offlineAdapter,
      fetchImpl: gw.fetchClient,
    });
    expect(mockUpstream).toHaveBeenCalledTimes(1);
    expect(dedupOutcome.deduplicated).toBe(true);

    // Upstream AbortError timeout -> gateway returns 504 -> client falls back safely to OFFLINE!
    const abortUpstream = vi.fn().mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    const timeoutGw = startTestGateway({
      liveEnabled: true,
      sessionToken: 'timeout-tok',
      upstreamTimeoutMs: 250,
      fetchImpl: abortUpstream,
    });
    const raw504 = await timeoutGw.fetchClient(timeoutGw.generateUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${timeoutGw.token}`,
      },
      body: JSON.stringify({
        provider: 'gemini',
        mode: 'REPHRASE',
        locale: 'en',
        liveApproved: true,
        fragments: [{ id: pain.id, speech: pain.speech }],
      }),
    });
    expect(raw504.status).toBe(504);

    const fallbackOutcome = await generateL4CandidatesWithFallback({
      request: { seedPhrase: pain, mode: 'REPHRASE', locale: 'en' },
      settings: {
        ...DEFAULT_AI_SETTINGS,
        provider: 'GEMINI_GATEWAY',
        gatewayUrl: timeoutGw.generateUrl,
        privacyAllowExternalGateway: true,
        liveApiApproved: true,
      },
      sessionToken: timeoutGw.token,
      offlineAdapter,
      fetchImpl: timeoutGw.fetchClient,
    });
    expect(fallbackOutcome.fallbackUsed).toBe(true);
    expect(fallbackOutcome.provenance).toBe('OFFLINE');
    expect(fallbackOutcome.candidates).toHaveLength(3);
  });
});
