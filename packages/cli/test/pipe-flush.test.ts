import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI_BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'soundchecklive-cli.ts');

test('piped stdout flushes payloads larger than 200 KB without truncation', async () => {
  const cities = Array.from({ length: 180 }, (_, index) => ({
    city_key: `city-${index}--tx--us`,
    city: `City ${index}`,
    region: 'TX',
    country: 'US',
    venue_count: index,
    summary: 'A'.repeat(1200),
  }));
  const payload = JSON.stringify({ data: { cities } });
  assert.ok(Buffer.byteLength(payload, 'utf8') > 200_000);

  const server = http.createServer((_req, res) => {
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json');
    res.end(payload);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [CLI_BIN, 'api', 'GET', '/api/v1/public/directory/cities', '--public', '--api-url', baseUrl, '--raw'],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      const outChunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => {
        child.stdout.pause();
        outChunks.push(chunk);
        setTimeout(() => child.stdout.resume(), 2);
      });
      child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
      child.once('error', reject);
      child.once('close', (code) => {
        resolve({
          code,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
        });
      });
    });

    assert.equal(result.code, 0, result.stderr);
    const parsed = JSON.parse(result.stdout) as { data: { cities: Array<{ city_key: string; summary: string }> } };
    assert.equal(parsed.data.cities.length, 180);
    assert.equal(parsed.data.cities[179]?.city_key, 'city-179--tx--us');
    assert.equal(parsed.data.cities[179]?.summary.length, 1200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
