import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { validateUef } from '@soundchecklive/uef';
import { checkListing } from './catalog.mjs';

const url = 'https://marketplace.example/';
const hosted = 'https://soundchecklive.github.io/live-event-tools/';
const endpoint = 'https://api.soundchecklive.io/api/v1/public/uef/submissions';
const html = readFileSync(new URL('../dist/uef-marketplace.html', import.meta.url));
const luma = JSON.parse(readFileSync(new URL('./listings/luma.json', import.meta.url), 'utf8'));
let browser;

before(async () => {
  const executablePath = process.env.CHROME_BIN ??
    ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(path => existsSync(path));
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
});
after(async () => browser?.close());

async function visit(t, hash, width = 1280, respond) {
  const root = respond ? hosted : url;
  const sent = [];
  const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true });
  const problems = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(problems, []);
  });
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    if (respond && message.location().url === endpoint && message.text().startsWith('Failed to load resource')) return;
    if (message.type() === 'error') problems.push(message.text().slice(0, 140));
  });
  page.on('request', request => {
    if (respond && request.url() === endpoint) return;
    if (request.url() !== root && !/^(blob|data):/.test(request.url())) problems.push(request.url());
  });
  if (respond) {
    await page.route(endpoint, async route => {
      const request = route.request();
      assert.equal(request.method(), 'POST');
      assert.equal(request.headers()['content-type'], 'application/json');
      for (const name of ['cookie', 'authorization', 'referer']) assert.equal(request.headers()[name], undefined);
      const proposal = request.postDataJSON();
      sent.push(proposal);
      const reply = await respond(proposal, sent.length);
      await route.fulfill({ ...reply, headers: { 'access-control-allow-origin': new URL(root).origin } });
    });
  }
  await page.route(root, route => route.fulfill({ contentType: 'text/html', body: html }));
  page.setDefaultTimeout(8000);
  await page.goto(root + hash);
  const field = id => page.locator('#draft-' + id);
  const save = async (label, filename) => {
    const next = page.waitForEvent('download');
    await field('files').getByRole('button', { name: label, exact: true }).click();
    const download = await next;
    assert.equal(download.suggestedFilename(), filename);
    return JSON.parse(readFileSync(await download.path(), 'utf8'));
  };
  return { page, field, save, sent, review: id => page.locator('#review-' + id) };
}

test('a new listing works offline on mobile, reopens and passes the CLI validator', async t => {
  const { page, field, save } = await visit(t, '#build', 390);
  await field('name').fill('Stage Book');
  assert.equal(await field('id').inputValue(), 'stage_book');
  await field('homepage').fill('https://example.org/');
  await field('auth').selectOption('oauth2');
  await field('scope').fill('Event times only.');
  await field('docs').fill('https://example.org/events');
  await field('timed').click();
  await field('path-1').fill('details.name');
  await field('samples').locator('summary').click();
  await field('example').click();
  assert.match(await field('result').innerText(), /3 events mapped and 1 refused/);
  assert.equal(await page.locator('#review-action button').count(), 0);
  assert.match(await page.locator('#review-hint').innerText(), /online builder/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.equal(page.url(), url + '#build');
  await field('add').click();
  await field('side').selectOption('inputs');
  await field('docs').fill('https://example.org/create');
  await field('key-0').fill('events[].title');
  await field('path-0').fill('displayName');
  const tool = await save('Download listing', 'stage_book.json');
  const sample = await save('Download UEF sample', 'stage_book-example.json');
  assert.deepEqual(sample, checkListing(tool).tested.example);
  assert.equal(validateUef(sample).valid, true);
  assert.equal(tool.inputs[0].fields.title, 'displayName');
  assert.equal(tool.outputs[0].fields.title, 'details.name');
  assert.equal(tool.outputs[0].sample.cases[0].input.details.name, 'Example show 1');
  await field('reset').click();
  await field('file').setInputFiles({ name: 'stage_book.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(tool)) });
  await field('status').getByText('Opened local listing').waitFor();
  assert.deepEqual(await save('Download listing', 'stage_book.json'), tool);
});

test('an input correction keeps the output intact and never changes the published tool', async t => {
  const { page, field, save } = await visit(t, '#browse?tool=luma&capability=inputs%2Fevents');
  await page.locator('#detail').getByRole('button', { name: 'Edit mapping' }).click();
  assert.equal(await field('side').inputValue(), 'inputs');
  assert.equal(await field('name').isEditable(), false);
  await field('path-0').fill('edited.title');
  await field('changes').locator('summary').click();
  assert.match(await field('changes').innerText(), /Accepts events · Changed title/);
  const tool = await save('Download listing', 'luma.json');
  assert.deepEqual(tool.outputs, luma.outputs);
  assert.equal(tool.inputs[0].fields.title, 'edited.title');
  assert.ok(!page.url().includes('edited'));
  await page.locator('#browse-link').click();
  assert.ok(!(await page.locator('#detail').innerText()).includes('edited.title'));
  await page.locator('#build-link').click();
  assert.equal(await field('path-0').inputValue(), 'edited.title');
});

test('invalid edits block export and Go to field returns to the problem mapping', async t => {
  const { page, field, save } = await visit(t, '#build?tool=luma');
  assert.deepEqual(await save('Download listing', 'luma.json'), luma);
  const location = Object.keys(luma.outputs[0].fields).indexOf('location');
  const fallback = field('fallback-' + location);
  const saved = await fallback.inputValue();
  await field('key-' + location).fill('notes');
  assert.match(await field('result').innerText(), /accepts a fallback/);
  await field('key-' + location).fill('location');
  assert.equal(await fallback.inputValue(), saved);
  assert.deepEqual(await save('Download listing', 'luma.json'), luma);
  await field('key-1').fill('external_id');
  assert.match(await field('result').innerText(), /only once/);
  assert.equal(await field('files').locator('button').count(), 0);
  assert.equal(await field('json').textContent(), '');
  await field('operation').selectOption('1');
  await field('fix').click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'draft-key-1');
  await field('key-1').fill('title');
  await field('path-1').fill('different_name');
  assert.equal(await field('files').locator('button').count(), 0);
  await field('fix').click();
  assert.equal(await field('cases').isVisible(), true);
  await field('path-1').fill('name');
  assert.deepEqual(await save('Download listing', 'luma.json'), luma);
});

test('a rejected file or cancelled switch preserves the current unsaved draft', async t => {
  const { page, field } = await visit(t, '#browse');
  await page.locator('#list').click();
  await page.locator('#community-actions').getByRole('button', { name: 'Build a listing' }).click();
  await field('name').fill('Unsubmitted tool');
  await field('file').setInputFiles({ name: 'tool.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...luma, native: [] })) });
  await field('status').getByText(/Could not open file/).waitFor();
  assert.equal(await field('name').inputValue(), 'Unsubmitted tool');
  page.once('dialog', dialog => dialog.dismiss());
  await field('source').selectOption('luma');
  assert.equal(await field('name').inputValue(), 'Unsubmitted tool');
  assert.equal(await field('source').inputValue(), '');
  assert.ok(!page.url().includes('unsubmitted'));
});

function accepted(proposal) {
  return { status: 201, json: { status: 201, data: { received: true, submission_id: proposal.submission_id } } };
}

test('a provider sends exactly the reviewed listing, only after consent, on a narrow screen', async t => {
  const { page, field, sent, review, save } = await visit(t, '#build', 375, accepted);
  await field('name').fill('Stage Book');
  await field('homepage').fill('https://example.org/');
  await field('auth').selectOption('oauth2');
  await field('scope').fill('Event times only.');
  await field('docs').fill('https://example.org/events');
  await field('timed').click();
  await field('samples').locator('summary').click();
  await field('example').click();
  const exported = await save('Download listing', 'stage_book.json');
  const start = review('action').getByRole('button', { name: 'Submit for review' });
  await start.click();
  assert.equal(await review('title').innerText(), 'Submit a new listing');
  assert.equal(await review('product').innerText(), 'Stage Book');
  assert.equal(await review('diff').isVisible(), false);
  assert.equal(await review('send').isEnabled(), false);
  await review('channel').selectOption('provider');
  await review('consent').check();
  await review('note').fill('  Check the example timezone.  ');
  assert.equal(await review('send').isEnabled(), false);
  await review('back').click();
  await field('scope').fill('Event names and times.');
  await start.click();
  assert.equal(await review('channel').inputValue(), 'provider');
  assert.equal(await review('consent').isChecked(), false);
  assert.equal(sent.length, 0);
  await review('file').locator('summary').click();
  assert.equal(await page.locator('#review').evaluate(el => el.scrollWidth > el.clientWidth), false);
  const text = await review('json').textContent();
  await review('consent').check();
  await review('send').click();
  await review('receipt').waitFor();
  assert.equal(sent.length, 1);
  const id = await review('reference').textContent();
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(sent[0], { submission_id: id, channel: 'provider', confirmed: true,
    note: 'Check the example timezone.', listing_json: text });
  assert.deepEqual(JSON.parse(text), { ...exported, scope: 'Event names and times.' });
  assert.equal(checkListing(JSON.parse(text)).tested.example.events.length, 3);
  await review('back').click();
  assert.equal(await start.count(), 0);
  assert.ok((await review('action').innerText()).includes(id));
  assert.deepEqual(await save('Download listing', 'stage_book.json'), JSON.parse(text));
  assert.equal(page.url(), hosted + '#build');
});

test('community edits are tied to the original bytes, with safe retries and no automatic publication', async t => {
  let respond;
  const held = new Promise(resolve => { respond = resolve; });
  const { page, field, review, sent } = await visit(t, '#browse?tool=luma&capability=inputs%2Fevents', 1280,
    (proposal, count) => count === 1 ? held : accepted(proposal));
  await page.locator('#detail').getByRole('button', { name: 'Edit mapping' }).click();
  assert.equal(await review('action').getByRole('button').count(), 0);
  assert.match(await review('hint').innerText(), /Change a mapping/);
  await field('path-0').fill('edited.title');
  await review('action').getByRole('button').click();
  assert.match(await review('diff').innerText(), /Accepts events · Changed title from name to edited\.title/);
  assert.equal(await review('title').innerText(), 'Submit a mapping change');
  await review('consent').check();
  const post = page.waitForRequest(endpoint);
  await review('send').dblclick();
  await post;
  assert.ok(await review('send').isDisabled());
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#review').isVisible());
  respond(accepted({ submission_id: 'wrong-reference' }));
  await review('error').getByText(/could not confirm/).waitFor();
  assert.equal(sent.length, 1);
  assert.equal(await review('receipt').isVisible(), false);
  await review('send').click();
  await review('receipt').waitFor();
  assert.deepEqual(sent[1], sent[0]);
  assert.equal(sent[0].base_sha256, createHash('sha256').update(readFileSync(new URL('./listings/luma.json', import.meta.url))).digest('hex'));
  assert.equal(sent[0].channel, 'community');
  assert.equal(Object.hasOwn(sent[0], 'note'), false);
  assert.equal(JSON.parse(sent[0].listing_json).inputs[0].fields.title, 'edited.title');
  await review('back').click();
  await page.locator('#browse-link').click();
  assert.ok(!(await page.locator('#detail').innerText()).includes('edited.title'));
});

test('stale and rate-limited proposals stay editable and changes get a fresh request ID', async t => {
  const { review, field, sent, save } = await visit(t, '#build?tool=luma', 1280,
    (_, n) => ({ status: n === 1 ? 429 : 409, json: { message: 'never display upstream response text' } }));
  await field('toggle').click();
  await field('scope').fill('Revised scope.');
  await review('action').getByRole('button').click();
  await review('consent').check();
  await review('send').click();
  await review('error').getByText(/Too many/).waitFor();
  await review('note').fill('Field change');
  assert.equal(await review('send').isDisabled(), true);
  await review('consent').check();
  await review('send').click();
  await review('error').getByText(/changed or already exists/).waitFor();
  assert.notEqual(sent[0].submission_id, sent[1].submission_id);
  assert.equal(await review('receipt').isVisible(), false);
  await review('back').click();
  assert.equal((await save('Download listing', 'luma.json')).scope, 'Revised scope.');
  await field('scope').fill('');
  assert.equal(await review('action').getByRole('button').count(), 0);
});
