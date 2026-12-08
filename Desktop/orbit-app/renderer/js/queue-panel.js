'use strict';
// Right-hand panel: Queue, and Recently played (the history from the local library, newest first).

let queueTab = 'queue', recentList = [], recentAt = 0;

function renderQueue() {
  const el = $('#queue');
  if (el.hidden) return;
  const tabs = `<div class="q-tabs" role="tablist">
    <button role="tab" data-tab="queue" class="${queueTab === 'queue' ? 'on' : ''}" aria-selected="${queueTab === 'queue'}">Queue</button>
    <button role="tab" data-tab="recent" class="${queueTab === 'recent' ? 'on' : ''}" aria-selected="${queueTab === 'recent'}">Recently played</button></div>`;
  const row = (t, attrs, right) => `<div class="qrow" ${attrs} data-id="${esc(t.id)}">${safeImg(t.art) ? `<img src="${esc(safeImg(t.art))}" alt="">` : '<div class="noart"></div>'}
    <div class="ellipsis"><div class="r-title ellipsis">${esc(t.title)}</div><div class="sub ellipsis">${esc(artistNames(t))}</div></div>${right}</div>`;

  if (queueTab === 'recent') {
    el.innerHTML = tabs + (recentList.length ? recentList.map((t, i) => row(t, `data-r="${i}"`, EQ)).join('') : '<div class="empty">Nothing played yet</div>');
    if (Date.now() - recentAt > 5000) {   // refresh at most every few seconds (this runs on every song change)
      recentAt = Date.now();
      C('recent', 40).then(list => { recentList = list; if (queueTab === 'recent') renderQueue(); }).catch(() => {});
    }
  } else {
    const cur = current();
    const up = S.queue.map((t, i) => [t, i]).slice(S.index + 1);
    const qrow = (t, i) => row(t, `data-i="${i}"`, i === S.index ? EQ : `<button class="icon-btn" data-rm="${i}" title="Remove" aria-label="Remove from queue">${icon('close')}</button>`)
      .replace('class="qrow"', `class="qrow ${i === S.index ? 'cur' : ''}"`);
    el.innerHTML = tabs + (cur ? `<div class="label">Now playing</div>${qrow(cur, S.index)}` : '<div class="empty">Queue is empty</div>')
      + (up.length ? `<div class="label">Next up</div>${up.map(([t, i]) => qrow(t, i)).join('')}` : '');
  }

  el.onclick = e => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { queueTab = tab.dataset.tab; recentAt = 0; renderQueue(); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) { const i = +rm.dataset.rm; S.queue.splice(i, 1); if (i <= S.manualEnd) S.manualEnd--; renderQueue(); return; }
    const r = e.target.closest('.qrow');
    if (!r) return;
    if (r.dataset.r !== undefined) playContext(recentList, +r.dataset.r);
    else if (+r.dataset.i !== S.index) playIndex(+r.dataset.i);
  };
  highlightPlaying();
}
