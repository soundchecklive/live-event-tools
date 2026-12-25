import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_API_URL, InvalidApiUrlError, isSafeToOpen, parseApiUrl, resolveApiUrl } from '../src/urls.ts';

test('parseApiUrl accepts a plain https origin', () => {
  const url = parseApiUrl('https://dev.api.soundchecklive.io');
  assert.equal(url.origin, 'https://dev.api.soundchecklive.io');
});

test('parseApiUrl rejects a non-URL string', () => {
  assert.throws(() => parseApiUrl('not a url'), InvalidApiUrlError);
});

test('parseApiUrl rejects http:// for a non-local host', () => {
  assert.throws(() => parseApiUrl('http://api.soundchecklive.io'), InvalidApiUrlError);
});

test('parseApiUrl allows http:// for localhost (local dev server)', () => {
  const url = parseApiUrl('http://localhost:4000');
  assert.equal(url.hostname, 'localhost');
});

test('parseApiUrl rejects embedded credentials', () => {
  assert.throws(() => parseApiUrl('https://user:pass@api.soundchecklive.io'), InvalidApiUrlError);
});

test('parseApiUrl rejects a query string or fragment', () => {
  assert.throws(() => parseApiUrl('https://api.soundchecklive.io/?x=1'), InvalidApiUrlError);
  assert.throws(() => parseApiUrl('https://api.soundchecklive.io/#frag'), InvalidApiUrlError);
});

test('resolveApiUrl: --api-url flag wins over the env var and the default', () => {
  assert.equal(
    resolveApiUrl({ flag: 'https://dev.api.soundchecklive.io', env: 'https://env.example.com' }),
    'https://dev.api.soundchecklive.io'
  );
});

test('resolveApiUrl: SOUNDCHECK_API_URL env wins over the default when no flag is given', () => {
  assert.equal(resolveApiUrl({ env: 'https://dev.api.soundchecklive.io' }), 'https://dev.api.soundchecklive.io');
});

test('resolveApiUrl: falls back to the published default with neither flag nor env', () => {
  assert.equal(resolveApiUrl({}), DEFAULT_API_URL);
});

test('resolveApiUrl: an invalid --api-url still throws even if a valid env var is also set', () => {
  assert.throws(() => resolveApiUrl({ flag: 'javascript:alert(1)', env: 'https://dev.api.soundchecklive.io' }), InvalidApiUrlError);
});

test('isSafeToOpen accepts https and rejects everything else a hostile backend might send', () => {
  assert.equal(isSafeToOpen('https://app.soundchecklive.io/agent-claim'), true);
  assert.equal(isSafeToOpen('http://localhost:3000/agent-claim'), true);
  assert.equal(isSafeToOpen('javascript:alert(1)'), false);
  assert.equal(isSafeToOpen('file:///etc/passwd'), false);
  assert.equal(isSafeToOpen('http://app.soundchecklive.io/agent-claim'), false);
  assert.equal(isSafeToOpen('https://user:pass@app.soundchecklive.io/agent-claim'), false);
  assert.equal(isSafeToOpen('not a url'), false);
});
