import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { validateUef } from '@soundchecklive/uef';
import { checkListing } from './catalog.mjs';

const url = 'https://marketplace.example/';
const html = readFileSync(new URL('../dist/uef-marketplace.html', import.meta.url));
const luma = JSON.parse(readFileSync(new URL('./listings/luma.json', import.meta.url), 'utf8'));
let browser;

before(async () => {
  const executablePath = process.env.CHROME_BIN ??
    ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(path => existsSync(path));
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
});
after(async () => browser?.close());

async function visit(t, hash, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true });
  const problems = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(problems, []);
  });
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') problems.push(message.text().slice(0, 140));
  });
  page.on('request', request => {
    if (request.url() !== url && !/^(blob|data):/.test(request.url())) problems.push(request.url());
  });
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: html }));
  page.setDefaultTimeout(8000);
  await page.goto(url + hash);
  const field = id => page.locator('#draft-' + id);
  const save = async (label, filename) => {
    const next = page.waitForEvent('download');
    await field('files').getByRole('button', { name: label, exact: true }).click();
    const download = await next;
    assert.equal(download.suggestedFilename(), filename);
    return JSON.parse(readFileSync(await download.path(), 'utf8'));
  };
  return { page, field, save };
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
