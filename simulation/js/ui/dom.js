// DOM helpers. $ throws a clear error when an id is missing from index.html,
// instead of a confusing "cannot read properties of null" later on.
import { setIconText } from './icons.js';   // also injects the SVG icon sprite

export function $(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found in index.html`);
  return el;
}

export function setText(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

/** Text with a leading icon (see icons.js). */
export function setIcon(id, name, text) { setIconText($(id), name, text); }

/** Status pill: kind = '' | 'g' | 'r' | 'y' | 'b' */
export function setPill(id, text, kind = '') {
  const el = $(id);
  el.textContent = text;
  el.className = 'state ' + kind;
}

export function setOn(id, on) { $(id).classList.toggle('on', !!on); }

/** Segmented control: buttons with data-v inside #id */
export function bindSegment(id, onPick) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    $(id).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    onPick(b.dataset.v);
  });
}
