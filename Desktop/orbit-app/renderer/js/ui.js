'use strict';
// Small UI primitives: toast (optionally with an action button such as Undo), context menu, text-input and confirm modals.

let toastTimer;
function toast(msg, ms = 2600, opts = {}) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${opts.action ? `<button class="toast-act">${esc(opts.action.label)}</button>` : ''}`;
  el.hidden = false;
  if (opts.action) el.querySelector('.toast-act').onclick = () => { el.hidden = true; opts.action.run(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
function menu(x, y, items) {
  const el = $('#menu');
  el.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button data-i="${i}">${esc(it.label)}</button>`).join('');
  el.hidden = false;
  const r = el.getBoundingClientRect();
  el.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  el.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  el.onclick = e => { const b = e.target.closest('button'); if (!b) return; el.hidden = true; items[+b.dataset.i].run(); };
  el.onmousedown = e => e.preventDefault();   // clicking a menu item must not steal focus (Paste needs the text field to keep it)
  el.oncontextmenu = e => e.preventDefault();
}
document.addEventListener('mousedown', e => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
function askText(title, value = '') {
  return new Promise(resolve => {
    const m = $('#modal');
    m.innerHTML = `<form><strong>${esc(title)}</strong><input maxlength="100" value="${esc(value)}"><div class="row-btns"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary">Save</button></div></form>`;
    m.hidden = false;
    const input = m.querySelector('input'); input.focus(); input.select();
    const done = v => { m.hidden = true; resolve(v); };
    m.querySelector('[data-x]').onclick = () => done(null);
    m.querySelector('form').onsubmit = e => { e.preventDefault(); done(input.value.trim() || null); };
  });
}
// Yes/no question for something that can't be undone. Resolves true only if the user confirms.
function askConfirm(title, body, confirmLabel = 'Delete') {
  return new Promise(resolve => {
    const m = $('#modal');
    m.innerHTML = `<form><strong>${esc(title)}</strong><span class="sub">${esc(body)}</span><div class="row-btns"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary">${esc(confirmLabel)}</button></div></form>`;
    m.hidden = false;
    m.querySelector('[data-x]').focus();
    const done = v => { m.hidden = true; resolve(v); };
    m.querySelector('[data-x]').onclick = () => done(false);
    m.querySelector('form').onsubmit = e => { e.preventDefault(); done(true); };
  });
}
