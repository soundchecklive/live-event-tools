import './browser-config.mjs';
import { createSubmission } from './submission.mjs';
import { $, address, button, download, element, saveFile, select } from './controls.mjs';
import { checkDraft, draftFor, emptyOperation, emptyPair, exampleCases, listingChanges, readDraft, suggestId } from './draft.mjs';
import { maxListingBytes } from './listing.mjs';

const control = id => $('draft-' + id);
const metadata = ['name', 'id', 'homepage', 'scope', 'auth'];
const timed = { external_id: 'id', title: 'name', start_time: 'start_at', end_time: 'end_at', timezone: 'timezone' };
const direction = op => op.side === 'outputs' ? 'Sends' : 'Accepts';
const isEventOutput = op => op.side === 'outputs' && op.collection === 'events';

export function createBuilder({ tools, entryFor, fields, collections, mark, showPage }) {
  let draft, original, active, dirty, manualId;
  const submission = createSubmission(() => {
    dirty = false;
    control('status').textContent = 'Submitted for review';
  });
  const current = () => draft.operations[active];
  const canReplace = () => !dirty || confirm('Discard the unsaved edits in this draft?');
  select(control('source'), [['', 'New tool'], ...tools.map(tool => [tool.id, tool.name])]);
  select(control('collection'), collections);

  function showMetadata(open) {
    control('meta').hidden = !open;
    control('toggle').setAttribute('aria-expanded', String(open));
    control('toggle').textContent = open ? 'Hide details' : 'Show details';
  }
  control('toggle').onclick = () => showMetadata(control('meta').hidden);
  control('review-link').onclick = () => {
    control('review-title').focus();
    control('review-title').scrollIntoView({ block: 'start' });
  };

  function review() {
    const ops = draft.operations;
    const total = ops.reduce((sum, op) => sum + op.pairs.filter(row => row.key && row.path).length, 0);
    const sends = ops.filter(op => op.side === 'outputs').length;
    control('count').textContent = total + (total === 1 ? ' field' : ' fields') +
      ' · ' + sends + (sends === 1 ? ' output' : ' outputs') +
      ' · ' + (ops.length - sends) + (ops.length - sends === 1 ? ' input' : ' inputs');
    const result = control('result');
    const fix = control('fix');
    const files = control('files');
    const changes = control('changes');
    const preview = control('preview');
    const code = control('json');
    files.replaceChildren();
    fix.hidden = true;
    fix.onclick = null;
    try {
      const { text, tool, tested } = checkDraft(draft, tools, original?.id);
      result.className = 'tested';
      const evidence = tested ? tested.example.events.length + ' events mapped and ' +
        (tested.mapping.cases.length - tested.example.events.length) + ' refused as expected.' : 'Field descriptions only.';
      result.textContent = 'Listing checks passed. ' + evidence;
      const save = button('Download listing', () => {
        saveFile(text, tool.id + '.json', 'application/json');
        dirty = false;
        control('status').textContent = 'Downloaded ' + tool.id + '.json';
      });
      const differences = listingChanges(original, tool);
      const canSubmit = submission.review({ text, tool, differences, base: original ? entryFor(original).sha256 : undefined });
      if (!canSubmit) save.className = 'primary';
      files.append(save);
      if (tested) files.append(download('Download UEF sample', tested.example, tool.id + '-example'));
      changes.hidden = !differences.length;
      changes.querySelector('summary').textContent = 'Review changes (' + differences.length + ')';
      changes.querySelector('ul').replaceChildren(...differences.map(text => element('li', text)));
      code.textContent = text;
      preview.hidden = false;
    } catch (error) {
      submission.invalidate();
      code.textContent = '';
      changes.hidden = true;
      changes.querySelector('ul').replaceChildren();
      preview.hidden = true;
      const op = ops[error.operation];
      result.className = 'muted';
      result.textContent = (op ? direction(op) + ' ' + op.collection + ' · ' : '') + error.message;
      fix.hidden = false;
      fix.onclick = () => {
        if (op && active !== error.operation) renderOperation(error.operation);
        if (metadata.includes(error.target)) showMetadata(true);
        if (error.target === 'cases') control('samples').open = true;
        const field = control(error.target) ?? control('source');
        field.focus();
        field.scrollIntoView({ block: 'center' });
      };
    }
  }

  function changed() {
    dirty = true;
    control('status').textContent = 'Unsaved edits';
    review();
  }

  function inputFor(pair, prop, index, title, placeholder) {
    const label = element('label');
    label.append(element('span', title));
    const field = element('input');
    const isKey = prop === 'key';
    field.id = 'draft-' + prop + '-' + index;
    field.value = pair[prop];
    field.placeholder = placeholder;
    field.autocomplete = 'off';
    field.spellcheck = false;
    field.setAttribute('autocapitalize', 'off');
    field.setAttribute('aria-label', title + ' ' + (index + 1));
    if (isKey) field.setAttribute('list', 'draft-options');
    else field.maxLength = 128;
    field.oninput = () => {
      const prefix = current().collection + '[].';
      pair[prop] = isKey && field.value.startsWith(prefix) ? field.value.slice(prefix.length) : field.value;
      if (isKey || prop === 'fallback') {
        const fallback = control('fallback-' + index);
        fallback.parentElement.hidden = !pair.fallback && (!isEventOutput(current()) || pair.key !== 'location');
      }
      changed();
    };
    field.onchange = () => { field.value = pair[prop]; };
    label.append(field);
    return label;
  }

  function renderPairs() {
    const op = current();
    const out = op.side === 'outputs';
    const rows = op.pairs.map((pair, index) => {
      const row = element('div', null, 'draft-pair');
      const key = inputFor(pair, 'key', index, 'UEF field', 'Choose a field');
      const path = inputFor(pair, 'path', index, 'Provider field', 'e.g. event.name');
      const fallback = inputFor(pair, 'fallback', index, 'Fallback path (optional)', 'e.g. address.text');
      fallback.hidden = !pair.fallback && (!isEventOutput(op) || pair.key !== 'location');
      fallback.className = 'full';
      const remove = button('Remove', () => {
        op.pairs.splice(index, 1);
        renderPairs();
        changed();
        (control('key-' + Math.min(index, op.pairs.length - 1)) ?? control('add-field')).focus();
      });
      remove.setAttribute('aria-label', 'Remove field ' + (index + 1));
      const arrow = element('span', '→', 'muted');
      arrow.setAttribute('aria-hidden', 'true');
      row.append(out ? path : key, arrow, out ? key : path, remove, fallback);
      return row;
    });
    control('pairs').replaceChildren(...rows);
  }

  function renderOperation(index) {
    active = index;
    const op = current();
    const options = draft.operations.map((entry, i) => [String(i), (i + 1) + ' · ' + direction(entry) + ' ' + entry.collection]);
    select(control('operation'), options, String(index));
    control('switcher').hidden = options.length < 2;
    for (const prop of ['side', 'collection', 'docs']) control(prop).value = op[prop];
    const prefix = op.collection + '[].';
    const keys = fields.filter(f => f.path.startsWith(prefix)).map(f => [f.path.slice(prefix.length), f.type]);
    control('options').replaceChildren(...keys.map(([key, type]) => new Option(type, key)));
    control('help').textContent = 'Search ' + keys.length + ' UEF fields by name. Use dots for nested fields and [] for lists.';
    const hasTests = op.cases !== null;
    control('timed').hidden = !isEventOutput(op) || hasTests;
    control('samples').hidden = !isEventOutput(op);
    control('samples').open = false;
    control('cases').value = op.cases ?? '';
    control('case-label').hidden = control('clear-cases').hidden = !hasTests;
    control('example').hidden = hasTests;
    control('sample-message').textContent = hasTests ? 'Review the inputs and expected outcomes when changing fields.' : '';
    renderPairs();
  }

  function load(next, source, operation) {
    submission.clear();
    draft = next;
    original = source;
    dirty = false;
    manualId = Boolean(next.id);
    control('source').value = source?.id ?? '';
    control('logo').replaceChildren(...(source ? [mark(source)] : []));
    control('title').textContent = source?.name ?? 'Tool details';
    control('toggle').hidden = !source;
    showMetadata(!source);
    control('preview').open = control('changes').open = false;
    control('identity').textContent = source
      ? 'Editing a copy. Request changes to the name, website or logo separately.'
      : 'Use public information. The tool ID becomes the listing filename.';
    control('status').textContent = '';
    for (const prop of metadata) control(prop).value = draft[prop];
    for (const prop of ['name', 'id', 'homepage']) control(prop).readOnly = Boolean(source);
    const index = next.operations.findIndex(op => op.side + '/' + op.collection === operation);
    renderOperation(index < 0 ? 0 : index);
    review();
  }

  // Never put local edits, filenames or test data in history or outgoing URLs.
  function rememberSource() {
    const params = {};
    if (original) {
      params.tool = original.id;
      const { side, collection } = current();
      if (original[side].some(entry => entry.collection === collection)) params.capability = side + '/' + collection;
    }
    address('build', params);
  }

  for (const prop of metadata) {
    control(prop).oninput = event => {
      draft[prop] = event.target.value;
      if (prop === 'id') manualId = Boolean(draft.id);
      if (prop === 'name' && !manualId) control('id').value = draft.id = suggestId(draft.name);
      changed();
    };
  }
  control('source').onchange = event => {
    const source = tools.find(t => t.id === event.target.value);
    if (!canReplace()) {
      event.target.value = original?.id ?? '';
      return;
    }
    load(draftFor(source), source);
    rememberSource();
  };
  control('reset').onclick = () => {
    if (canReplace()) load(draftFor(original), original);
  };
  control('load').onclick = () => control('file').click();
  control('file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    try {
      if (file.size > maxListingBytes) throw new Error('Choose a listing of at most 512 KiB.');
      const incoming = readDraft(await file.text(), tools);
      if (!canReplace()) return;
      load(incoming.draft, incoming.original);
      rememberSource();
      control('status').textContent = 'Opened local listing';
    } catch (error) {
      control('status').textContent = 'Could not open file. ' + error.message;
    }
  };
  control('operation').onchange = event => {
    renderOperation(Number(event.target.value));
    rememberSource();
  };
  control('add').onclick = () => {
    const { side, collection } = current();
    const opposite = side === 'inputs' ? 'outputs' : 'inputs';
    const next = emptyOperation();
    if (!draft.operations.some(op => op.side === opposite && op.collection === collection)) {
      next.side = opposite;
      next.collection = collection;
    }
    draft.operations.push(next);
    renderOperation(draft.operations.length - 1);
    changed();
    control('side').focus();
  };
  control('delete').onclick = () => {
    if (draft.operations.length < 2 || !confirm('Remove this mapping and its test cases?')) return;
    draft.operations.splice(active, 1);
    renderOperation(Math.min(active, draft.operations.length - 1));
    changed();
    control('side').focus();
  };
  for (const prop of ['side', 'collection']) {
    control(prop).onchange = event => {
      const op = current();
      const clear = prop === 'collection' && op.pairs.some(row => row.key || row.path);
      const fallback = op.pairs.some(row => row.fallback);
      if ((clear || fallback || op.cases !== null) &&
          !confirm(clear ? 'Changing the collection clears the fields and tests. Continue?' :
            'Changing direction removes event tests and fallback paths. Continue?')) {
        event.target.value = op[prop];
        return;
      }
      op[prop] = event.target.value;
      op.cases = null;
      if (clear) op.pairs = [emptyPair()];
      for (const pair of op.pairs) pair.fallback = '';
      renderOperation(active);
      changed();
    };
  }
  control('docs').oninput = event => {
    current().docs = event.target.value;
    changed();
  };
  control('add-field').onclick = () => {
    const op = current();
    op.pairs.push(emptyPair());
    renderPairs();
    changed();
    control((op.side === 'outputs' ? 'path-' : 'key-') + (op.pairs.length - 1)).focus();
  };
  control('timed').onclick = () => {
    const op = current();
    op.pairs = op.pairs.filter(row => row.key || row.path);
    for (const [key, path] of Object.entries(timed)) {
      if (!op.pairs.some(row => row.key === key)) op.pairs.push({ key, path, fallback: '' });
    }
    renderPairs();
    changed();
    control('path-0').focus();
  };
  control('cases').oninput = event => {
    current().cases = event.target.value;
    changed();
  };
  control('clear-cases').onclick = () => {
    if (!confirm('Remove all synthetic tests from this proposed mapping?')) return;
    current().cases = null;
    renderOperation(active);
    control('samples').open = true;
    changed();
    control('example').focus();
  };
  control('example').onclick = () => {
    try {
      current().cases = JSON.stringify(exampleCases(current()), null, 2);
      renderOperation(active);
      control('samples').open = true;
      changed();
      control('cases').focus();
    } catch (error) {
      control('sample-message').textContent = error.message;
    }
  };
  window.addEventListener('beforeunload', event => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = true;
    }
  });

  return (source, operation) => {
    if (!draft || source !== undefined) {
      if (!canReplace()) return;
      load(draftFor(source), source, operation);
    }
    showPage('build');
    rememberSource();
    control('source').focus();
  };
}
