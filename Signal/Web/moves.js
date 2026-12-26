// How Signal's pages connect (Nozza, 0.6: "so all pages look connected, not independent portals"). One picture of the app:
// a page you open comes from the right as the one under it moves a little left, and going back is the same the other way
// (just like the back swipe). The picture you tapped travels with you: into its place on the new page, and home again.
// A video grows out of its thumbnail (the app draws that), a Short out of its tile. Tabs lie side by side.
// Only transform, opacity and clip-path move, and nothing here waits: a tap works while a move is still running.
(() => {
  if (!window.VIDEO_ONLY) return;
  const EASE = 'cubic-bezier(.2,.75,.2,1)', MS = 260;
  const LANDS = { vchannel: '.ch-head .vav', vshow: '.show-head > img', vplaylist: '.pl-head > img', vplist: '.pl-head > img' };
  const still = () => stillMotion() || !document.body.animate;
  const seen = {};              // where that picture was on the last page of this kind: it sets off before the page is drawn
  let tapped = null, flights = [];
  // where everything was is read here, before the tap changes the page: afterwards it would cost a whole extra layout
  document.addEventListener('click', e => {
    const el = e.target;
    tapped = { el, at: performance.now() };
    if (still() || !el.closest) return;
    const tile = el.closest('.vshort-tile, [data-vshort]');
    if (tile) tapped.tile = boxOf(tile);
    const go = el.closest('[data-go], [data-show], .show-tile'), pic = go && pictureOf(el, go.dataset.go), frame = pic && (pic.closest('.vav, .vthumb') || pic);
    if (frame) Object.assign(tapped, { pic, frame, box: boxOf(frame), round: getComputedStyle(frame).borderRadius });
  }, true);
  const target = () => (tapped && performance.now() - tapped.at < 700 && tapped.el.isConnected ? tapped.el : null);
  const boxOf = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const inSight = r => r.w > 12 && r.h > 12 && r.x + r.w > 0 && r.x < innerWidth && r.y + r.h > 0 && r.y < innerHeight;
  const shift = el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41;   // how far a moving page still has to go
  const run = (el, frames, ms = MS) => { const a = el.animate(frames, { duration: ms, easing: EASE }); a.finished.catch(() => {}); return a; };

  // the picture inside what you tapped (a name or a row counts for the picture beside it)
  function pictureOf(el, kind) {
    if (el.tagName === 'IMG') return el;
    const own = el.closest('button, [role="button"], a');
    let pic = own && own.querySelector('img');
    if (!pic && kind === 'vchannel') { const row = el.closest('.vcard, .vrow, .wbar, .whead, .watch'); pic = row && row.querySelector('.vav img'); }
    return pic;
  }

  class Flight {
    constructor(from, img, round) {
      this.from = from;
      const box = this.box = document.createElement('div');
      box.className = 'flight';
      Object.assign(box.style, { left: `${from.x}px`, top: `${from.y}px`, width: `${from.w}px`, height: `${from.h}px`, borderRadius: round });
      const im = new Image(); im.src = img.currentSrc || img.src; im.alt = '';
      box.append(im);
      document.body.append(box);
      flights.push(this);
    }
    to(r, ms) {
      const now = this.move ? getComputedStyle(this.box).transform : 'none', f = this.from;
      if (this.move) this.move.cancel();
      this.move = this.box.animate([{ transform: now }, { transform: `translate(${r.x - f.x}px, ${r.y - f.y}px) scale(${r.w / f.w}, ${r.h / f.h})` }], { duration: ms, easing: EASE, fill: 'forwards' });
      return this.move.finished.catch(() => {});
    }
    end(fade) {
      flights = flights.filter(x => x !== this);
      if (this.hid) for (const el of this.hid) el.style.opacity = '';
      if (!fade) return this.box.remove();
      this.box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }).finished.catch(() => {}).finally(() => this.box.remove());
    }
    hide(...els) { this.hid = [...(this.hid || []), ...els]; for (const el of els) el.style.opacity = '0'; }
  }
  const landAll = () => { for (const f of [...flights]) f.end(); };

  function carry(el, kind) {
    const land = LANDS[kind], tap = land && target(), pic = tap && (tapped.pic || pictureOf(tap, kind));
    if (!pic || !pic.src || !pic.complete || !pic.naturalWidth) return;
    const frame = tapped.frame || pic.closest('.vav, .vthumb') || pic, from = tapped.box || boxOf(frame);
    if (!inSight(from)) return;
    const f = new Flight(from, pic, tapped.round || getComputedStyle(frame).borderRadius), began = performance.now();
    f.hide(frame);
    if (seen[kind]) f.to(seen[kind], MS);
    const look = () => {
      if (!flights.includes(f)) return;
      const dest = el.isConnected && el.querySelector(land), waited = performance.now() - began;
      if (dest && dest.offsetWidth > 12) {
        const r = boxOf(dest);
        r.x -= shift(el);
        if (!inSight(r)) return f.end(true);
        seen[kind] = r;
        f.hide(dest);
        el.signalFrom = { pic, frame, dest };
        f.to(r, Math.max(140, MS - waited)).then(() => { if (flights.includes(f)) f.end(); });
      } else if (!el.isConnected || el.hidden || waited > 700) f.end(true);
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }

  window.signalMoves = {
    // a page opens over another
    open(under, el, kind) {
      if (still() || !under) return;
      landAll();
      if (el.classList.contains('watch-screen') || kind === 'watch') {
        // into the video: what's around the picture you tapped comes towards you and goes
        const t = target(), r = t && boxOf(t.closest('.vcard, .vrow, .vthumb') || t);
        if (r) under.style.transformOrigin = `${Math.round(r.x + r.w / 2)}px ${Math.round(under.scrollTop + r.y + r.h / 2)}px`;
        run(under, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.05)', opacity: 0 }], 200).finished.catch(() => {}).finally(() => { under.style.transformOrigin = ''; });
        return;
      }
      run(under, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(-7%)', opacity: 0.4 }]);
      carry(el, kind);
    },
    // and goes again: the same way back, the picture home into the row it came from
    close(el, under) {
      if (still() || !under) return;
      landAll();
      const way = el.signalFrom, start = way && way.dest.isConnected ? boxOf(way.dest) : null;
      run(under, [{ transform: 'translateX(-7%)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], 220);
      if (!start || !way.frame.isConnected || !inSight(start)) return;
      const r = boxOf(way.frame);
      r.x -= shift(under);
      if (!inSight(r)) return;
      const f = new Flight(start, way.pic, getComputedStyle(way.dest).borderRadius);
      f.hide(way.frame, way.dest);
      f.to(r, 220).then(() => { if (flights.includes(f)) f.end(); });
    },
    // the video has gone small: the page it was opened from settles back into place
    settle(under) { if (!still() && under) run(under, [{ transform: 'scale(1.03)', opacity: 0.5 }, { transform: 'none', opacity: 1 }], 200); },
    // the tabs at the bottom lie side by side
    tab(was, now, from, to) {
      if (still() || !now || was === now || from === to) return;
      landAll();
      const t = to === 'vshorts' && target(), tile = t && t.closest('.vshort-tile, [data-vshort]');
      if (tile) {
        // a Short opens out of its tile (the page isn't scaled: the app reads the video's place from it)
        const r = tapped.tile || boxOf(tile), bottom = Math.max(0, innerHeight - r.y - r.h), right = Math.max(0, innerWidth - r.x - r.w);
        if (was) { was.classList.add('under-enter'); setTimeout(() => was.classList.remove('under-enter'), 240); }
        now.classList.add('over-enter'); setTimeout(() => now.classList.remove('over-enter'), 260);
        run(now, [{ clipPath: `inset(${Math.max(0, r.y)}px ${right}px ${bottom}px ${Math.max(0, r.x)}px round 16px)` }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], 240);
        return;
      }
      if (now.querySelector('.watch, .vshorts') || now.matches('.shorts-screen, .watch-screen')) { run(now, [{ opacity: 0.5 }, { opacity: 1 }], 160); return; }
      const order = [...document.querySelectorAll('#tabs [data-tab]')].map(b => b.dataset.tab), side = Math.sign(order.indexOf(to) - order.indexOf(from)) || 1;
      run(now, [{ transform: `translateX(${side * 8}%)`, opacity: 0.55 }, { transform: 'none', opacity: 1 }], 200);
    },
    // topics and tabs inside a page: the new content comes from the side its button is on
    side(button, selector) {
      const all = [...button.parentElement.querySelectorAll(selector)], on = all.findIndex(b => b.classList.contains('on'));
      return Math.sign(all.indexOf(button) - on);
    },
    content(el, side) {
      if (still() || !el || !side) return;
      for (const c of el.children) c.classList.add('fi');   // it comes in as one: no second fade from black inside it
      run(el, [{ transform: `translateX(${side * 28}px)`, opacity: 0.5 }, { transform: 'none', opacity: 1 }], 200);
    },
  };
})();
