import test from 'node:test';
import assert from 'node:assert/strict';

import type { AgentClaimFetch } from '../src/agentClaims.ts';
import { pollAgentClaim, startAgentClaim } from '../src/agentClaims.ts';
import { AGENT_CLAIM_POLL_PATH, AGENT_CLAIM_START_PATH } from '../src/constants.ts';

const API_URL = 'https://api.soundchecklive.io';

function jsonResponse(status: number, body: unknown) {
  return { status, json: async () => body };
}

test('startAgentClaim POSTs the exact start path with no credentials in the body', async () => {
  const calls: Array<{ url: string; init: Parameters<AgentClaimFetch>[1] }> = [];
  const fetchImpl: AgentClaimFetch = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(201, {
      status: 201,
      data: { claim_token: 'actk_abc123', user_code: '123456', verification_uri: 'https://app.soundchecklive.io/agent-claim', expires_in: 600, interval: 5 },
    });
  };
  const result = await startAgentClaim(fetchImpl, API_URL);
  assert.equal(result.kind, 'started');
  assert.equal(calls[0]?.url, `${API_URL}${AGENT_CLAIM_START_PATH}`);
  assert.equal(calls[0]?.init.method, 'POST');
  assert.equal(calls[0]?.init.redirect, 'error');
  const sentBody = JSON.parse(calls[0]?.init.body ?? '{}') as Record<string, unknown>;
  assert.ok(!('client_secret' in sentBody) && !('api_key' in sentBody));
  if (result.kind === 'started') {
    assert.equal(result.data.claimToken, 'actk_abc123');
    assert.equal(result.data.userCode, '123456');
    assert.equal(result.data.expiresInSeconds, 600);
    assert.equal(result.data.intervalSeconds, 5);
  }
});

test('startAgentClaim treats a bare 429 (public IP rate limit, no code field) as rate_limited', async () => {
  const fetchImpl: AgentClaimFetch = async () => jsonResponse(429, { status: 429, message: 'Too Many Requests' });
  const result = await startAgentClaim(fetchImpl, API_URL);
  assert.deepEqual(result, { kind: 'rate_limited' });
});

test('startAgentClaim surfaces a coded 500 (e.g. SERVER_ERROR) as a sanitized fatal error', async () => {
  const fetchImpl: AgentClaimFetch = async () =>
    jsonResponse(500, { status: 500, code: 'SERVER_ERROR', message: 'An unexpected server error occurred; please try again later' });
  const result = await startAgentClaim(fetchImpl, API_URL);
  assert.equal(result.kind, 'fatal');
});

test('startAgentClaim rejects a malformed 201 body instead of trusting it', async () => {
  const fetchImpl: AgentClaimFetch = async () => jsonResponse(201, { status: 201, data: { user_code: '123456' } });
  const result = await startAgentClaim(fetchImpl, API_URL);
  assert.equal(result.kind, 'fatal');
});

test('startAgentClaim rejects a user_code that is not exactly 6 digits', async () => {
  const fetchImpl: AgentClaimFetch = async () =>
    jsonResponse(201, { status: 201, data: { claim_token: 'actk_x', user_code: '12345', verification_uri: 'https://app.soundchecklive.io/agent-claim', expires_in: 600, interval: 5 } });
  const result = await startAgentClaim(fetchImpl, API_URL);
  assert.equal(result.kind, 'fatal');
});

test('startAgentClaim surfaces a network failure sanitized, not the raw error', async () => {
  const fetchImpl: AgentClaimFetch = async () => {
    throw new Error('ECONNREFUSED 10.0.0.5:443 internal detail');
  };
  const result = await startAgentClaim(fetchImpl, API_URL);
  assert.equal(result.kind, 'network_error');
  if (result.kind === 'network_error') assert.ok(!result.message.includes('10.0.0.5'));
});

test('pollAgentClaim POSTs the claim_token to the exact poll path', async () => {
  const calls: Array<{ url: string; init: Parameters<AgentClaimFetch>[1] }> = [];
  const fetchImpl: AgentClaimFetch = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse(400, { status: 400, code: 'authorization_pending', message: 'authorization_pending' });
  };
  const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
  assert.equal(result.kind, 'pending');
  assert.equal(calls[0]?.url, `${API_URL}${AGENT_CLAIM_POLL_PATH}`);
  assert.equal(calls[0]?.init.redirect, 'error');
  assert.deepEqual(JSON.parse(calls[0]?.init.body ?? '{}'), { claim_token: 'actk_abc123' });
});

for (const code of ['authorization_pending', 'slow_down', 'access_denied', 'expired_token']) {
  test(`pollAgentClaim maps the coded 400 "${code}" to the matching outcome`, async () => {
    const fetchImpl: AgentClaimFetch = async () => jsonResponse(400, { status: 400, code, message: code });
    const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
    const expectedKind = code === 'authorization_pending' ? 'pending' : code === 'slow_down' ? 'slow_down' : code === 'access_denied' ? 'denied' : 'expired';
    assert.equal(result.kind, expectedKind);
  });
}

test('pollAgentClaim on 200 returns the api_key and secret, validated', async () => {
  const fetchImpl: AgentClaimFetch = async () =>
    jsonResponse(200, { status: 200, data: { api_key: { id: 'ak_1', name: 'Agent-claimed key', access: 'READ_WRITE' }, secret: 'ak_once_only' } });
  const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
  assert.equal(result.kind, 'approved');
  if (result.kind === 'approved') {
    assert.deepEqual(result.data.apiKey, { id: 'ak_1', name: 'Agent-claimed key', access: 'READ_WRITE' });
    assert.equal(result.data.secret, 'ak_once_only');
  }
});

test('pollAgentClaim rejects a 200 body with an access value outside READ_ONLY/READ_WRITE', async () => {
  const fetchImpl: AgentClaimFetch = async () =>
    jsonResponse(200, { status: 200, data: { api_key: { id: 'ak_1', name: 'x', access: 'ADMIN' }, secret: 'ak_once_only' } });
  const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
  assert.equal(result.kind, 'fatal');
});

test('pollAgentClaim treats a bare 429 as rate_limited, not a fatal error', async () => {
  const fetchImpl: AgentClaimFetch = async () => jsonResponse(429, { status: 429, message: 'Too Many Requests' });
  const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
  assert.deepEqual(result, { kind: 'rate_limited' });
});

test('pollAgentClaim sanitizes control characters from a hostile message before it is ever surfaced', async () => {
  const fetchImpl: AgentClaimFetch = async () => jsonResponse(500, { status: 500, code: 'SERVER_ERROR', message: 'boom\u001b[31mINJECTED\u0007' });
  const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
  assert.equal(result.kind, 'fatal');
  if (result.kind === 'fatal') {
    assert.ok(!result.message.includes('\u001b'));
    assert.ok(!result.message.includes('\u0007'));
  }
});

test('pollAgentClaim never echoes an unrecognized code as success', async () => {
  const fetchImpl: AgentClaimFetch = async () => jsonResponse(403, { status: 403, code: 'PLAN_LIMIT_REACHED', message: 'at plan limit' });
  const result = await pollAgentClaim(fetchImpl, API_URL, 'actk_abc123');
  assert.equal(result.kind, 'fatal');
});
