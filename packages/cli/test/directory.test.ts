import test from 'node:test';
import assert from 'node:assert/strict';

import { runDirectoryCitiesCommand, runDirectoryVenuesCommand } from '../src/commands/directory.ts';
import { DEFAULT_API_URL, DIRECTORY_CITIES_PATH } from '../src/constants.ts';
import type { DirectoryFetch } from '../src/directory.ts';
import { CapturingWritable } from './helpers.ts';

function jsonResponse(status: number, body: unknown) {
  return { status, json: async () => body };
}

test('directory cities calls the real public endpoint and prints the envelope data', async () => {
  const calls: string[] = [];
  const fetchImpl: DirectoryFetch = async (url) => {
    calls.push(url);
    return jsonResponse(200, { status: 200, data: { cities: [{ city_key: 'austin-tx', city: 'Austin', region: 'TX', country: 'US', venue_count: 12 }] } });
  };
  const stdout = new CapturingWritable();
  const code = await runDirectoryCitiesCommand({ stdout: stdout.stream, fetchImpl });
  assert.equal(code, 0);
  assert.equal(calls[0], `${DEFAULT_API_URL}${DIRECTORY_CITIES_PATH}`);
  assert.ok(stdout.text().includes('austin-tx'));
});

test('directory cities --agent json prints exactly one JSON document', async () => {
  const fetchImpl: DirectoryFetch = async () => jsonResponse(200, { status: 200, data: { cities: [] } });
  const stdout = new CapturingWritable();
  const code = await runDirectoryCitiesCommand({ stdout: stdout.stream, fetchImpl, agent: 'json' });
  assert.equal(code, 0);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.command, 'directory cities');
  assert.equal(doc.ok, true);
});

test('directory cities sanitizes a network failure instead of leaking internals', async () => {
  const fetchImpl: DirectoryFetch = async () => {
    throw new Error('ECONNREFUSED 10.0.0.5:443 some internal detail');
  };
  const stdout = new CapturingWritable();
  const code = await runDirectoryCitiesCommand({ stdout: stdout.stream, fetchImpl, agent: 'json' });
  assert.equal(code, 1);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.ok, false);
  assert.ok(!String(doc.error).includes('10.0.0.5'));
});

test('directory venues requires --city and never calls the network without it', async () => {
  let called = false;
  const fetchImpl: DirectoryFetch = async () => {
    called = true;
    return jsonResponse(200, { status: 200, data: {} });
  };
  const stdout = new CapturingWritable();
  const code = await runDirectoryVenuesCommand({ stdout: stdout.stream, fetchImpl, agent: 'json' });
  assert.equal(code, 2);
  assert.equal(called, false);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.ok, false);
});

test('directory venues --city calls the city endpoint and lists venues', async () => {
  const calls: string[] = [];
  const fetchImpl: DirectoryFetch = async (url) => {
    calls.push(url);
    return jsonResponse(200, {
      status: 200,
      data: { city: { city_key: 'austin-tx', city: 'Austin' }, venues: [{ id: '1', name: 'Moody Center', venue_type: 'arena', capacity: 15000 }], hotels: [] },
    });
  };
  const stdout = new CapturingWritable();
  const code = await runDirectoryVenuesCommand({ stdout: stdout.stream, fetchImpl, city: 'austin-tx' });
  assert.equal(code, 0);
  assert.ok(calls[0]?.endsWith('/api/v1/public/directory/cities/austin-tx'));
  assert.ok(stdout.text().includes('Moody Center'));
});

test('a real HTTP 503 is a failure even when the JSON body itself claims status: 200', async () => {
  const fetchImpl: DirectoryFetch = async () => jsonResponse(503, { status: 200, data: { cities: [] } });
  const stdout = new CapturingWritable();
  const code = await runDirectoryCitiesCommand({ stdout: stdout.stream, fetchImpl, agent: 'json' });
  assert.equal(code, 1);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.ok, false);
});

test('a 200 response missing the cities field is a clean structured error, not a crash', async () => {
  const fetchImpl: DirectoryFetch = async () => jsonResponse(200, { status: 200, data: { somethingElse: true } });
  const stdout = new CapturingWritable();
  const code = await runDirectoryCitiesCommand({ stdout: stdout.stream, fetchImpl, agent: 'json' });
  assert.equal(code, 1);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.ok, false);
  assert.equal(typeof doc.error, 'string');
});

test('a 200 response missing the venues field is a clean structured error, not a crash', async () => {
  const fetchImpl: DirectoryFetch = async () => jsonResponse(200, { status: 200, data: { city: { city_key: 'x', city: 'X' } } });
  const stdout = new CapturingWritable();
  const code = await runDirectoryVenuesCommand({ stdout: stdout.stream, fetchImpl, city: 'x', agent: 'json' });
  assert.equal(code, 1);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.ok, false);
});

test('terminal control characters in a city name from the server never reach stdout raw', async () => {
  const hostile = 'Austin\u001b[31m INJECTED\u0007';
  const fetchImpl: DirectoryFetch = async () =>
    jsonResponse(200, { status: 200, data: { cities: [{ city_key: 'austin-tx', city: hostile, region: null, country: null, venue_count: 1 }] } });
  const stdout = new CapturingWritable();
  const code = await runDirectoryCitiesCommand({ stdout: stdout.stream, fetchImpl });
  assert.equal(code, 0);
  const text = stdout.text();
  assert.ok(!text.includes('\u001b'));
  assert.ok(!text.includes('\u0007'));
  assert.ok(text.includes('Austin'));
});

test('terminal control characters in a venue name from the server never reach stdout raw', async () => {
  const hostile = 'Moody Center\u001b]0;pwned\u0007';
  const fetchImpl: DirectoryFetch = async () =>
    jsonResponse(200, {
      status: 200,
      data: { city: { city_key: 'austin-tx', city: 'Austin' }, venues: [{ id: '1', name: hostile, venue_type: null, capacity: null }], hotels: [] },
    });
  const stdout = new CapturingWritable();
  const code = await runDirectoryVenuesCommand({ stdout: stdout.stream, fetchImpl, city: 'austin-tx' });
  assert.equal(code, 0);
  const text = stdout.text();
  assert.ok(!text.includes('\u001b'));
  assert.ok(!text.includes('\u0007'));
});

test('terminal control characters in a server error message never reach stdout raw', async () => {
  const hostile = 'not found\u001b[2Jdone';
  const fetchImpl: DirectoryFetch = async () => jsonResponse(404, { status: 404, message: hostile });
  const stdout = new CapturingWritable();
  const code = await runDirectoryVenuesCommand({ stdout: stdout.stream, fetchImpl, city: 'nowhere', agent: 'json' });
  assert.equal(code, 1);
  assert.ok(!stdout.text().includes('\u001b'));
});

test('directory venues surfaces a non-2xx status without leaking the raw body', async () => {
  const fetchImpl: DirectoryFetch = async () => jsonResponse(404, { status: 404, message: 'not found' });
  const stdout = new CapturingWritable();
  const code = await runDirectoryVenuesCommand({ stdout: stdout.stream, fetchImpl, city: 'nowhere', agent: 'json' });
  assert.equal(code, 1);
  const doc = JSON.parse(stdout.text()) as Record<string, unknown>;
  assert.equal(doc.ok, false);
  assert.equal(doc.error, 'not found');
});
