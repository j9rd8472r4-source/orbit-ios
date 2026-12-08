'use strict';
// Screen router: go(name, arg) renders VIEWS[name]. Each screen lives in renderer/js/views/<name>.js.

const main = $('#main');
let viewToken = 0;
async function go(name, arg) {
  S.view = { name, arg };
  const token = ++viewToken;
  document.querySelectorAll('.nav').forEach(n => n.classList.toggle('active', n.dataset.nav === name));
  renderPlaylists();
  main.scrollTop = 0;
  try { await VIEWS[name](arg, () => token === viewToken); }
  catch (e) { if (token === viewToken) main.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}</div>`; }
  hydrateIcons(main); highlightPlaying();
}
document.querySelectorAll('[data-nav]').forEach(a => a.onclick = () => go(a.dataset.nav));

const VIEWS = {};
