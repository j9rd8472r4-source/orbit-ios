'use strict';
// Pinch OUT to tear the current shell apart and reveal the next physical slab.
// The next shell is still the same song and actual artwork; only its material changes.
(function() {
  let active = null;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
  const currentTrack = () => typeof current==='function' ? current() : null;

  function applyStyle(card, style) {
    if (!card || !style) return;
    const registry=window.OrbitSlabs;
    for (const s of registry.styles) card.classList.remove('slab-'+s.id);
    card.classList.add('slab', 'slab-'+style.id);
    card.dataset.slab=style.id;
    card.style.setProperty('--slab-depth',style.depth+'px');
    card.style.setProperty('--slab-accent',style.accent);
    card.style.setProperty('--slab-highlight',style.accent);
    const label=card.querySelector('.slab-label');
    if(label)label.innerHTML='<strong>ORBIT / '+style.number+'</strong><span>'+style.name+'</span>';
    const serial=card.querySelector('.slab-id');
    if(serial)serial.textContent='O R B I T  /  '+style.number;
    const last=card.querySelector('.slab-foot span:last-child');
    if(last)last.textContent=style.number+' — 08';
  }
  function clear() {
    const a=active;
    if(!a)return;
    active=null;
    if(a.raf) cancelAnimationFrame(a.raf);
    if(a.overlay) a.overlay.remove();
    if(a.art) a.art.classList.remove('slab-ripping');
    if(a.art) a.art.style.removeProperty('--rip');
    if(a.card && a.card.isConnected) a.card.style.removeProperty('visibility');
  }
  function begin(track) {
    if(active) clear();
    const art=document.querySelector('#player .np-art');
    const card=art && art.querySelector(':scope > .np-card');
    if(!art||!card||!track||!window.OrbitSlabs)return false;
    active={trackId:window.OrbitSlabs.key(track),art,card,
      from:window.OrbitSlabs.byId.get(card.dataset.slab)||window.OrbitSlabs.forTrack(track),
      to:window.OrbitSlabs.next(track),progress:0,committed:false,prepared:false,
      overlay:null,raf:0};
    return true;
  }
  function prepare() {
    const a=active;if(!a||a.prepared||!a.card.isConnected)return;
    a.prepared=true;
    const overlay=document.createElement('div');
    overlay.className='slab-rip-overlay';
    overlay.setAttribute('aria-hidden','true');
    // One aligned copy of the old shell keeps the artwork intact while the next slab is revealed.
    const shell=document.createElement('div');
    shell.className='slab-rip-shell';
    const replica=a.card.cloneNode(true);
    replica.removeAttribute('id');
    replica.classList.add('slab-rip-replica');
    replica.style.transform='none';
    replica.style.transition='none';
    shell.append(replica);
    overlay.append(shell);
    const seam=document.createElement('div');seam.className='slab-rip-seam';
    overlay.append(seam);
    a.art.append(overlay);
    a.overlay=overlay;
    a.art.classList.add('slab-ripping');
    applyStyle(a.card,a.to);
    a.art.style.setProperty('--rip','0');
  }
  function progress(scale) {
    const a=active;if(!a)return false;
    if(window.OrbitSlabs.key(currentTrack())!==a.trackId){clear();return false;}
    if(!a.prepared && scale<=1.06)return false;
    prepare();
    const p=clamp((scale-1.06)/.5,0,1);
    a.progress=p;
    a.art.style.setProperty('--rip',String(p));
    if(a.overlay)a.overlay.style.opacity='1';
    return true;
  }
  function animate(target, done, duration=350) {
    const a=active;if(!a)return;
    if(reduced()) {a.progress=target;a.art.style.setProperty('--rip',target);done();return;}
    const from=a.progress, start=performance.now();
    const frame=now=>{
      if(active!==a)return;
      const t=clamp((now-start)/duration,0,1),ease=1-Math.pow(1-t,3);
      a.progress=from+(target-from)*ease;
      a.art.style.setProperty('--rip',a.progress.toFixed(4));
      if(t<1)a.raf=requestAnimationFrame(frame);else done();
    };
    a.raf=requestAnimationFrame(frame);
  }
  function finish() {
    const a=active;
    if(!a||!a.prepared){clear();return false;}
    const track=currentTrack();
    if(!track||window.OrbitSlabs.key(track)!==a.trackId){clear();return false;}
    if(a.progress<.34){cancel();return false;}
    a.committed=true;
    window.OrbitSlabs.setOverride(track,a.to.id);
    // This does not seek, restart, rebuild the stage, or touch AVPlayer.
    animate(1.35,()=>{
      if(active!==a)return;
      clear();
      const card=document.querySelector('#player .np-art > .np-card');
      if(card) {card.classList.remove('slab-entering');void card.offsetWidth;card.classList.add('slab-entering');
        setTimeout(()=>card.classList.remove('slab-entering'),550);}
    },370);
    return true;
  }
  function cancel(){
    const a=active;if(!a)return;
    if(!a.prepared){clear();return;}
    animate(0,()=>{if(active===a){applyStyle(a.card,a.from);clear();}},180);
  }
  window.OrbitSlabRip=Object.freeze({begin,progress,finish,cancel,clear,applyStyle});
})();
