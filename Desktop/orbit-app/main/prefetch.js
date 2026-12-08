// Background pre-resolution: a few at a time, newest requests first, never blocks a user click.
// prefetch(ids)      what the user is likely to click right now (search results, hovered rows, queue): runs first.
// prefetch.idle(ids) speculative warm-up (songs from Home you may like): starts only while nothing above is waiting,
//                    a few at a time, at most `idleBudget` per session so YouTube never sees a flood.
function createPrefetcher({ resolve, prefetchHead, concurrency = 3, maxQueued = 6, idleConcurrency = 2, idleBudget = 0 }) {
  const queue = [], idle = [], seen = new Set();
  let active = 0, idleActive = 0, idleLeft = idleBudget;
  const run = (id, done) => resolve(id).then(() => prefetchHead(id)).catch(() => {}).finally(done);
  function pump() {
    while (active < concurrency && queue.length) { active++; run(queue.shift(), () => { active--; pump(); }); }
    while (!active && !queue.length && idleActive < idleConcurrency && idle.length && idleLeft > 0) {
      idleLeft--; idleActive++; run(idle.shift(), () => { idleActive--; pump(); });
    }
  }
  function prefetch(ids) {
    for (const id of ids.slice().reverse()) {
      const i = queue.indexOf(id);
      if (i >= 0) queue.splice(i, 1);
      queue.unshift(id);
    }
    queue.length = Math.min(queue.length, maxQueued);
    pump();
  }
  prefetch.idle = ids => { for (const id of ids) if (!seen.has(id)) { seen.add(id); idle.push(id); } pump(); };
  return prefetch;
}

module.exports = { createPrefetcher };
