'use strict';
// Two-finger outward tear: split a copy of the CURRENT 3D shell into two
// angular physical fragments; uncover a live rendering of the NEXT shell.
// This changes visual style only. Audio, track identity and playback time stay put.
(function () {
  let active=null;
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  const track=()=>typeof current==='function'?current():null;
  const engine=()=>window.OrbitSlabs;
  function applyStyle(card, style) {
    if(!card||!style||!engine())return;
    for(const s of engine().styles)card.classList.remove('slab-'+s.id);
    card.classList.add('slab','slab-'+style.id);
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
  function clean() {
    const a=active;if(!a)return;
    active=null;
    if(a.raf)cancelAnimationFrame(a.raf);
    if(a.overlay)a.overlay.remove();
    if(a.art){a.art.classList.remove('slab-ripping');a.art.style.removeProperty('--rip');}
  }
  function begin(song) {
    clean();
    const art=document.querySelector('#player .np-art');
    const card=art&&art.querySelector(':scope > .np-card');
    if(!art||!card||!song||!engine())return false;
    const id=engine().key(song);
    active={trackId:id,art,card,
      from:engine().byId.get(card.dataset.slab)||engine().forTrack(song),
      to:engine().next(song),progress:0,overlay:null,raf:0,prepared:false,committed:false};
    return true;
  }
  function prepare() {
    const a=active;
    if(!a||a.prepared||!a.card.isConnected)return false;
    a.prepared=true;
    const overlay=document.createElement('div');
    overlay.className='slab-rip-overlay';
    overlay.setAttribute('aria-hidden','true');
    for(const side of ['left','right']){
      const fragment=document.createElement('div');
      fragment.className='slab-rip-fragment slab-rip-'+side;
      // The whole slab must be copied inside each clipped fragment so the
      // cover, metal rim, corner screws and sidewalls stay registered.
      const copy=a.card.cloneNode(true);
      copy.classList.add('slab-rip-replica');
      copy.removeAttribute('id');
      copy.style.transform='none';
      copy.style.transition='none';
      copy.style.animation='none';
      fragment.append(copy);
      overlay.append(fragment);
    }
    const spark=document.createElement('i');
    spark.className='slab-rip-spark';
    overlay.append(spark);
    // The pieces live in .np-art's 3D scene: without this lift the slab's own front face (depth/2 forward) is
    // drawn over them and only the seam glow shows (what WebKit did). Same tilt as the slab, just in front of it.
    overlay.style.transform=(a.card.style.transform||'')+' translateZ('+(Math.max(a.from.depth||0,a.to.depth||0)/2+2)+'px)';
    a.art.append(overlay);
    a.overlay=overlay;
    a.art.classList.add('slab-ripping');
    // New material already exists physically UNDER the two pieces.
    applyStyle(a.card,a.to);
    paint(a,0);
    return true;
  }
  function paint(a,p) {
    if(!a||!a.overlay)return;
    a.progress=clamp(p,0,1.35);
    a.art.style.setProperty('--rip',a.progress.toFixed(4));
  }
  function progress(spreadPx) {
    const a=active;
    if(!a)return false;
    if(!track()||engine().key(track())!==a.trackId){clean();return false;}
    const px=Number(spreadPx)||0;
    if(!a.prepared&&px<=9)return false;
    if(!a.prepared && !prepare())return false;
    paint(a,clamp((px-9)/52,0,1));
    return true;
  }
  function animate(to,ms,done) {
    const a=active;if(!a)return;
    if(a.raf)cancelAnimationFrame(a.raf);
    if(reduced()){paint(a,to);done();return;}
    const from=a.progress,start=performance.now();
    function frame(now){
      if(a!==active)return;
      const t=clamp((now-start)/ms,0,1),ease=1-(1-t)**3;
      paint(a,from+(to-from)*ease);
      if(t<1)a.raf=requestAnimationFrame(frame);
      else{a.raf=0;done();}
    }
    a.raf=requestAnimationFrame(frame);
  }
  function finish() {
    const a=active;
    if(!a||!a.prepared||!track()||engine().key(track())!==a.trackId){clean();return false;}
    if(a.progress<.34){cancel();return false;}
    a.committed=true;
    engine().setOverride(track(),a.to.id);
    animate(1.3,330,()=>{
      if(active!==a)return;
      clean();
      const card=document.querySelector('#player .np-art > .np-card');
      if(card){card.classList.add('slab-entering');setTimeout(()=>card.classList.remove('slab-entering'),500);}
    });
    return true;
  }
  function cancel() {
    const a=active;if(!a)return;
    if(!a.prepared){clean();return;}
    animate(0,180,()=>{if(active===a){applyStyle(a.card,a.from);clean();}});
  }
  // A deliberate one-tap fallback. This runs the SAME rip animation and
  // per-song persistence as the native two-finger gesture. A tap works even if
  // WKWebView suppresses a gesture under Accessibility or OS multitouch.
  function cycle() {
    const song=track();
    if(!song||!begin(song)||!prepare())return false;
    animate(.76,220,()=>{if(active)finish();});
    return true;
  }
  window.OrbitSlabRip=Object.freeze({begin,progress,finish,cancel,clear:clean,applyStyle,cycle});
})();