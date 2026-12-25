import test from 'node:test';
import assert from 'node:assert/strict';

import { cliVersion, renderBanner } from '../src/banner.ts';

test('renderBanner includes the tagline and a version', () => {
  const banner = renderBanner();
  assert.ok(banner.includes('Soundcheck CLI'));
  assert.ok(banner.includes('Live-event ops for your terminal and coding agents'));
  assert.match(cliVersion(), /^\d+\.\d+\.\d+/);
});
