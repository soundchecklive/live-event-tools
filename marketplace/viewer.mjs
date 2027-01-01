const sides = { outputs: 'Sends', inputs: 'Accepts' };
const auth = { api_key: 'API key', oauth2: 'OAuth 2.0', file_export: 'UEF file' };
const pathLabel = path => Array.isArray(path) ? path.join(' or ') : path;

export function matches(tool, labels, { query, direction, collection }) {
  const needle = query.trim().toLowerCase().replaceAll('_', ' ');
  const includes = value => value.toLowerCase().replaceAll('_', ' ').includes(needle);
  return Object.keys(sides).flatMap(side => {
    if (direction && direction !== side) return [];
    return tool[side].filter(item => {
      if (collection && item.collection !== collection) return false;
      return [tool.id, tool.name, item.collection, labels[item.collection],
        ...Object.keys(item.fields), ...Object.values(item.fields).flat()].some(includes);
    }).map(item => ({ side, ...item }));
  });
}

export function compare(sender, receiver, collection) {
  const sends = sender?.outputs.find(row => row.collection === collection);
  const accepts = receiver?.inputs.find(row => row.collection === collection);
  if (!sends || !accepts || sender.id === receiver.id) return [];
  const keys = new Set([...Object.keys(sends.fields), ...Object.keys(accepts.fields)]);
  return [...keys].map(key => ({
    key,
    from: pathLabel(sends.fields[key]) ?? null,
    to: accepts.fields[key] ?? null,
  }));
}

export function taxonomy({ fields, listings }, collection, query) {
  const names = new Map();
  for (const { tool } of listings) {
    for (const side of Object.keys(sides)) {
      for (const entry of tool[side]) {
        for (const key of Object.keys(entry.fields)) {
          const path = entry.collection + '[].' + key;
          if (!names.has(path)) names.set(path, { inputs: [], outputs: [] });
          names.get(path)[side].push(tool.name);
        }
      }
    }
  }
  const needle = query.trim().toLowerCase().replaceAll(' ', '_');
  return fields.filter(f => (!collection || f.path.startsWith(collection + '[].')) &&
    (f.path.toLowerCase().includes(needle) || f.type.includes(needle)))
    .map(f => ({ ...f, ...names.get(f.path) }));
}

function start(data) {
  const { listings, labels, version } = data;
  const $ = id => document.getElementById(id);
  const tools = listings.map(l => l.tool).sort((a, b) => a.name.localeCompare(b.name));
  const find = id => tools.find(t => t.id === id);
  const collections = Object.keys(labels).sort((a, b) => labels[a].localeCompare(labels[b]));
  const listed = collections.filter(c => tools.some(t => [...t.inputs, ...t.outputs].some(r => r.collection === c)));
  const choices = ids => ids.map(id => [id, labels[id] + ' (' + id + ')']);
  const select = (element, options, preferred) => {
    element.replaceChildren(...options.map(([id, title]) => new Option(title, id)));
    if (options.some(([id]) => id === preferred)) element.value = preferred;
    element.disabled = !options.length;
  };
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const link = (text, url) => {
    const node = element('a', text);
    node.href = url;
    node.target = '_blank';
    node.rel = 'noopener';
    return node;
  };
  const button = (text, action) => {
    const control = element('button', text);
    control.type = 'button';
    control.onclick = action;
    return control;
  };
  const download = (label, data, name) => button(label, () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
    const anchor = element('a');
    anchor.href = url;
    anchor.download = name + '.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const table = (name, headers, rows) => {
    const node = element('table');
    node.setAttribute('aria-label', name);
    const head = node.createTHead().insertRow();
    for (const title of headers) {
      const th = element('th', title);
      th.scope = 'col';
      head.append(th);
    }
    const body = node.createTBody();
    for (const values of rows) {
      const tr = body.insertRow();
      for (const value of values) tr.insertCell().append(value ? element('code', value) : element('span', 'Not listed', 'muted'));
    }
    if (headers.length !== 3) return node;
    const wrapper = element('div', null, 'field-comparison');
    const narrow = element('div', null, 'narrow');
    for (const [from, field, to] of rows) {
      const pair = element('dl');
      for (const [heading, value] of [[headers[0], from], [headers[2], to]]) {
        const description = element('dd');
        description.append(value ? element('code', value) : element('span', 'Not listed', 'muted'));
        pair.append(element('dt', heading), description);
      }
      narrow.append(element('h3', field), pair);
    }
    wrapper.append(node, narrow);
    return wrapper;
  };
  const route = location.hash.slice(1).split('?');
  const params = new URLSearchParams(route[1]);
  let selected = params.get('tool') ?? 'luma';
  let selectedCapability = params.get('capability');
  const capabilityKey = item => item.side + '/' + item.collection;
  const address = (page, values) => {
    history.replaceState(null, '', '#' + page + '?' + new URLSearchParams(values));
  };
  const summary = (tool, side) => tool[side].map(r => labels[r.collection]).join(', ') || 'None listed';

  function renderDetail(tool, operations) {
    const detail = $('detail');
    const op = operations.find(o => capabilityKey(o) === selectedCapability) ?? operations[0];
    selectedCapability = capabilityKey(op);
    const heading = element('div', null, 'row');
    heading.append(element('h2', tool.name), element('span', auth[tool.auth], 'tag'), link('Website', tool.homepage));
    const options = element('select');
    options.setAttribute('aria-label', 'Data direction and collection for ' + tool.name);
    select(options, operations.map(o => [capabilityKey(o), sides[o.side] + ' ' + labels[o.collection].toLowerCase()]), selectedCapability);
    options.onchange = () => {
      selectedCapability = options.value;
      renderDetail(tool, operations);
      detail.querySelector('select')?.focus();
    };
    const fields = element('div', null, 'row section');
    const badge = op.sample ? 'Sample tested' : tool.auth === 'file_export' ? 'File format' : 'API reference';
    fields.append(options, element('span', badge, op.sample ? 'tag tested' : 'tag'), link('Source', op.docs));
    const out = op.side === 'outputs';
    const pairs = Object.entries(op.fields).map(([uef, provider]) => {
      const field = op.collection + '[].' + uef;
      return out ? [pathLabel(provider), field] : [field, provider];
    });
    const names = [tool.name + ' field', 'UEF ' + version + ' field'];
    const actions = element('div', null, 'row section');
    actions.append(button('Compare fields', () => {
      showComparison(op.collection, out ? tool.id : undefined, out ? undefined : tool.id);
      $('compare-link').focus();
    }), download('Download listing', tool, tool.id));
    const example = listings.find(n => n.tool.id === tool.id).example;
    if (op.sample && example) actions.append(download('Download UEF sample', example, tool.id + '-example'));
    detail.replaceChildren(heading, element('p', tool.scope), fields,
      table('Field mapping', out ? names : names.reverse(), pairs));
    if (op.sample) {
      const passed = example.events.length;
      detail.append(element('p', passed + ' events mapped and ' + (op.sample.cases.length - passed) +
        ' refused as expected in synthetic tests. No live account was used.', 'note'));
    }
    if (tool.id === 'luma' && out && op.collection === 'events') {
      actions.append(link('Import into Soundcheck', 'https://docs.soundchecklive.io/integrations/luma'));
    }
    detail.append(actions);
    address('browse', { tool: tool.id, capability: selectedCapability });
  }

  function renderBrowser() {
    const filters = { query: $('search').value, collection: $('collection').value, direction: $('direction').value };
    const results = tools.map(tool => ({ tool, operations: matches(tool, labels, filters) })).filter(r => r.operations.length);
    $('count').textContent = results.length + (results.length === 1 ? ' tool' : ' tools');
    const container = $('results');
    container.replaceChildren();
    $('picker').hidden = !results.length;
    if (!results.length) {
      container.append(element('p', 'No tools match these filters.', 'empty'));
      $('detail').replaceChildren(element('h2', 'No matches'), element('p', 'Try another field or direction. You can also suggest a listing.'), button('Clear filters', reset));
      return;
    }
    const current = results.find(r => r.tool.id === selected) ?? results[0];
    selected = current.tool.id;
    select($('picker'), results.map(r => [r.tool.id, r.tool.name]), selected);
    for (const { tool } of results) {
      const item = button('', () => {
        selected = tool.id;
        selectedCapability = null;
        renderBrowser();
        container.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
      });
      item.className = 'tool';
      item.setAttribute('aria-pressed', String(selected === tool.id));
      item.append(element('strong', tool.name), element('span', 'Sends · ' + summary(tool, 'outputs')),
        element('span', 'Accepts · ' + summary(tool, 'inputs')));
      container.append(item);
    }
    renderDetail(current.tool, current.operations);
  }

  function reset() {
    for (const id of ['search', 'direction', 'collection']) $(id).value = '';
    renderBrowser();
    $('search').focus();
  }

  function showPage(page) {
    for (const id of ['browse', 'compare', 'fields']) {
      $(id).hidden = page !== id;
      $(id + '-link').setAttribute('aria-current', page === id ? 'page' : 'false');
    }
  }

  function renderFields() {
    const collection = $('field-collection').value;
    const query = $('field-search').value;
    const rows = taxonomy(data, collection, query);
    $('field-count').textContent = rows.length + (rows.length === 1 ? ' field' : ' fields') +
      ' in ' + (labels[collection] ?? 'all collections');
    const list = $('field-list');
    const fragment = document.createDocumentFragment();
    for (const { path, type, outputs, inputs } of rows) {
      const row = element('div', null, 'definition');
      const name = element('div');
      name.append(element('code', path), element('span', type, 'tag'));
      row.append(name, element('span', 'Sends · ' + (outputs?.join(', ') || 'None listed')),
        element('span', 'Accepts · ' + (inputs?.join(', ') || 'None listed')));
      fragment.append(row);
    }
    if (!rows.length) fragment.append(element('p', 'No matches. Try a shorter field name or select all collections.'));
    list.replaceChildren(fragment);
    address('fields', { collection, query });
  }

  const supports = (tool, side, id) => tool?.[side].some(row => row.collection === id);
  function showComparison(collection, from, to) {
    showPage('compare');
    const id = listed.includes(collection) ? collection : listed[0];
    $('compare-collection').value = id;
    const candidates = side => tools.filter(t => supports(t, side, id)).map(t => [t.id, t.name]);
    const senders = candidates('outputs');
    const receivers = candidates('inputs');
    if (!from) from = senders.find(([value]) => value !== to)?.[0];
    select($('from'), senders, from);
    const sender = find($('from').value);
    select($('to'), receivers.filter(([value]) => value !== sender?.id), to);
    const receiver = find($('to').value);
    $('swap').disabled = !supports(sender, 'inputs', id) || !supports(receiver, 'outputs', id);
    const panel = $('comparison');
    address('compare', { collection: id, from: $('from').value, to: $('to').value });
    const rows = compare(sender, receiver, id);
    if (!rows.length) {
      panel.replaceChildren(element('h2', 'No second tool for this direction'),
        element('p', 'Choose another collection or sender, or suggest the missing capability.'));
      return;
    }
    const shared = rows.filter(r => r.from && r.to).length;
    const missing = rows.filter(r => !r.from).length;
    const docs = element('div', null, 'row section');
    docs.append(link(sender.name + ' output', sender.outputs.find(r => r.collection === id).docs),
      link(receiver.name + ' input', receiver.inputs.find(r => r.collection === id).docs));
    panel.replaceChildren(element('h2', sender.name + ' → ' + receiver.name),
      element('p', shared + (shared === 1 ? ' shared field' : ' shared fields') + ' · ' +
        missing + (missing === 1 ? ' input field missing' : ' input fields missing') + ' from the listed output'),
      table('Compared fields', [sender.name + ' sends', 'UEF field', receiver.name + ' accepts'],
        rows.map(r => [r.from, id + '[].' + r.key, r.to])),
      element('p', 'These are field matches only. Check required values, data types, time zones and permissions before connecting tools.', 'note'), docs);
  }

  select($('collection'), [['', 'All collections'], ...choices(collections)]);
  select($('field-collection'), [['', 'All collections'], ...choices(collections)], params.get('collection') ?? 'events');
  $('field-search').value = params.get('query') ?? '';
  $('field-search').oninput = $('field-collection').onchange = renderFields;
  $('download').append(download('Download catalog', data, 'uef-marketplace'));
  $('fields-link').onclick = event => {
    event.preventDefault();
    showPage('fields');
    renderFields();
  };
  select($('compare-collection'), choices(listed));
  $('coverage').textContent = 'UEF ' + version + ' · ' + listed.length + ' of ' + collections.length + ' collections listed';
  $('clear').onclick = reset;
  $('picker').onchange = () => {
    selected = $('picker').value;
    selectedCapability = null;
    renderBrowser();
  };
  for (const id of ['direction', 'collection', 'search']) $(id).oninput = renderBrowser;
  $('list').onclick = () => $('submit').showModal();
  $('close').onclick = () => $('submit').close();
  $('browse-link').onclick = event => {
    event.preventDefault();
    showPage('browse');
    renderBrowser();
  };
  document.querySelector('.brand').onclick = $('browse-link').onclick;
  $('compare-link').onclick = event => {
    event.preventDefault();
    showComparison($('compare-collection').value || 'events', $('from').value || 'luma', $('to').value);
  };
  $('compare-collection').value = listed.includes('events') ? 'events' : listed[0];
  $('compare-collection').onchange = () => showComparison($('compare-collection').value);
  $('from').onchange = () => showComparison($('compare-collection').value, $('from').value, $('to').value);
  $('to').onchange = $('from').onchange;
  $('swap').onclick = () => showComparison($('compare-collection').value, $('to').value, $('from').value);
  if (route[0] === 'fields') {
    showPage('fields');
    renderFields();
  } else if (route[0] === 'compare') showComparison(params.get('collection'), params.get('from'), params.get('to'));
  else {
    showPage('browse');
    renderBrowser();
  }
}

if (typeof document !== 'undefined') start(JSON.parse(document.getElementById('data').textContent));
