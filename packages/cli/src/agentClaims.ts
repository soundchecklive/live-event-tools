import { AGENT_CLAIM_CLIENT_NAME, AGENT_CLAIM_REQUEST_TIMEOUT_MS } from './constants.ts';
import { buildAgentClaimsCreateRequest, buildAgentClaimsTokenCreateRequest } from './generated/apiClient.generated.ts';
import type { PollAgentClaimResponseBody, StartAgentClaimResponseBody } from './generated/apiClient.generated.ts';

export type AgentClaimFetch = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    redirect?: 'error' | 'follow' | 'manual';
  }
) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface StartAgentClaimData {
  claimToken: string;
  userCode: string;
  verificationUri: string;
  expiresInSeconds: number;
  intervalSeconds: number;
}

export interface AgentClaimApiKey {
  id: string;
  name: string;
  access: string;
}

export interface PollAgentClaimData {
  apiKey: AgentClaimApiKey;
  secret: string;
}

export type StartOutcome =
  | { kind: 'started'; data: StartAgentClaimData }
  | { kind: 'rate_limited' }
  | { kind: 'network_error'; message: string }
  | { kind: 'fatal'; message: string };

export type PollOutcome =
  | { kind: 'approved'; data: PollAgentClaimData }
  | { kind: 'pending' }
  | { kind: 'slow_down' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'rate_limited' }
  | { kind: 'network_error'; message: string }
  | { kind: 'fatal'; message: string };

interface GoEnvelopeBody {
  status?: unknown;
  code?: unknown;
  message?: unknown;
  data?: unknown;
}

const MAX_SANITIZED_MESSAGE_LENGTH = 300;
const FALLBACK_MESSAGE = 'request failed';
const NETWORK_ERROR_MESSAGE = 'request failed (network error or timeout)';

function stripHostileControlChars(value: unknown): string {
  if (typeof value !== 'string') return FALLBACK_MESSAGE;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (cleaned.length === 0) return FALLBACK_MESSAGE;
  return cleaned.length > MAX_SANITIZED_MESSAGE_LENGTH ? `${cleaned.slice(0, MAX_SANITIZED_MESSAGE_LENGTH)}...` : cleaned;
}

async function readBody(response: { json(): Promise<unknown> }): Promise<GoEnvelopeBody | null> {
  try {
    const parsed: unknown = await response.json();
    return typeof parsed === 'object' && parsed !== null ? (parsed as GoEnvelopeBody) : null;
  } catch {
    return null;
  }
}

function isPositiveFiniteInteger(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;
}

function isAgentClaimToken(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 4096;
}

const USER_CODE_FORMAT = /^\d{6}$/;
const MAX_EXPIRES_IN_SECONDS = 86_400;
const MAX_INTERVAL_SECONDS = 600;

function parseStartData(data: unknown): StartAgentClaimData | null {
  if (typeof data !== 'object' || data === null) return null;
  const candidate = data as Partial<Record<keyof StartAgentClaimResponseBody, unknown>>;
  const claimToken = candidate.claim_token;
  const userCode = candidate.user_code;
  const verificationUri = candidate.verification_uri;
  const expiresIn = candidate.expires_in;
  const interval = candidate.interval;
  if (!isAgentClaimToken(claimToken)) return null;
  if (typeof userCode !== 'string' || !USER_CODE_FORMAT.test(userCode)) return null;
  if (typeof verificationUri !== 'string' || verificationUri.length === 0) return null;
  if (!isPositiveFiniteInteger(expiresIn, MAX_EXPIRES_IN_SECONDS)) return null;
  if (!isPositiveFiniteInteger(interval, MAX_INTERVAL_SECONDS)) return null;
  return { claimToken, userCode, verificationUri, expiresInSeconds: expiresIn, intervalSeconds: interval };
}

function parsePollData(data: unknown): PollAgentClaimData | null {
  if (typeof data !== 'object' || data === null) return null;
  const candidate = data as Partial<Record<keyof PollAgentClaimResponseBody, unknown>>;
  const apiKey = candidate.api_key;
  const secret = candidate.secret;
  if (typeof apiKey !== 'object' || apiKey === null) return null;
  const apiKeyCandidate = apiKey as Record<string, unknown>;
  const { id, name, access } = apiKeyCandidate;
  if (typeof id !== 'string' || id.length === 0) return null;
  if (typeof name !== 'string' || name.length === 0) return null;
  if (access !== 'READ_ONLY' && access !== 'READ_WRITE') return null;
  if (typeof secret !== 'string' || secret.length === 0) return null;
  return { apiKey: { id, name, access }, secret };
}

export async function startAgentClaim(
  fetchImpl: AgentClaimFetch,
  apiUrl: string,
  signal?: AbortSignal
): Promise<StartOutcome> {
  const request = buildAgentClaimsCreateRequest({ client_name: AGENT_CLAIM_CLIENT_NAME });
  let response: { status: number; json(): Promise<unknown> };
  try {
    response = await fetchImpl(`${apiUrl}${request.path}`, {
      method: request.method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: request.body,
      redirect: 'error',
      signal: signal ?? AbortSignal.timeout(AGENT_CLAIM_REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { kind: 'network_error', message: NETWORK_ERROR_MESSAGE };
  }
  const body = await readBody(response);
  if (response.status === 429) return { kind: 'rate_limited' };
  if (response.status === 201 && body) {
    const data = parseStartData(body.data);
    if (data) return { kind: 'started', data };
    return { kind: 'fatal', message: 'the server returned an unexpected response shape' };
  }
  return { kind: 'fatal', message: stripHostileControlChars(body?.message) };
}

export async function pollAgentClaim(
  fetchImpl: AgentClaimFetch,
  apiUrl: string,
  claimToken: string,
  signal?: AbortSignal
): Promise<PollOutcome> {
  const request = buildAgentClaimsTokenCreateRequest({ claim_token: claimToken });
  let response: { status: number; json(): Promise<unknown> };
  try {
    response = await fetchImpl(`${apiUrl}${request.path}`, {
      method: request.method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: request.body,
      redirect: 'error',
      signal: signal ?? AbortSignal.timeout(AGENT_CLAIM_REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { kind: 'network_error', message: NETWORK_ERROR_MESSAGE };
  }
  const body = await readBody(response);
  if (response.status === 429) return { kind: 'rate_limited' };
  if (response.status === 200 && body) {
    const data = parsePollData(body.data);
    if (data) return { kind: 'approved', data };
    return { kind: 'fatal', message: 'the server returned an unexpected response shape' };
  }
  const code = typeof body?.code === 'string' ? body.code : undefined;
  if (code === 'authorization_pending') return { kind: 'pending' };
  if (code === 'slow_down') return { kind: 'slow_down' };
  if (code === 'access_denied') return { kind: 'denied' };
  if (code === 'expired_token') return { kind: 'expired' };
  return { kind: 'fatal', message: stripHostileControlChars(body?.message) };
}
