import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { UEF_SCHEMA_VERSION } from '@soundchecklive/uef';

const read = ext => readFileSync(new URL('../dist/uef-marketplace.' + ext, import.meta.url), 'utf8');
const html = read('html');
const data = JSON.parse(read('json'));

test('the hosted page and JSON export carry the same current UEF catalog', () => {
  const embedded = html.match(/<script type="application\/json" id="data">([\s\S]+?)<\/script>/);
  assert.ok(embedded);
  assert.deepEqual(JSON.parse(embedded[1]), data);
  assert.equal(data.version, UEF_SCHEMA_VERSION);
  assert.ok(data.listings.length > 0 && data.fields.length > 0);
  assert.ok(html.includes('UEF ' + data.version));
  assert.match(html, /href="https:\/\/soundchecklive\.github\.io\/live-event-tools\/uef-marketplace\.json"/);
  assert.match(html, /href="https:\/\/docs\.soundchecklive\.io\/features\/imports\/universal-event-format"/);
});

test('the shipped script matches the content policy and the page has no remote asset dependencies', () => {
  const script = html.match(/<script type="module">([\s\S]+?)<\/script>/);
  assert.ok(script);
  const hash = createHash('sha256').update(script[1]).digest('base64');
  assert.ok(html.includes("script-src 'sha256-" + hash + "'"));
  assert.ok(html.includes("default-src 'none'; img-src data:;"));
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.deepEqual(policy.split('; ').filter(rule => rule.startsWith('connect-src ')),
    ['connect-src https://api.soundchecklive.io/api/v1/public/uef/submissions']);
  assert.doesNotMatch(html, /<(?:script|img)\b[^>]*\bsrc=|<link rel="stylesheet"/);
  assert.match(html, /<link rel="icon" href="data:/);
});
