import { API_URL_ENV_VAR, DEFAULT_API_URL } from './constants.ts';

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
}

export function resolveApiUrl(input: ResolveApiUrlInput): string {
  const raw = input.flag ?? input.env ?? DEFAULT_API_URL;
  return apiUrlBase(parseApiUrl(raw));
}

export { API_URL_ENV_VAR, DEFAULT_API_URL };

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
