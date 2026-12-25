import { existsSync } from 'node:fs';
import path from 'node:path';

import { CLIENTS } from './clients.ts';
import * as jsonConfig from './config/json.ts';
import * as tomlConfig from './config/toml.ts';
import { MEMBER_MCP_URL, MEMBER_SERVER_NAME, PUBLIC_MCP_URL, SKILL_NAME } from './constants.ts';
import { KNOWN_SERVER_NAMES, expectedValueFor } from './plan.ts';
import type { ClientId } from './types.ts';

export interface DoctorServerCheck {
  serverName: string;
  present: boolean;
}

export interface DoctorConfigCheck {
  client: ClientId;
  configPath: string | null;
  fileExists: boolean;
  servers: DoctorServerCheck[];
}

export interface DoctorSkillCheck {
  present: boolean;
  checkedPaths: string[];
}

export interface DoctorEndpointCheck {
  ok: boolean;
  status?: number;
  requiresAuth?: boolean;
  error?: string;
}

export interface DoctorReport {
  configs: DoctorConfigCheck[];
  skill: DoctorSkillCheck;
  publicMcp: DoctorEndpointCheck;
  memberMcp: DoctorEndpointCheck;
  healthy: boolean;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function checkConfigs(cwd: string): DoctorConfigCheck[] {
  return CLIENTS.map((client) => {
    if (!client.mcp) return { client: client.id, configPath: null, fileExists: false, servers: [] };
    const configPath = path.join(cwd, client.mcp.configRelativePath);
    const fileExists = existsSync(configPath);
    const data = client.mcp.format === 'json' ? jsonConfig.readJsonConfig(configPath).data : tomlConfig.readTomlConfig(configPath).data;
    const tableKey = client.mcp.format === 'json' ? 'mcpServers' : 'mcp_servers';
    const table = (data[tableKey] ?? {}) as Record<string, unknown>;
    const servers = KNOWN_SERVER_NAMES.map((serverName) => {
      const expected = expectedValueFor(client.id, serverName);
      return { serverName, present: expected !== null && sameValue(table[serverName], expected) };
    });
    return { client: client.id, configPath, fileExists, servers };
  });
}

export function checkSkill(cwd: string): DoctorSkillCheck {
  const checkedPaths = [
    path.join(cwd, '.agents', 'skills', SKILL_NAME, 'SKILL.md'),
    path.join(cwd, '.claude', 'skills', SKILL_NAME, 'SKILL.md'),
    path.join(cwd, '.cursor', 'skills', SKILL_NAME, 'SKILL.md'),
    path.join(cwd, '.codex', 'skills', SKILL_NAME, 'SKILL.md'),
    path.join(cwd, '.gemini', 'skills', SKILL_NAME, 'SKILL.md'),
    path.join(cwd, '.opencode', 'skills', SKILL_NAME, 'SKILL.md'),
  ];
  const present = checkedPaths.some((candidate) => existsSync(candidate));
  return { present, checkedPaths };
}

export interface FetchResponseLike {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }
) => Promise<FetchResponseLike>;

function jsonRpcInitializeBody(): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'soundchecklive-cli-doctor', version: '0.1.0' },
    },
  });
}

async function postJsonRpc(fetchImpl: FetchLike, url: string): Promise<FetchResponseLike | null> {
  try {
    return await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: jsonRpcInitializeBody(),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return null;
  }
}

function extractJsonRpcPayload(contentType: string, raw: string): unknown {
  if (contentType.includes('text/event-stream')) {
    const dataLine = raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('data:'))
      .pop();
    if (dataLine === undefined) return undefined;
    return JSON.parse(dataLine.slice('data:'.length).trim());
  }
  return JSON.parse(raw);
}

async function isSuccessfulInitialize(response: FetchResponseLike): Promise<boolean> {
  try {
    const contentType = response.headers.get('content-type') ?? '';
    const raw = await response.text();
    const payload = extractJsonRpcPayload(contentType, raw);
    if (typeof payload !== 'object' || payload === null) return false;
    const record = payload as Record<string, unknown>;
    return 'result' in record && !('error' in record);
  } catch {
    return false;
  }
}

export async function checkPublicMcp(fetchImpl: FetchLike): Promise<DoctorEndpointCheck> {
  const response = await postJsonRpc(fetchImpl, PUBLIC_MCP_URL);
  if (response === null) return { ok: false, error: 'request failed' };
  if (response.status < 200 || response.status >= 300) return { ok: false, status: response.status };
  return { ok: await isSuccessfulInitialize(response), status: response.status };
}

export async function checkMemberMcp(fetchImpl: FetchLike): Promise<DoctorEndpointCheck> {
  const response = await postJsonRpc(fetchImpl, MEMBER_MCP_URL);
  if (response === null) return { ok: false, error: 'request failed' };
  const hasChallenge = response.headers.get('www-authenticate') !== null;
  const requiresAuth = response.status === 401 && hasChallenge;
  return { ok: requiresAuth, status: response.status, requiresAuth };
}

function configsComplete(configs: DoctorConfigCheck[]): boolean {
  return configs.every((config) => {
    if (config.configPath === null || !config.fileExists) return true;
    return config.servers.some((server) => server.serverName === MEMBER_SERVER_NAME && server.present);
  });
}

export async function runDoctor(cwd: string, fetchImpl: FetchLike): Promise<DoctorReport> {
  const [publicMcp, memberMcp] = await Promise.all([checkPublicMcp(fetchImpl), checkMemberMcp(fetchImpl)]);
  const configs = checkConfigs(cwd);
  const skill = checkSkill(cwd);
  const healthy = publicMcp.ok && memberMcp.ok && skill.present && configsComplete(configs);
  return { configs, skill, publicMcp, memberMcp, healthy };
}
