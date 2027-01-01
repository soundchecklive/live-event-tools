export const $ = id => document.getElementById(id);

export const select = (element, options, preferred) => {
  element.replaceChildren(...options.map(([id, title]) => new Option(title, id)));
  if (options.some(([id]) => id === preferred)) element.value = preferred;
  element.disabled = !options.length;
};
export const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
export const link = (text, url) => {
  const node = element('a', text);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener';
  return node;
};

export const button = (text, action) => {
  const control = element('button', text);
  control.type = 'button';
  control.onclick = action;
  return control;
};
export function saveFile(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = element('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const save = (label, text, name, type) => button(label, () => saveFile(text, name, type));
export const download = (label, data, name) => save(label, JSON.stringify(data, null, 2) + '\n', name + '.json', 'application/json');

export const address = (page, values) => {
  const params = new URLSearchParams(values).toString();
  history.replaceState(null, '', '#' + page + (params ? '?' + params : ''));
};
