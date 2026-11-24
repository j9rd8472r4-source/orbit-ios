'use strict';
// Orbit slab / song-vibe controller, schema 1.
// NEVER guess BPM or emotion from cover, ID, genre, or cosmetic animations.
(function () {
  const styles = Object.freeze([
    { id:'machined_aluminium', name:'Machined Aluminium', number:'01', accent:'#db892f', depth:14,
      prefer:{brightness:.80,spaciousness:.60,energy:.55,tension:.20}, tags:['hopeful','uplifting','clear'] },
    { id:'black_steel', name:'Black Steel', number:'02', accent:'#ed2b23', depth:17,
      prefer:{energy:.85,punch:.90,bass:.75,tension:.75}, tags:['heavy','defiant','gritty'] },
    { id:'smoked_acrylic', name:'Smoked Acrylic', number:'03', accent:'#26e4d0', depth:19,
      prefer:{spaciousness:.90,dreaminess:.90,energy:.30,punch:.20}, tags:['dreamy','airy','hypnotic'] },
    { id:'layered_architecture', name:'Layered Architecture', number:'04', accent:'#eb2a22', depth:24,
      prefer:{density:.80,spaciousness:.60,tension:.65,energy:.70}, tags:['cinematic','dramatic','lush'] },
    { id:'minidisc_cartridge', name:'MiniDisc Cartridge', number:'05', accent:'#358e97', depth:15,
      prefer:{nostalgia:.80,groove:.75,electronic:.65,tension:.20}, tags:['retro','playful','groovy'] },
    { id:'crt_instrument', name:'CRT Instrument', number:'06', accent:'#49ef4d', depth:23,
      prefer:{electronic:.90,tension:.55,brightness:.35,energy:.45}, tags:['nocturnal','minimal','electronic'] },
    { id:'flight_case', name:'Flight Case', number:'07', accent:'#dba441', depth:21,
      prefer:{energy:.80,punch:.80,warmth:.70,acoustic:.55}, tags:['raw','live','driving'] },
    { id:'orbit_signature', name:'Orbit Signature', number:'08', accent:'#f52f20', depth:19,
      prefer:{}, tags:[] }
  ]);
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
    if(best.score<.80 || best.score-second.score<.045)return fallback;
    return {slabId:best.id,selectionSource:r.source,
      selectionConfidence:Math.min(r.confidence,Math.max(0,(best.score-.65)*3)),
      runnerUp:second.id,reasonAxes:best.reasonAxes,profileVersion:1};
  }
  function forTrack(track) { return byId.get(selection(track).slabId)||byId.get('orbit_signature'); }
  function next(track, direction=1) {
    const current=forTrack(track),i=styles.findIndex(s=>s.id===current.id);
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
    takeReading,selection,forTrack,next,readout,trace});
})();