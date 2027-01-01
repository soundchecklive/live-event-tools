import { catalog, checkListing, readJson } from './catalog.mjs';
import { preview } from './mapping.mjs';
import { marketplace } from './program.mjs';

function run([action, target, file, extra]) {
  if (action === 'check' && !file) {
    const listings = target ? [checkListing(readJson(target))] : marketplace();
    for (const { tool, tested, maintainer, native } of listings) {
      const summary = rows => rows.map(r => r.collection).join(', ') || 'none';
      const status = tested ? tested.mapping.cases.length + ' event cases passed' : 'reference';
      const review = native ? ' · ' + (maintainer ? '@' + maintainer.github : 'open to maintainers') +
        ' · verified native scopes: ' + native.length : '';
      console.log(tool.id + ' · accepts ' + summary(tool.inputs) + ' · sends ' + summary(tool.outputs) + ' · ' + status + review);
    }
    return;
  }
  if (action === 'preview' && target && !extra) {
    const result = target.endsWith('.json')
      ? checkListing(readJson(target))
      : catalog().find(({ tool }) => tool.id === target);
    if (!result?.tested) throw new Error('Choose a listing with a tested event output');
    const { mapping, example } = result.tested;
    console.log(JSON.stringify(file ? preview(mapping, readJson(file)) : example, null, 2));
    return;
  }
  throw new Error('Use check [listing.json] or preview <id|listing.json> [rows.json]');
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
