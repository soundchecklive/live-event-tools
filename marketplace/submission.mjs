import { $, button, element, link } from './controls.mjs';

const marketplace = 'https://soundchecklive.github.io/live-event-tools/';
export const reviewEndpoint = 'https://api.soundchecklive.io/api/v1/public/uef/submissions';

const messages = {
  400: 'Check the fields, public links and example records before sending again.',
  409: 'This listing changed or already exists. Download your draft and check the latest marketplace before trying again.',
  413: 'This proposal is too large. Keep the listing within 512 KiB.',
  429: 'Too many requests. Keep your draft and try again in a few minutes.',
  503: 'Review is temporarily unavailable. Keep your draft and try again later.',
};
const uncertain = 'We could not confirm receipt. Retry here with the same reference or download your draft.';

async function send(proposal) {
  const response = await fetch(reviewEndpoint, {
    method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(proposal), signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) return messages[response.status] ?? uncertain;
  if (response.status !== 201) return uncertain;
  const { status, data } = await response.json();
  if (status !== 201 || data?.received !== true || data.submission_id !== proposal.submission_id) return uncertain;
  return null;
}

const field = id => $('review-' + id);

export function createSubmission(onAccepted) {
  const hosted = [marketplace, marketplace + 'index.html'].includes(location.origin + location.pathname) &&
    window.isSecureContext && typeof crypto.randomUUID === 'function';
  const dialog = $('review');
  const title = field('title');
  const intro = field('intro');
  const channel = field('channel');
  const note = field('note');
  const consent = field('consent');
  const submit = field('send');
  const back = field('back');
  const action = field('action');
  const hint = field('hint');
  let snapshot, attempt, receipt, sending = false;

  function invalidate() {
    snapshot = undefined;
    action.replaceChildren();
    hint.hidden = true;
    consent.checked = false;
  }

  function clear() {
    invalidate();
    attempt = receipt = undefined;
    channel.value = 'community';
    note.value = '';
  }

  function open() {
    const { text, tool, differences, base } = snapshot;
    title.textContent = base ? 'Submit a mapping change' : 'Submit a new listing';
    intro.replaceChildren('Soundcheck reviews proposals privately. Maintainers may publish the listing under the ',
      link('project license', 'https://github.com/soundchecklive/live-event-tools/blob/main/LICENSE'), '. Your note stays private.');
    field('product').textContent = tool.name;
    field('coverage').textContent = ['outputs', 'inputs'].map(side => {
      const collections = tool[side].map(op => op.collection);
      return collections.length ? (side === 'outputs' ? 'Sends ' : 'Accepts ') + collections.join(', ') : '';
    }).filter(Boolean).join(' · ');
    const diff = field('diff');
    diff.hidden = !base;
    diff.open = Boolean(base);
    diff.querySelector('ul').replaceChildren(...differences.map(line => element('li', line)));
    field('json').textContent = text;
    field('file').open = false;
    field('error').textContent = '';
    field('receipt').hidden = true;
    field('fields').hidden = submit.hidden = false;
    back.textContent = 'Back to editing';
    submit.textContent = 'Send to Soundcheck';
    consent.checked = false;
    submit.disabled = true;
    dialog.showModal();
    title.focus();
  }

  function review(next) {
    if (receipt && (next.text !== attempt.listing_json || next.base !== attempt.base_sha256)) clear();
    snapshot = next;
    hint.hidden = false;
    if (next.base && !next.differences.length) {
      hint.textContent = 'Change a mapping or its details before submitting a proposal.';
      return false;
    }
    if (!hosted) {
      hint.replaceChildren('To submit, download your listing and use Open JSON in the ',
        link('online builder', marketplace + '#build'), '.');
      return false;
    }
    if (receipt) {
      action.replaceChildren(element('strong', 'Submitted for review', 'tested'), element('code', receipt));
      hint.textContent = 'Keep this reference. Your proposal is awaiting review.';
      return false;
    }
    const start = button('Submit for review', open);
    start.className = 'primary';
    action.replaceChildren(start);
    hint.textContent = 'Review the details before sending to Soundcheck.';
    return true;
  }

  function busy(value) {
    sending = value;
    for (const input of [channel, note, consent, back]) input.disabled = value;
    submit.disabled = value || !consent.checked;
    submit.textContent = value ? 'Sending…' : 'Send to Soundcheck';
    dialog.setAttribute('aria-busy', String(value));
  }
  function revise() {
    consent.checked = false;
    submit.disabled = true;
    field('error').textContent = '';
    submit.textContent = 'Send to Soundcheck';
  }
  channel.onchange = note.oninput = revise;
  consent.onchange = () => { submit.disabled = sending || !consent.checked; };
  back.onclick = () => { if (!sending) dialog.close(); };
  dialog.oncancel = event => { if (sending) event.preventDefault(); };
  submit.onclick = async () => {
    if (sending || !consent.checked || !snapshot || receipt) return;
    const { base, text } = snapshot;
    const reason = note.value.trim();
    // Reuse the same key on ambiguous responses, never for different content.
    if (!attempt || attempt.listing_json !== text || attempt.base_sha256 !== base ||
        attempt.channel !== channel.value || (attempt.note ?? '') !== reason) {
      attempt = {
        submission_id: crypto.randomUUID(), channel: channel.value, confirmed: true,
        ...(base ? { base_sha256: base } : {}), ...(reason ? { note: reason } : {}),
        listing_json: text,
      };
    }
    const request = attempt;
    busy(true);
    field('error').textContent = '';
    const problem = await send(request).catch(() => uncertain);
    busy(false);
    if (problem) {
      field('error').textContent = problem + (problem === uncertain ? ' Reference ' + request.submission_id : '');
      submit.textContent = 'Try again';
      return;
    }
    receipt = request.submission_id;
    onAccepted();
    field('fields').hidden = submit.hidden = true;
    field('receipt').hidden = false;
    field('reference').textContent = receipt;
    title.textContent = 'Submitted for review';
    intro.textContent = 'Soundcheck received your proposal for ' + snapshot.tool.name + '. The published listing has not changed.';
    back.textContent = 'Done';
    review(snapshot);
    title.focus();
  };
  dialog.onclose = () => { if (receipt) $('draft-review-title').focus(); };
  return { review, clear, invalidate };
}
