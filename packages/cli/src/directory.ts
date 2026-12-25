import { DEFAULT_API_URL, DIRECTORY_REQUEST_TIMEOUT_MS } from './constants.ts';
import { buildDirectoryCitiesListRequest, buildDirectoryCityDetailRequest } from './generated/apiClient.generated.ts';
import type {
  DirectoryCitiesListRequest,
  DirectoryCitiesResponseBody,
  DirectoryCity,
  DirectoryCityDetailRequest,
  DirectoryCityResponseBody,
  DirectoryVenueSummary,
} from './generated/apiClient.generated.ts';

export type { DirectoryCity, DirectoryVenueSummary };

export interface DirectoryResult<T> {
  ok: boolean;
  status?: number;
  data?: T;
  error?: string;
}

export type DirectoryFetch = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<{ status: number; json(): Promise<unknown> }>;

interface Envelope {
  data?: unknown;
  message?: string;
}

function isEnvelope(value: unknown): value is Envelope {
  return typeof value === 'object' && value !== null;
}

export function sanitizeForTerminal(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

async function getJson<T>(
  fetchImpl: DirectoryFetch,
  apiUrl: string,
  request: DirectoryCitiesListRequest | DirectoryCityDetailRequest,
  validate: (data: unknown) => data is T
): Promise<DirectoryResult<T>> {
  let response: { status: number; json(): Promise<unknown> };
  try {
    response = await fetchImpl(`${apiUrl}${request.path}`, {
      method: request.method,
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(DIRECTORY_REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, error: 'request failed (network error or timeout)' };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, status: response.status, error: 'request failed (invalid response)' };
  }

  const envelope = isEnvelope(body) ? body : { data: body };

  if (response.status < 200 || response.status >= 300) {
    const message = typeof envelope.message === 'string' ? sanitizeForTerminal(envelope.message) : 'request failed';
    return { ok: false, status: response.status, error: message || 'request failed' };
  }

  if (!validate(envelope.data)) {
    return { ok: false, status: response.status, error: 'request failed (unexpected response shape)' };
  }
  return { ok: true, status: response.status, data: envelope.data };
}

export type DirectoryCitiesResponse = DirectoryCitiesResponseBody;

function isDirectoryCity(value: unknown): value is DirectoryCity {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.city_key === 'string' && typeof candidate.city === 'string';
}

function isDirectoryCitiesResponse(value: unknown): value is DirectoryCitiesResponse {
  if (typeof value !== 'object' || value === null) return false;
  const cities = (value as Record<string, unknown>).cities;
  return Array.isArray(cities) && cities.every(isDirectoryCity);
}

export function listDirectoryCities(
  fetchImpl: DirectoryFetch,
  apiUrl: string = DEFAULT_API_URL
): Promise<DirectoryResult<DirectoryCitiesResponse>> {
  return getJson<DirectoryCitiesResponse>(
    fetchImpl,
    apiUrl,
    buildDirectoryCitiesListRequest(),
    isDirectoryCitiesResponse
  );
}

export type DirectoryCityResponse = DirectoryCityResponseBody;

function isDirectoryVenueSummary(value: unknown): value is DirectoryVenueSummary {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === 'string' && typeof candidate.name === 'string';
}

function isDirectoryCityResponse(value: unknown): value is DirectoryCityResponse {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return isDirectoryCity(candidate.city) && Array.isArray(candidate.venues) && candidate.venues.every(isDirectoryVenueSummary);
}

export function getDirectoryCity(
  fetchImpl: DirectoryFetch,
  cityKey: string,
  apiUrl: string = DEFAULT_API_URL
): Promise<DirectoryResult<DirectoryCityResponse>> {
  return getJson<DirectoryCityResponse>(
    fetchImpl,
    apiUrl,
    buildDirectoryCityDetailRequest(cityKey),
    isDirectoryCityResponse
  );
}
