import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { MEMBER_MCP_URL, MEMBER_SERVER_NAME, PUBLIC_MCP_URL, SKILL_NAME } from '../src/constants.ts';
import { checkMemberMcp, checkPublicMcp, checkSkill, runDoctor } from '../src/doctor.ts';
import type { FetchLike, FetchResponseLike } from '../src/doctor.ts';
import { applyPlan, buildPlan } from '../src/plan.ts';
import { makeTempDir, removeTempDir } from './helpers.ts';

function fakeResponse(status: number, headers: Record<string, string>, body: string): FetchResponseLike {
  return {
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    text: async () => body,
  };
}

function fetchReturning(response: FetchResponseLike): FetchLike {
  return (async () => response) as FetchLike;
}

function fetchThrowing(): FetchLike {
  return (async () => {
    throw new Error('network down');
  }) as FetchLike;
}

const SUCCESS_BODY = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2024-11-05' } });
const ERROR_BODY = JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'nope' } });

test('checkPublicMcp accepts a plain JSON success response', async () => {
  const result = await checkPublicMcp(fetchReturning(fakeResponse(200, { 'content-type': 'application/json' }, SUCCESS_BODY)));
  assert.equal(result.ok, true);
});

test('checkPublicMcp accepts an SSE-wrapped success response', async () => {
  const sseBody = `event: message\ndata: ${SUCCESS_BODY}\n\n`;
  const result = await checkPublicMcp(fetchReturning(fakeResponse(200, { 'content-type': 'text/event-stream' }, sseBody)));
  assert.equal(result.ok, true);
});

test('checkPublicMcp rejects a JSON-RPC error even with HTTP 200', async () => {
  const result = await checkPublicMcp(fetchReturning(fakeResponse(200, { 'content-type': 'application/json' }, ERROR_BODY)));
  assert.equal(result.ok, false);
});

test('checkPublicMcp rejects a non-2xx status', async () => {
  const result = await checkPublicMcp(fetchReturning(fakeResponse(500, {}, 'oops')));
  assert.equal(result.ok, false);
  assert.equal(result.status, 500);
});

test('checkPublicMcp reports a network failure without throwing', async () => {
  const result = await checkPublicMcp(fetchThrowing());
  assert.equal(result.ok, false);
  assert.equal(result.error, 'request failed');
});

test('checkMemberMcp requires both 401 and a WWW-Authenticate challenge', async () => {
  const withChallenge = await checkMemberMcp(fetchReturning(fakeResponse(401, { 'www-authenticate': 'Bearer realm="mcp"' }, '')));
  assert.equal(withChallenge.ok, true);
  assert.equal(withChallenge.requiresAuth, true);

  const withoutChallenge = await checkMemberMcp(fetchReturning(fakeResponse(401, {}, '')));
  assert.equal(withoutChallenge.ok, false);
});

test('checkMemberMcp treats a bare 403 as not the expected OAuth challenge', async () => {
  const result = await checkMemberMcp(fetchReturning(fakeResponse(403, {}, '')));
  assert.equal(result.ok, false);
});

test('checkMemberMcp reports a network failure without throwing', async () => {
  const result = await checkMemberMcp(fetchThrowing());
  assert.equal(result.ok, false);
});

test('checkSkill looks for an installed SKILL.md at the canonical shared path', () => {
  const cwd = makeTempDir();
  try {
    const before = checkSkill(cwd);
    assert.equal(before.present, false);
    mkdirSync(path.join(cwd, '.agents', 'skills', SKILL_NAME), { recursive: true });
    writeFileSync(path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md'), '# skill\n', 'utf8');
    const after = checkSkill(cwd);
    assert.equal(after.present, true);
  } finally {
    removeTempDir(cwd);
  }
});

test('runDoctor is unhealthy when the skill is missing even if both endpoints are fine', async () => {
  const cwd = makeTempDir();
  try {
    const fetchImpl: FetchLike = async (url) => {
      if (url === PUBLIC_MCP_URL) return fakeResponse(200, { 'content-type': 'application/json' }, SUCCESS_BODY);
      if (url === MEMBER_MCP_URL) return fakeResponse(401, { 'www-authenticate': 'Bearer' }, '');
      throw new Error('unexpected url');
    };
    const report = await runDoctor(cwd, fetchImpl);
    assert.equal(report.publicMcp.ok, true);
    assert.equal(report.memberMcp.ok, true);
    assert.equal(report.skill.present, false);
    assert.equal(report.healthy, false);
  } finally {
    removeTempDir(cwd);
  }
});

test('runDoctor is unhealthy when a config file exists but is missing the member entry', async () => {
  const cwd = makeTempDir();
  try {
    writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: {} }), 'utf8');
    mkdirSync(path.join(cwd, '.agents', 'skills', SKILL_NAME), { recursive: true });
    writeFileSync(path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md'), '# skill\n', 'utf8');
    const fetchImpl: FetchLike = async (url) => {
      if (url === PUBLIC_MCP_URL) return fakeResponse(200, { 'content-type': 'application/json' }, SUCCESS_BODY);
      return fakeResponse(401, { 'www-authenticate': 'Bearer' }, '');
    };
    const report = await runDoctor(cwd, fetchImpl);
    assert.equal(report.healthy, false);
  } finally {
    removeTempDir(cwd);
  }
});

test('runDoctor is healthy once init has run, the skill exists, and both endpoints behave', async () => {
  const cwd = makeTempDir();
  try {
    const plan = buildPlan(['claude-code'], cwd, false);
    applyPlan(plan);
    mkdirSync(path.join(cwd, '.agents', 'skills', SKILL_NAME), { recursive: true });
    writeFileSync(path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md'), '# skill\n', 'utf8');
    const fetchImpl: FetchLike = async (url) => {
      if (url === PUBLIC_MCP_URL) return fakeResponse(200, { 'content-type': 'application/json' }, SUCCESS_BODY);
      if (url === MEMBER_MCP_URL) return fakeResponse(401, { 'www-authenticate': 'Bearer' }, '');
      throw new Error('unexpected url');
    };
    const report = await runDoctor(cwd, fetchImpl);
    const claudeCodeConfig = report.configs.find((c) => c.client === 'claude-code');
    assert.ok(claudeCodeConfig?.servers.some((s) => s.serverName === MEMBER_SERVER_NAME && s.present));
    assert.equal(report.healthy, true);
  } finally {
    removeTempDir(cwd);
  }
});
