'use strict';
// Orbit slab / song-vibe controller, schema 1.
// NEVER guess BPM or emotion from cover, ID, genre, or cosmetic animations.
(function () {
  const styles = Object.freeze([
    // prefer: the research pack's target axes (slab_vibe_profiles.json); axes the analyser doesn't measure are ignored.
    // light: how the edge light answers the music: base level, beat peak, decay per second (higher = snappier).
    { id:'machined_aluminium', name:'Machined Aluminium', number:'01', accent:'#db892f', depth:33, label:'ORBIT / AUDIO 01',
      prefer:{brightness:.80,spaciousness:.60,energy:.55,tension:.20}, tags:['hopeful','uplifting','clear'], light:{base:.3,peak:.55,decay:6} },
    { id:'black_steel', name:'Black Steel', number:'02', accent:'#ed2b23', depth:39, label:'ORBIT / 02',
      prefer:{energy:.85,punch:.90,bass:.75,tension:.75}, tags:['heavy','defiant','gritty'], light:{base:.12,peak:.95,decay:10} },
    { id:'smoked_acrylic', name:'Smoked Acrylic', number:'03', accent:'#26e4d0', depth:44, label:'ORBIT / OPTICAL OBJECT',
      prefer:{spaciousness:.90,dreaminess:.90,energy:.30,punch:.20}, tags:['dreamy','airy','hypnotic'], light:{base:.45,peak:.35,decay:2.2} },
    { id:'layered_architecture', name:'Layered Architecture', number:'04', accent:'#eb2a22', depth:57, label:'LAYER / 04',
      prefer:{density:.80,spaciousness:.60,tension:.65,energy:.70}, tags:['cinematic','dramatic','lush'], light:{base:.25,peak:.6,decay:3.5} },
    // groove/energy/brightness added to MiniDisc's targets: with no measured axis it could never be picked automatically.
    { id:'minidisc_cartridge', name:'MiniDisc Cartridge', number:'05', accent:'#358e97', depth:38, label:'MINI DISC / ORBIT',
      prefer:{nostalgia:.80,groove:.75,electronic:.65,tension:.20,energy:.55,brightness:.6}, tags:['retro','playful','groovy'], light:{base:.25,peak:.5,decay:7} },
    { id:'crt_instrument', name:'CRT Instrument', number:'06', accent:'#49ef4d', depth:58, label:'ORBIT / CRT-06',
      prefer:{electronic:.90,tension:.55,brightness:.35,energy:.45}, tags:['nocturnal','minimal','electronic'], light:{base:.3,peak:.4,decay:5} },
    { id:'flight_case', name:'Flight Case', number:'07', accent:'#dba441', depth:47, label:'ORBIT / TOUR HARDWARE',
      prefer:{energy:.80,punch:.80,warmth:.70,acoustic:.55}, tags:['raw','live','driving'], light:{base:.2,peak:.8,decay:9} },
    { id:'orbit_signature', name:'Orbit Signature', number:'08', accent:'#f52f20', depth:46, label:'ORBIT // OBJECT 08',
      prefer:{}, tags:[], light:{base:.25,peak:.45,decay:5} }
  ]);
  // Tunables from app.config.js (slabs), via phone-config.json; these defaults apply until it arrives.
  const tune = { auto:true, minScore:.80, minMargin:.045, glow:1 };
  // Your choices in Settings (auto, glow) win over app.config.js; kept on this phone.
  const mine = () => { try { return JSON.parse(localStorage.getItem('orbit.slabs.mine')||'{}')||{}; } catch (_) { return {}; } };
  Object.assign(tune, mine());
  try { fetch('phone-config.json').then(r=>r.json()).then(c=>{ if(c && c.slabs) Object.assign(tune,c.slabs,mine()); }).catch(()=>{}); } catch (_) {}
  function setTune(k, v) {
    if (!['auto','glow'].includes(k)) return;
    tune[k]=v; const m=mine(); m[k]=v;
    try { localStorage.setItem('orbit.slabs.mine',JSON.stringify(m)); } catch (_) {}
  }
  const byId = new Map(styles.map(s => [s.id, s]));
  const prefix = 'orbit.slab.record.v2.';
  const manualPrefix = 'orbit.slab.manual.v2.';
  const axes = ['energy','punch','bass','brightness','density','groove','tension','warmth',
    'spaciousness','nostalgia','dreaminess','acoustic','electronic'];
  const axisGroups = {energy:'dynamics',punch:'rhythm',bass:'spectrum',brightness:'spectrum',
    density:'rhythm',groove:'rhythm',tension:'affect',warmth:'affect',spaciousness:'affect',
    nostalgia:'affect',dreaminess:'affect',acoustic:'timbre',electronic:'timbre'};
  const memory = new Map();
  const manual = new Map();
  function key(track) {
    // Source identity, not just title. Different recordings and remasters remain distinct.
    return String(track && (track.id || track.videoId || [track.title,track.album].join('|')) || '');
  }
  function getStore(prefix, id) {
    try { const v = localStorage.getItem(prefix + encodeURIComponent(id)); return v ? JSON.parse(v) : null; }
    catch (_) { return null; }
  }
  function setStore(prefix, id, value) {
    try { if (value === null) localStorage.removeItem(prefix + encodeURIComponent(id));
      else localStorage.setItem(prefix + encodeURIComponent(id), JSON.stringify(value)); } catch (_) {}
  }
  function record(track) {
    const id = key(track); if (!id) return null;
    if (!memory.has(id)) memory.set(id,getStore(prefix,id));
    const r = memory.get(id);
    return r && r.schemaVersion === 1 && r.trackId === id ? r : null;
  }
  function override(track) {
    const id = key(track); if (!id) return null;
    if (!manual.has(id)) manual.set(id,getStore(manualPrefix,id));
    const v = manual.get(id);
    return v && byId.has(v.slabId) ? v : null;
  }
  function setOverride(track, styleId) {
    const id=key(track); if (!id || (styleId && !byId.has(styleId))) return false;
    const v=styleId ? { slabId:styleId,source:'manual',updatedAt:Date.now() } : null;
    manual.set(id,v); setStore(manualPrefix,id,v); return true;
  }
  function setManualTags(track, input) {
    const id=key(track); if(!id)return;
    const tags=Array.isArray(input) ? input.filter(x=>typeof x==='string').slice(0,3) : [];
    const existing=override(track);
    const v={...(existing||{}),tags,source:'manual',updatedAt:Date.now()};
    manual.set(id,v);setStore(manualPrefix,id,v);
  }
  function takeReading(raw) {
    if (!raw || raw.schemaVersion !== 1 || typeof raw.trackId !== 'string' ||
        !['phone_pcm','pc_pcm','phone_preview','manual'].includes(raw.source)) return false;
    const measured={};
    const input=raw.measured && typeof raw.measured==='object' ? raw.measured : {};
    for (const k of axes) if (typeof input[k]==='number' && Number.isFinite(input[k]))
      measured[k]=Math.min(1,Math.max(0,input[k]));
    // Accept audio tempo ONLY with independently measured confidence; never synthesize a number.
    if (typeof input.tempoBpm==='number' && Number.isFinite(input.tempoBpm)
        && input.tempoBpm>=35 && input.tempoBpm<=240) measured.tempoBpm=input.tempoBpm;
    if (typeof input.tempoConfidence==='number' && Number.isFinite(input.tempoConfidence))
      measured.tempoConfidence=Math.max(0,Math.min(1,input.tempoConfidence));
    const tags=Array.isArray(raw.tags) ? raw.tags.filter(x=>x && typeof x.id==='string'
      && Number.isFinite(x.probability)).slice(0,10).map(x=>({
        id:String(x.id).toLowerCase().slice(0,40),
        probability:Math.max(0,Math.min(1,x.probability)),
        evidence:String(x.evidence||raw.source).slice(0,40)
      })) : [];
    const seconds=Math.max(0,Math.min(600,Number(raw.analyzedSeconds)||0));
    const data={schemaVersion:1,profileVersion:1,trackId:raw.trackId,source:raw.source,
      analyzerVersion:String(raw.analyzerVersion||'v1').slice(0,40),
      analyzedSeconds:seconds,coverage:Math.max(0,Math.min(1,Number(raw.coverage)||0)),
      measured,tags,confidence:Math.max(0,Math.min(1,Number(raw.confidence)||0)),
      updatedAt:Date.now()};
    // No 100s of write/second: persist at most every 10 seconds; keep live data in memory.
    const old=memory.get(data.trackId);
    if (old && old.source==='manual' && raw.source!=='manual') return false;
    if (old && old.analyzerVersion===data.analyzerVersion && old.analyzedSeconds>seconds+5) return false;
    memory.set(data.trackId,data);
    if (!old || Date.now()-old.updatedAt>10000 || seconds>=30 && (old.analyzedSeconds||0)<30)
      setStore(prefix,data.trackId,data);
    return true;
  }
  function selection(track, passedRecord) {
    const pinned=override(track);
    if (pinned && pinned.slabId) return {slabId:pinned.slabId,selectionSource:'manual',
      selectionConfidence:1,reasonAxes:['user choice'],runnerUp:null,profileVersion:1};
    const r=passedRecord||record(track), fallback={slabId:'orbit_signature',
      selectionSource:'fallback',selectionConfidence:0,reasonAxes:[],runnerUp:null,profileVersion:1};
    if (!tune.auto) return fallback;
    if (!r || !['phone_pcm','pc_pcm','phone_preview','manual'].includes(r.source) ||
        r.analyzedSeconds<8 || r.confidence<.42) return fallback;
    const values=r.measured||{};
    const groups=new Set(Object.keys(values).filter(a=>a in axisGroups).map(a=>axisGroups[a]));
    if(groups.size<2)return fallback;
    const tags=(r.tags||[]).filter(t=>t.probability>=.65).map(t=>t.id);
    const candidates=styles.filter(s=>s.id!=='orbit_signature').map(s=>{
      let score=0,weight=0;const reasons=[];
      for(const [axis,wanted] of Object.entries(s.prefer)) {
        if(typeof values[axis]!=='number')continue;
        const closeness=1-Math.abs(wanted-values[axis]);
        const w=['tension','dreaminess','spaciousness','nostalgia'].includes(axis)?1.15:1;
        score+=w*closeness;weight+=w;
        if(closeness>.77)reasons.push(axis);
      }
      // Trained mood model/manual tags: helpful supporting evidence, not a cover-derived guess.
      const tagHits=s.tags.filter(t=>tags.includes(t)).length;
      const match=weight ? score/weight : 0;
      return {id:s.id,score:match + Math.min(.18,tagHits*.09),support:weight,reasonAxes:reasons};
    }).filter(x=>x.support>=2);
    candidates.sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
    if(!candidates.length)return fallback;
    const best=candidates[0],second=candidates[1]||{score:0,id:null};
    // Uncalibrated initial thresholds: prefer abstaining to forcing a wrong vibe.
    if(best.score<tune.minScore || best.score-second.score<tune.minMargin)return fallback;
    return {slabId:best.id,selectionSource:r.source,
      selectionConfidence:Math.min(r.confidence,Math.max(0,(best.score-.65)*3)),
      runnerUp:second.id,reasonAxes:best.reasonAxes,profileVersion:1};
  }
  function forTrack(track) { return byId.get(selection(track).slabId)||byId.get('orbit_signature'); }
  // The design after the one on screen (fromId), or after the song's own pick.
  function next(track, direction=1, fromId) {
    const current=byId.get(fromId)||forTrack(track),i=styles.findIndex(s=>s.id===current.id);
    return styles[(i + (direction>=0?1:styles.length-1)) % styles.length];
  }
  function readout(track) {
    const pinned=override(track),r=record(track);
    if(pinned && pinned.tags && pinned.tags.length)return {title:pinned.tags.join(' · ').toUpperCase(),sub:'YOUR VIBE',source:'manual'};
    if(r && r.analyzedSeconds>=8 && r.confidence>=.42) {
      const accepted=r.tags.filter(t=>t.probability>=.65).sort((a,b)=>b.probability-a.probability).slice(0,3);
      const m=r.measured || {};
      const terms=accepted.map(t=>t.id.toUpperCase());
      if(!terms.length){
        if(m.bass>=.68)terms.push('BASS-FORWARD');
        if(m.punch>=.68)terms.push('PERCUSSIVE');
        if(m.energy<=.30)terms.push('GENTLE');
        if(m.brightness>=.72)terms.push('BRIGHT TEXTURE');
      }
      // Measured tempo only: exact when the beat is clear, approximate when fairly clear, otherwise no line at all.
      const c=typeof m.tempoBpm==='number' ? m.tempoConfidence||0 : 0;
      const bpm=c>=.75 ? Math.round(m.tempoBpm)+' BPM' : c>=.4 ? '≈ '+Math.round(m.tempoBpm)+' BPM' : '';
      return {title:terms.slice(0,3).join(' · ')||'AUDIO ANALYSIS',sub:bpm,source:r.source};
    }
    return {title:pinned && pinned.slabId ? 'YOUR SLAB' : 'NO AUDIO READ YET',
      sub:'VISUALS ARE DECORATIVE',source:'fallback'};
  }
  // Light from the upper left, a little in front of the screen. As the slab turns (rx, ry: its CSS rotateX/rotateY),
  // the glare slides over the face and each side wall brightens or darkens with the angle it faces, so it reads as a
  // lit object, not a picture. A handful of CSS variables, written only when they change; no layers come or go.
  const L=[-0.45,-0.55,0.70], H=[-0.245,-0.299,0.924];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  function light(card, rx, ry, keep=true) {
    if(!card)return;
    if(keep){card._rx=rx;card._ry=ry;}
    const r=Math.PI/180, sa=Math.sin(rx*r), ca=Math.cos(rx*r), sb=Math.sin(ry*r), cb=Math.cos(ry*r);
    // the face's normal and the four walls' normals after rotateX(rx) rotateY(ry) (CSS axes: y down, z to you)
    const front=[sb,-cb*sa,cb*ca], right=[cb,sb*sa,-sb*ca], top=[0,-ca,-sa];
    const v={};
    const glare=(n,p)=>{ const spec=Math.pow(Math.max(0,dot(n,H)),18);
      v['--'+p+'gx']=(28-n[0]*140).toFixed(0)+'%'; v['--'+p+'gy']=(18-n[1]*140).toFixed(0)+'%'; v['--'+p+'gi']=(.07+.5*spec).toFixed(2); };
    glare(front,''); glare(front.map(x=>-x),'b');
    const wall=n=>(.42+.85*Math.max(0,dot(n,L))).toFixed(2);
    v['--s-r']=wall(right); v['--s-l']=wall(right.map(x=>-x)); v['--s-t']=wall(top); v['--s-b']=wall(top.map(x=>-x));
    const last=card._light||{};
    for(const k in v) if(last[k]!==v[k]) card.style.setProperty(k,v[k]);
    card._light=v;
  }
  // Measured tempo only (VibeAnalyzer): the number when the beat is clear, "≈" when fairly clear, else nothing.
  function tempo(track) {
    const m=(record(track)||{}).measured||{}, c=typeof m.tempoBpm==='number' ? m.tempoConfidence||0 : 0;
    return c>=.4 ? {bpm:m.tempoBpm,confident:c>=.75} : null;
  }
  function tempoText(track) {
    const t=tempo(track); if(!t)return '';
    return (t.confident?'':'≈')+String(Math.round(t.bpm)).padStart(3,'0')+' BPM';
  }
  // Measured loudness 0-1 for the light, or null.
  function energy(track) { const m=(record(track)||{}).measured||{}; return typeof m.energy==='number' ? m.energy : null; }
  function serial(track) {   // a catalogue-style number from the recording's ID: decoration, not data
    let h=5381; for(const c of key(track)) h=(h*33+c.charCodeAt(0))>>>0;
    return String(h%1000000).padStart(6,'0');
  }
  // The eight faces. d: already-escaped strings {art, bars, title, artist, album, dur, bpm, serial, trace}.
  const join=(parts,sep)=>parts.filter(Boolean).map(x=>'<span>'+x+'</span>').join(sep);
  const backs={
    machined_aluminium:d=>`<header><span>ORBIT / RECORD OBJECT</span><span>0-${d.serial} / ${d.n}</span></header>
      <div class="sb-mid"><b>${d.title}</b><em>${d.artist}</em></div>
      <div class="sb-meter">${d.trace}</div>
      <footer>${join([d.bpm,d.dur,d.album],'<i>•</i>')}</footer>`,
    black_steel:d=>`<i class="sb-stripe"></i><header><span>ORBIT / BLACK STEEL</span></header>
      <div class="sb-mid"><b>${d.title}</b><i class="np-strip"></i>${d.trace}</div>
      <footer>${join([d.artist,d.album,d.bpm],'<i>/</i>')}</footer>`,
    smoked_acrylic:d=>`<header><span>ORBIT / ACRYLIC / 03</span></header>
      <div class="sb-rings"><i></i><i></i><i class="sb-arc"></i><div><b>${d.title}</b><em>${join([d.artist,d.bpm],' / ')}</em></div></div>
      <i class="np-strip"></i>`,
    layered_architecture:d=>`<i class="sb-x1"></i><i class="sb-x2"></i>
      <div class="sb-mid"><b>${d.title}</b><em>${d.artist}</em><small>LAYERED AUDIO / 04</small></div>
      <footer>${join(['OBJ/'+d.serial,d.album],' / ')}</footer>`,
    minidisc_cartridge:d=>`<header><span>ORBIT // MD-05</span></header>
      <div class="sb-window"><i class="sb-reel"></i><i class="sb-reel"></i></div>
      <div class="sb-mid"><b>${d.title}</b><em>${join([d.artist,d.album],' / ')}</em></div>`,
    crt_instrument:d=>`<div class="sb-screen"><header><span>PLAYBACK SYS / ORBIT</span></header>
      <b>${d.title}</b>${d.trace}
      <footer><span>${d.artist}</span>${d.bpm?'<span>BPM:'+d.bpm.replace(' BPM','')+'</span>':''}</footer>
      <small>TAPE ${d.serial.slice(-3)} / ${d.dur||'--:--'}</small></div>`,
    flight_case:d=>`<div class="sb-tag"><span>${d.artist} / ${d.serial}</span><b>${d.title}</b></div>
      <div class="sb-blocks"><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <strong>HANDLE WITH VOLUME</strong><small>${join([d.bpm,d.dur,'INSTRUMENT CASE'],' / ')}</small>
      <i class="sb-barcode"></i>`,
    orbit_signature:d=>`<i class="sb-stripe"></i><i class="sb-ticks"></i><header><span>O R B I T</span></header>
      <div class="sb-mid"><b>${d.title}</b>${d.trace}</div>
      <footer>${join([d.artist,d.bpm,'08'],' / ')}</footer>`
  };
  function faces(style, d) {
    const len=String(d.title||'').replace(/&[a-z#0-9]+;/g,'x').length;
    const n={...d,n:style.number,trace:d.trace||''};
    return {
      front:`<span class="sf-deco" aria-hidden="true"></span><span class="sf-label">${style.label}</span>
        <span class="np-inlay">${d.art}${d.bars}</span>
        <i class="np-screw"></i><i class="np-screw"></i><i class="np-screw"></i><i class="np-screw"></i>
        <i class="sf-cap"></i><i class="sf-cap"></i><i class="sf-cap"></i><i class="sf-cap"></i>`,
      back:`<span class="np-back-in sb" data-len="${len>30?'xl':len>16?'l':'s'}">${backs[style.id](n)}</span>`
    };
  }
  // Puts a style on a card: the class, depth, accent and both faces. The data stays on the card for repaints.
  function paint(card, style, data) {
    if(!card||!style)return;
    data=data||card._slabData; if(!data)return;
    card._slabData=data;
    for(const s of styles)card.classList.remove('slab-'+s.id);
    card.classList.add('slab','slab-'+style.id);
    card.dataset.slab=style.id;
    card.style.setProperty('--slab-depth',style.depth+'px');
    card.style.setProperty('--slab-accent',style.accent);
    card.style.setProperty('--slab-highlight',style.accent);
    const f=faces(style,data), front=card.querySelector('.np-front'), back=card.querySelector('.np-back');
    if(front)front.innerHTML=f.front;
    if(back)back.innerHTML=f.back;
    light(card,card._rx||0,card._ry||0);
  }
  function trace(track) {
    // Decorative pattern. Never label it real audio.
    const text=key(track);let h=2166136261;
    for(const c of text){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}
    const points=[];
    for(let i=0;i<37;i++){
      const noise=Math.sin((i+(h%21))*2.2)*Math.sin((i+3)*.77);
      points.push((i*3)+','+(15+noise*(3+((h>>>3)%10))).toFixed(1));
    }
    return '<svg class="slab-trace" viewBox="0 0 108 30" aria-hidden="true" preserveAspectRatio="none"><polyline points="'+
      points.join(' ')+'" fill="none" stroke="currentColor" stroke-width="1.3" vector-effect="non-scaling-stroke"/></svg>';
  }
  // Quick switch is a per-recording manual override, not an album-wide theme.
  window.OrbitSlabs=Object.freeze({styles,byId,key,record,override,setOverride,setManualTags,
    takeReading,selection,forTrack,next,readout,trace,tempo,tempoText,energy,serial,faces,paint,tune,setTune,light});
})();