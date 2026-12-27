import {
  API_URL_ENV_VAR,
  DEFAULT_API_URL,
  MCP_URL_ENV_VAR,
  MEMBER_MCP_URL,
  PUBLIC_MCP_URL,
} from './constants.ts';

export class InvalidApiUrlError extends Error {}

function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

export function parseApiUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new InvalidApiUrlError(`--api-url must be a valid URL (got ${JSON.stringify(raw)})`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new InvalidApiUrlError('--api-url must not contain embedded credentials');
  }
  const loopback = isLoopbackHostname(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new InvalidApiUrlError('--api-url must use https:// (http:// is only allowed for localhost)');
  }
  if (url.search !== '' || url.hash !== '') {
    throw new InvalidApiUrlError('--api-url must not include a query string or fragment');
  }
  return url;
}

export function apiUrlBase(url: URL): string {
  const pathname = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${pathname}`;
}

export interface ResolveApiUrlInput {
  flag?: string | undefined;
  env?: string | undefined;
  saved?: string | undefined;
}

export function resolveApiUrl(input: ResolveApiUrlInput): string {
  const raw = input.flag ?? input.env ?? input.saved ?? DEFAULT_API_URL;
  return apiUrlBase(parseApiUrl(raw));
}

export interface ResolveMcpUrlInput {
  flag?: string | undefined;
  env?: string | undefined;
  apiUrlFlag?: string | undefined;
  apiUrlEnv?: string | undefined;
  savedApiUrl?: string | undefined;
  isPublic: boolean;
}

export function resolveMcpUrl(input: ResolveMcpUrlInput): string {
  const explicit = input.flag ?? input.env;
  if (explicit !== undefined) {
    return apiUrlBase(parseApiUrl(explicit));
  }
  const customApiRaw = input.apiUrlFlag ?? input.apiUrlEnv ?? input.savedApiUrl;
  if (customApiRaw !== undefined) {
    const customBase = apiUrlBase(parseApiUrl(customApiRaw));
    if (customBase !== DEFAULT_API_URL) {
      return `${customBase}${input.isPublic ? '/public/mcp' : '/mcp'}`;
    }
  }
  return input.isPublic ? PUBLIC_MCP_URL : MEMBER_MCP_URL;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function normalizeApiPath(rawPath: string): string {
  if (rawPath.length === 0) {
    throw new InvalidApiUrlError('API path must not be empty');
  }
  if (hasControlChar(rawPath)) {
    throw new InvalidApiUrlError('API path must not contain control characters');
  }
  if (rawPath.includes('\\')) {
    throw new InvalidApiUrlError('API path must not contain backslashes');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPath)) {
    throw new InvalidApiUrlError('API path must be a relative path starting with "/", not a full URL');
  }
  if (rawPath.startsWith('//')) {
    throw new InvalidApiUrlError('API path must not be protocol-relative ("//")');
  }
  if (!rawPath.startsWith('/')) {
    throw new InvalidApiUrlError('API path must start with "/"');
  }
  if (rawPath.includes('#')) {
    throw new InvalidApiUrlError('API path must not include a fragment ("#")');
  }
  const queryIndex = rawPath.indexOf('?');
  const pathOnly = queryIndex === -1 ? rawPath : rawPath.slice(0, queryIndex);
  const segments = pathOnly.split('/');
  for (const segment of segments) {
    if (segment === '..') {
      throw new InvalidApiUrlError('API path must not contain ".." segments');
    }
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new InvalidApiUrlError('API path contains invalid percent-encoding');
    }
    if (decoded === '..' || decoded.includes('/') || decoded.includes('\\')) {
      throw new InvalidApiUrlError('API path must not contain encoded traversal segments');
    }
  }
  return rawPath;
}

export { API_URL_ENV_VAR, DEFAULT_API_URL, MCP_URL_ENV_VAR };

export function isSafeToOpen(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.username !== '' || url.password !== '') return false;
    const loopback = isLoopbackHostname(url.hostname);
    return url.protocol === 'https:' || (url.protocol === 'http:' && loopback);
  } catch {
    return false;
  }
}
