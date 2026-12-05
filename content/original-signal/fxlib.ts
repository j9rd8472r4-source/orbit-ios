// @ts-nocheck
// Original Signal fxlib.js (orbit-app/signal/fxlib.js, Signal 2.45 motion references), verbatim except that every
// innerHTML / insertAdjacentHTML value goes through __tt() for YouTube's Trusted Types (scratch tool: acorn wrap).
// Exposes window.BUFX, SKFX, BTNFX, PLFX. Loaded lazily on the first watch page (loadFxlib).
import { nouPolicy } from '../utils'
const __tt = (s) => nouPolicy.createHTML(String(s))
let loaded = false
export function loadFxlib() {
  if (loaded) return
  loaded = true;
// Signal 2.45: the approved motion references (Nozza's design round, 2.12.2026), kept as written so the Customisation
// previews look exactly like what was picked: BUFX (buffering), SKFX (skip ±10s, hold for 2x, sponsor skip), BTNFX
// (Subscribe, Like, Dislike, Save) and PLFX (player controls). The real buttons use motion.js; the player uses these through player-fx.html (3.0).
/* BUFX: buffering loaders for the play/pause slot. start(slot)->state, stop(state,slot,done): plays the exit, then done() shows Pause. */
(function(){
const Y='#FFFF00',ST=['#FF2020','#FFD500','#00D975','#00CFFF'];let SP=1;
const A=(el,kf,o)=>{const a=el.animate(kf,typeof o==='number'?{duration:o,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'}:Object.assign({easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'},o));a.playbackRate=SP;return a};
const L=(el,kf,o)=>{const a=el.animate(kf,Object.assign({iterations:Infinity},o));a.playbackRate=SP;return a};
const mk=(p,css,html)=>{const e=document.createElement('div');e.style.cssText='position:absolute;'+css;if(html!=null)e.innerHTML=__tt(html);p.appendChild(e);return e};
const tmp=(p,css,kf,o)=>{const e=mk(p,'pointer-events:none;'+css);A(e,kf,o).onfinish=()=>e.remove();return e};
const R=(a,b)=>a+Math.random()*(b-a);
const C='left:50%;top:50%;';
function burst(p,n,cols,d0,d1,sz){for(let i=0;i<n;i++){const an=R(0,6.283),d=R(d0,d1),s=R(sz*.5,sz);tmp(p,`${C}width:${s}px;height:${s}px;margin:${-s/2}px;border-radius:50%;background:${cols[i%cols.length]}`,[{transform:'translate(0,0)',opacity:1},{transform:`translate(${Math.cos(an)*d}px,${Math.sin(an)*d}px) scale(.2)`,opacity:0}],{duration:R(360,620)})}}
const STY={
 plain:{name:'Twin arcs',desc:'Today\'s spinner, no exit motion',
  start(s){const e=mk(s,`${C}width:44px;height:44px;margin:-22px`,`<svg width="44" height="44" viewBox="0 0 44 44" style="position:absolute;inset:0"><g class="o"><path d="M22 3a19 19 0 1 1-19 19" fill="none" stroke="${Y}" stroke-width="3.6" stroke-linecap="round"/></g><g class="i"><path d="M22 12a10 10 0 0 1 10 10" fill="none" stroke="#eee6dc" stroke-width="3.6" stroke-linecap="round"/></g><circle cx="22" cy="22" r="3.4" fill="${Y}"/></svg>`);
   e.querySelectorAll('g').forEach(g=>g.style.transformOrigin='22px 22px');const a=[L(e.querySelector('.o'),[{transform:'rotate(0)'},{transform:'rotate(360deg)'}],{duration:1100}),L(e.querySelector('.i'),[{transform:'rotate(0)'},{transform:'rotate(-360deg)'}],{duration:800})];return{e,a}},
  stop(st,s,done){st.e.remove();done(false)}},
 streak:{name:'Streak chase',desc:'Header stripes ripple, then fly off into Pause',
  start(s){const e=mk(s,`${C}width:70px;height:40px;margin:-20px -35px;display:flex;gap:6px;align-items:center;justify-content:center`,ST.map(c=>`<i style="display:block;width:11px;height:32px;background:${c};border-radius:1px;transform:skewX(-32.6deg)"></i>`).join(''));
   const a=[...e.children].map((b,i)=>L(b,[{transform:'skewX(-32.6deg) translateY(0)',opacity:.35},{transform:'skewX(-32.6deg) translateY(-7px)',opacity:1,offset:.25},{transform:'skewX(-32.6deg) translateY(0)',opacity:.35,offset:.55},{transform:'skewX(-32.6deg) translateY(0)',opacity:.35}],{duration:900,delay:i*110,easing:'cubic-bezier(.3,.7,.4,1)'}));return{e,a}},
  stop(st,s,done){st.a.forEach(a=>a.cancel());[...st.e.children].forEach((b,i)=>{b.style.opacity=1;A(b,[{transform:'skewX(-32.6deg) translateX(0)',opacity:1},{transform:'skewX(-32.6deg) translateX(-6px)',opacity:1,offset:.25},{transform:'skewX(-32.6deg) translateX(110px) scaleX(2.4)',opacity:0}],{duration:380,delay:(3-i)*40/SP,easing:'cubic-bezier(.5,0,.7,.4)'});
    tmp(s,`${C}width:70px;height:3px;margin-top:${-12+i*7}px;background:linear-gradient(90deg,transparent,${ST[i]});transform-origin:0 50%`,[{transform:'translateX(-10px) scaleX(0)',opacity:1},{transform:'translateX(40px) scaleX(1)',opacity:0}],{duration:420,delay:(120+(3-i)*40)/SP})});
   setTimeout(()=>{st.e.remove();done(true)},240/SP)}},
 beacon:{name:'Beacon',desc:'The icon\'s waves pulse out from a dot',
  start(s){const arc=(r,side)=>`<path d="M${22+side*r*.5} ${22-r*.87}A${r} ${r} 0 0 ${side>0?1:0} ${22+side*r*.5} ${22+r*.87}" fill="none" stroke="${Y}" stroke-width="3.2" stroke-linecap="round"/>`;
   const e=mk(s,`${C}width:44px;height:44px;margin:-22px`,`<svg width="44" height="44" viewBox="0 0 44 44" style="overflow:visible">${[9,15,21].map((r,i)=>`<g class="w" data-i="${i}">${arc(r,1)}${arc(r,-1)}</g>`).join('')}<circle class="d" cx="22" cy="22" r="4.5" fill="${Y}"/></svg>`);
   const a=[...e.querySelectorAll('.w')].map((g,i)=>L(g,[{opacity:.12},{opacity:1,offset:.2},{opacity:.12,offset:.6},{opacity:.12}],{duration:1050,delay:i*170}));const d=e.querySelector('.d');d.style.transformOrigin='22px 22px';a.push(L(d,[{transform:'scale(1)'},{transform:'scale(1.35)',offset:.15},{transform:'scale(1)',offset:.4},{transform:'scale(1)'}],{duration:1050}));return{e,a}},
  stop(st,s,done){st.a.forEach(a=>a.cancel());st.e.querySelectorAll('.w').forEach((g,i)=>{g.style.transformOrigin='22px 22px';A(g,[{transform:'scale(1)',opacity:1},{transform:'scale(.1)',opacity:0}],{duration:200,delay:(2-i)*40/SP,easing:'cubic-bezier(.6,0,.9,.5)'})});
   setTimeout(()=>{tmp(s,`${C}width:20px;height:20px;margin:-10px;border-radius:50%;border:3px solid ${Y}`,[{transform:'scale(.5)',opacity:1},{transform:'scale(3.4)',opacity:0}],360);st.e.remove();done(true)},280/SP)}},
 orbit:{name:'Comet orbit',desc:'A comet laps the ring, then spirals into Pause',
  start(s){const e=mk(s,`${C}width:48px;height:48px;margin:-24px`,`<div style="position:absolute;inset:4px;border-radius:50%;border:2px solid #ffffff22"></div><div class="c" style="position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,transparent 0 55%,${Y}22 65%,${Y} 99%,transparent 99%);-webkit-mask:radial-gradient(circle,transparent 19px,#000 20px,#000 24px,transparent 24.5px);mask:radial-gradient(circle,transparent 19px,#000 20px,#000 24px,transparent 24.5px)"></div><div class="c2" style="position:absolute;inset:0"><i style="position:absolute;left:50%;top:0;width:8px;height:8px;margin-left:-4px;border-radius:50%;background:#fff;box-shadow:0 0 10px ${Y},0 0 4px #fff"></i></div>`);
   const a=[L(e.querySelector('.c'),[{transform:'rotate(0)'},{transform:'rotate(360deg)'}],{duration:850}),L(e.querySelector('.c2'),[{transform:'rotate(0)'},{transform:'rotate(360deg)'}],{duration:850})];return{e,a}},
  stop(st,s,done){st.a.forEach(a=>a.pause());A(st.e,[{transform:'rotate(0) scale(1)',opacity:1},{transform:'rotate(540deg) scale(.1)',opacity:.6}],{duration:340,easing:'cubic-bezier(.6,0,.9,.6)'});
   setTimeout(()=>{st.e.remove();tmp(s,`${C}width:30px;height:30px;margin:-15px;border-radius:50%;background:#fff;box-shadow:0 0 30px ${Y}`,[{transform:'scale(.2)',opacity:1},{transform:'scale(1.8)',opacity:0}],300);burst(s,12,[Y,'#fff'],20,60,6);done(true)},320/SP)}},
 warp:{name:'Warp tunnel',desc:'Rings zoom past like hyperspace, flash into Pause',
  start(s){const e=mk(s,`${C}width:0;height:0`);const a=[];for(let i=0;i<3;i++){const r=mk(e,`left:-30px;top:-30px;width:60px;height:60px;border-radius:50%;border:3px solid ${i===1?'#fff':Y}`);a.push(L(r,[{transform:'scale(.1)',opacity:0},{transform:'scale(.5)',opacity:1,offset:.4},{transform:'scale(1.25)',opacity:0}],{duration:1000,delay:i*333,easing:'cubic-bezier(.5,0,.9,.6)'}))}
   const iv=setInterval(()=>{const an=R(0,6.283),len=R(8,18);const t=mk(e,`left:0;top:0;width:${len}px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,#fff);transform-origin:0 50%;pointer-events:none`);A(t,[{transform:`rotate(${an}rad) translateX(4px) scaleX(.2)`,opacity:0},{transform:`rotate(${an}rad) translateX(14px) scaleX(.8)`,opacity:1,offset:.4},{transform:`rotate(${an}rad) translateX(34px) scaleX(1.4)`,opacity:0}],{duration:520,easing:'cubic-bezier(.5,0,.9,.6)'}).onfinish=()=>t.remove()},40/SP);return{e,a,iv}},
  stop(st,s,done){clearInterval(st.iv);st.e.remove();tmp(s,`${C}width:60px;height:60px;margin:-30px;border-radius:50%;background:radial-gradient(circle,#fff,#fff0 70%)`,[{transform:'scale(.3)',opacity:1},{transform:'scale(2)',opacity:0}],320);
   for(let i=0;i<14;i++){const an=R(0,6.283),len=R(14,34);tmp(s,`${C}width:${len}px;height:2px;background:linear-gradient(90deg,transparent,${i%3?'#fff':Y});transform-origin:0 50%`,[{transform:`rotate(${an}rad) translateX(10px)`,opacity:1},{transform:`rotate(${an}rad) translateX(60px)`,opacity:0}],{duration:R(300,460)})}done(true)}},
 pixel:{name:'Pixel glitch',desc:'A pixel grid flickers, then blasts apart',
  start(s){const e=mk(s,`${C}width:36px;height:36px;margin:-18px;display:grid;grid-template-columns:repeat(3,1fr);gap:3px`,Array.from({length:9},()=>`<i style="display:block;background:${Y}"></i>`).join(''));
   const ord=[0,1,2,5,8,7,6,3,4];const a=ord.map((k,i)=>L(e.children[k],[{opacity:.15},{opacity:1,offset:.1},{opacity:.15,offset:.45},{opacity:.15}],{duration:900,delay:i*100,easing:'steps(3)'}));
   a.push(L(e,[{transform:'translate(0,0)',filter:'none'},{transform:'translate(2px,0)',filter:'drop-shadow(-2px 0 #FF2020) drop-shadow(2px 0 #00CFFF)',offset:.08},{transform:'translate(0,0)',filter:'none',offset:.12},{transform:'translate(0,0)',filter:'none'}],{duration:1300,easing:'steps(1)'}));return{e,a}},
  stop(st,s,done){st.a.forEach(a=>a.cancel());[...st.e.children].forEach((p,i)=>{p.style.opacity=1;const x=(i%3-1)*R(20,40),y=(Math.floor(i/3)-1)*R(20,40)+R(-8,8);A(p,[{transform:'none',opacity:1},{transform:`translate(${x}px,${y}px) scale(.4)`,opacity:0}],{duration:R(300,460),easing:'steps(5)'})});burst(s,10,[...ST,'#fff'],20,60,5);setTimeout(()=>{st.e.remove();done(true)},160/SP)}},
 sdraw:{name:'S draw',desc:'Signal\'s striped S draws itself on a loop',
  start(s){const P='M31 11.5C27 6.5 13 6 12.5 14C12 22 32 20.5 31.5 29.5C31 37.5 16 38 12 32.5';
   const e=mk(s,`${C}width:44px;height:44px;margin:-22px`,`<svg width="44" height="44" viewBox="0 0 44 44"><path class="a" d="${P}" fill="none" stroke="#101010" stroke-width="10.5" stroke-linecap="round" pathLength="100"/><path class="b" d="${P}" fill="none" stroke="${Y}" stroke-width="7" stroke-linecap="round" pathLength="100"/><path class="c" d="${P}" fill="none" stroke="#101010" stroke-width="2" stroke-linecap="round" pathLength="100"/></svg>`);
   const a=[...e.querySelectorAll('path')].map(p=>{p.style.strokeDasharray='100 100';return L(p,[{strokeDashoffset:100},{strokeDashoffset:0,offset:.45},{strokeDashoffset:0,offset:.55},{strokeDashoffset:-100}],{duration:1400,easing:'cubic-bezier(.5,0,.5,1)'})});return{e,a}},
  stop(st,s,done){st.a.forEach(a=>a.cancel());st.e.querySelectorAll('path').forEach(p=>p.style.strokeDashoffset=0);A(st.e,[{transform:'scale(1) rotate(0)',opacity:1},{transform:'scale(1.2) rotate(-8deg)',opacity:1,offset:.35},{transform:'scale(.2) rotate(30deg)',opacity:0}],{duration:300});setTimeout(()=>{st.e.remove();burst(s,10,[Y,'#fff'],18,50,5);done(true)},220/SP)}}
};
window.BUFX={STY,setSpeed(v){SP=v},
 pause:`<svg width="44" height="44" viewBox="0 0 44 44"><rect x="10" y="7" width="8" height="30" rx="3" fill="#fff"/><rect x="26" y="7" width="8" height="30" rx="3" fill="#fff"/></svg>`,
 /* run one loop: buffer for ms, then exit into Pause */
 cycle(slot,id,ms,cb){slot.innerHTML=__tt('');const st=STY[id]||STY.plain;const s=st.start(slot);let dead=false;const t=setTimeout(()=>{if(dead)return;st.stop(s,slot,anim=>{const p=mk(slot,`${C}width:44px;height:44px;margin:-22px`,BUFX.pause);if(anim)A(p,[{transform:'scale(.3)',opacity:0},{transform:'scale(1.15)',opacity:1,offset:.6},{transform:'scale(1)',opacity:1}],260);cb&&cb()})},ms/SP);return()=>{dead=true;clearTimeout(t);if(s.iv)clearInterval(s.iv);slot.innerHTML=__tt('')}}};
})();

/* SKFX: skip ±seconds and hold-for-2x indicators. Stage = 844x390 landscape player, scaled to its box. */
(function(){
const Y='#FFFF00',ST=['#FF2020','#FFD500','#00D975','#00CFFF'],W=844,H=390;
let SP=1;
const A=(el,kf,o)=>{const a=el.animate(kf,typeof o==='number'?{duration:o,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'}:Object.assign({easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'},o));a.playbackRate=SP;return a};
const mk=(p,cls,css,html)=>{const e=document.createElement('div');if(cls)e.className=cls;if(css)e.style.cssText=css;if(html!=null)e.innerHTML=__tt(html);p.appendChild(e);return e};
const tmp=(p,css,kf,o)=>{const e=mk(p,'',`position:absolute;pointer-events:none;${css}`);const a=A(e,kf,o);a.onfinish=()=>e.remove();return e};
const R=(a,b)=>a+Math.random()*(b-a);
const chev=(sz,c,sw)=>`<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="${sw||3}" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4l8 8-8 8"/></svg>`;
const CSS=`
.skv{position:relative;overflow:hidden;background:#0b0a10;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;cursor:pointer}
.skv .sk-in{position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0}
.skv .scene{position:absolute;inset:0;background:radial-gradient(60% 80% at 30% 30%,#77705f 0,#4a4438 40%,#1d1a14 100%)}
.skv .scene:before{content:'';position:absolute;left:8%;right:8%;top:58%;height:22%;background:linear-gradient(#2a2722,#141210);border-radius:6px;opacity:.9}
.skv .scene:after{content:'';position:absolute;left:46%;top:22%;width:9%;height:40%;border-radius:40% 40% 10% 10%;background:linear-gradient(#20242c,#0f1116);box-shadow:-210px 30px 0 -6px #283040,200px 26px 0 -4px #5a3b44}
.skv .dust{position:absolute;width:4px;height:4px;border-radius:50%;background:#fff6;}
.skv .bar{position:absolute;left:24px;right:24px;bottom:22px;height:4px;background:#ffffff33;border-radius:2px}
.skv .bar b{position:absolute;left:0;top:0;bottom:0;background:${Y};border-radius:2px;transition:width .25s cubic-bezier(.2,.8,.2,1)}
.skv .bar i{position:absolute;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:${Y};transition:left .25s cubic-bezier(.2,.8,.2,1)}
.skv .tc{position:absolute;left:24px;bottom:36px;font:600 14px Inter,system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;font-variant-numeric:tabular-nums}
.skv .ov{position:absolute;inset:0;pointer-events:none}
.skv .num{font:800 34px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.skv .lbl{position:absolute;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%)}
`;
if(!document.getElementById('skfx-css')){const s=document.createElement('style');s.id='skfx-css';s.textContent=CSS;document.head.appendChild(s)}

/* ---------- shared particle helpers ---------- */
function pixels(ov,x,y,dir,n,spread){for(let i=0;i<n;i++){const s=R(4,11),c=[Y,'#fff',...ST][i%6];const dx=dir?dir*R(40,spread):R(-spread,spread),dy=R(-spread*.6,spread*.6);
 tmp(ov,`left:${x}px;top:${y}px;width:${s}px;height:${s}px;background:${c}`,[{transform:'translate(-50%,-50%)',opacity:1},{transform:`translate(${dx}px,${dy}px) scale(.3)`,opacity:0}],{duration:R(380,640),easing:'steps(6)'})}}
function ghosts(ov,el){const r=el.getBoundingClientRect(),o=ov.getBoundingClientRect(),k=o.width/W;['#FF2020','#00CFFF'].forEach((c,i)=>{const g=el.cloneNode(true);g.style.color=c;g.style.mixBlendMode='screen';g.style.opacity=.85;g.querySelectorAll('*').forEach(n=>{if(n.style){n.style.background=n.style.background?c:'';n.style.color=c}});g.style.filter=`drop-shadow(0 0 0 ${c})`;ov.appendChild(g);const a=A(g,[{transform:`${el.style.transform} translate(${i?-9:9}px,${i?3:-3}px)`,opacity:.9},{transform:`${el.style.transform} translate(${i?-3:3}px,0)`,opacity:.6,offset:.5},{transform:`${el.style.transform}`,opacity:0}],{duration:260,easing:'steps(4)'});a.onfinish=()=>g.remove()})}
function staticBand(ov,x,y,w,h){const c=document.createElement('canvas');c.width=w/3|0;c.height=h/3|0;c.style.cssText=`position:absolute;left:${x-w/2}px;top:${y-h/2}px;width:${w}px;height:${h}px;image-rendering:pixelated;mix-blend-mode:screen;pointer-events:none`;ov.appendChild(c);const g=c.getContext('2d');let f=0;const t=()=>{const d=g.createImageData(c.width,c.height);for(let i=0;i<d.data.length;i+=4){const v=Math.random()<.5?255:0;d.data[i]=d.data[i+1]=v;d.data[i+2]=Math.random()<.3?0:v;d.data[i+3]=Math.random()<.45?150:0}g.putImageData(d,0,0);if(++f<7/SP)setTimeout(t,40);else c.remove()};t()}
function streakLine(ov,x,y,dir,len,col,th,dur){tmp(ov,`left:${x}px;top:${y}px;width:${len}px;height:${th}px;border-radius:${th}px;background:linear-gradient(${dir>0?90:270}deg,transparent,${col});transform-origin:${dir>0?'100%':'0'} 50%`,[{transform:`translate(${dir>0?-len:0}px,-50%) scaleX(.1)`,opacity:0},{transform:`translate(${dir>0?-len:0}px,-50%) translateX(${dir*40}px) scaleX(1)`,opacity:1,offset:.35},{transform:`translate(${dir>0?-len:0}px,-50%) translateX(${dir*140}px) scaleX(.4)`,opacity:0}],{duration:dur||420,easing:'cubic-bezier(.2,.8,.2,1)'})}
const cx=d=>d>0?W*.78:W*.22,cy=H*.46;

/* ---------- SKIP styles: each {make(ov,dir)->el, hit(el,dir,total,first,ov), out(el,dir)} ---------- */
const SEEK={
 plain:{name:'Plain pill',desc:'The current pill, no motion',
  make(ov,d){return mk(ov,'lbl',`left:${cx(d)}px;top:${cy}px;height:44px;padding:0 20px;border-radius:22px;background:#13101Ee6;border:2px solid ${Y};color:${Y};font:800 18px Inter;gap:10px;white-space:nowrap;opacity:0`)},
  hit(e,d,t,first){e.innerHTML=__tt(d>0?`+${t} SECONDS <span>››</span>`:`<span>‹‹</span> −${t} SECONDS`);if(first)A(e,[{opacity:0},{opacity:1}],120)},
  out(e){return A(e,[{opacity:1},{opacity:0}],160)}},
 overload:{name:'Overload',desc:'Yellow block glitches, pixels blast out',
  make(ov,d){const e=mk(ov,'lbl',`left:${cx(d)}px;top:${cy}px;height:56px;padding:0 16px;border-radius:8px;background:${Y};color:#101010;gap:6px;opacity:0;flex-direction:${d>0?'row':'row-reverse'}`);return e},
  hit(e,d,t,first,ov){e.innerHTML=__tt(`<span class="num">${d>0?'+':'−'}${t}</span><span style="font:800 15px Inter;margin-top:10px">s</span><span style="display:flex;${d<0?'transform:scaleX(-1)':''}">${chev(26,'#101010',3.6)}${chev(26,'#101010',3.6).replace('<svg','<svg style="margin-left:-16px"')}</span>`);
   e.style.transform='translate(-50%,-50%)';A(e,[{opacity:1,transform:'translate(-50%,-50%) translateX(0) skewX(0)',clipPath:'inset(0)'},{opacity:1,transform:`translate(-50%,-50%) translateX(${d*14}px) skewX(${-d*14}deg)`,clipPath:'inset(30% 0 20% 0)',offset:.2},{opacity:1,transform:`translate(-50%,-50%) translateX(${-d*6}px)`,clipPath:'inset(0 0 55% 0)',offset:.4},{opacity:1,transform:'translate(-50%,-50%) scale(1.12)',clipPath:'inset(0)',offset:.6},{opacity:1,transform:'translate(-50%,-50%)',clipPath:'inset(0)'}],{duration:300,easing:'steps(5)'});
   ghosts(ov,e);pixels(ov,cx(d)+d*60,cy,d,22,180);staticBand(ov,cx(d),cy,200,80);if(first)tmp(ov,`left:0;top:0;width:${W/2}px;height:${H}px;${d>0?`left:${W/2}px;`:''}background:#fff`,[{opacity:.18},{opacity:0}],{duration:200,easing:'steps(3)'})},
  out(e,d){return A(e,[{opacity:1,transform:'translate(-50%,-50%)',clipPath:'inset(0)'},{opacity:1,transform:`translate(-50%,-50%) translateX(${d*20}px) scaleY(.15)`,clipPath:'inset(40% 0 40% 0)',offset:.6},{opacity:0,transform:`translate(-50%,-50%) translateX(${d*60}px) scale(1.6,.04)`,clipPath:'inset(48% 0)'}],{duration:220,easing:'steps(4)'})}},
 chevrons:{name:'Chevron rush',desc:'Three chevrons fire off as streaks',
  make(ov,d){const e=mk(ov,'lbl',`left:${cx(d)}px;top:${cy}px;flex-direction:column;gap:6px;opacity:0`);e.innerHTML=__tt(`<div class="cv" style="display:flex;${d<0?'transform:scaleX(-1)':''}">${[0,1,2].map(i=>`<span style="display:block;margin-left:${i?-22:0}px;opacity:.25">${chev(48,Y,3.4)}</span>`).join('')}</div><div class="num" style="color:#fff;text-shadow:0 2px 8px #000a"></div>`);return e},
  hit(e,d,t,first,ov){if(first)A(e,[{opacity:0,transform:`translate(-50%,-50%) translateX(${-d*30}px)`},{opacity:1,transform:'translate(-50%,-50%)'}],180);
   const n=e.querySelector('.num');n.textContent=`${d>0?'+':'−'}${t}s`;A(n,[{transform:'scale(1.45)',color:Y},{transform:'scale(1)',color:'#fff'}],320);
   const cs=[...e.querySelectorAll('.cv span')];cs.forEach((c,i)=>{const a=A(c,[{opacity:.25,transform:'translateX(0)'},{opacity:1,transform:'translateX(0)',offset:.3},{opacity:1,transform:`translateX(${i===2?26:6}px)`,offset:.55},{opacity:.25,transform:'translateX(0)'}],{duration:420,delay:i*60/SP,fill:'none'})});
   for(let i=0;i<5;i++)setTimeout(()=>streakLine(ov,cx(d)+d*R(40,70),cy-22+R(-26,26),d,R(90,170),i%2?'#fff':Y,R(2,4)),(90+i*30)/SP)},
  out(e,d){return A(e,[{opacity:1,transform:'translate(-50%,-50%)'},{opacity:0,transform:`translate(-50%,-50%) translateX(${d*60}px) scaleX(1.3)`}],220)}},
 edge:{name:'Edge streaks',desc:'The header stripes slice in from the edge',
  make(ov,d){const e=mk(ov,'',`position:absolute;top:0;bottom:0;${d>0?'right':'left'}:0;width:340px;opacity:0`);
   e.innerHTML=__tt(ST.map((c,i)=>`<i style="position:absolute;top:-10px;bottom:-10px;width:18px;${d>0?'right':'left'}:${139+i*22}px;background:${c};border:2px solid #101010;transform:skewX(-32.6deg) translateX(${d*400}px)"></i>`).join('')+`<b style="position:absolute;top:50%;${d>0?'right':'left'}:236px;transform:translateY(-50%);background:#101010;color:${Y};padding:8px 12px;border-radius:6px" class="num"></b>`);return e},
  hit(e,d,t,first){e.style.opacity=1;const b=e.querySelector('b');b.textContent=`${d>0?'+':'−'}${t}s`;A(b,[{transform:`translateY(-50%) translateX(${d*16}px) scale(1.15)`},{transform:'translateY(-50%)'}],260);
   [...e.querySelectorAll('i')].forEach((s,i)=>{const r=(3-i)*.55+1;A(s,[{transform:`skewX(-32.6deg) translateX(${first?d*260:d*24}px)`,filter:'brightness(2.2)'},{transform:'skewX(-32.6deg) translateX(0)',filter:'brightness(1)'}],{duration:280,delay:(first?i:3-i)*35/SP})})},
  out(e,d){[...e.querySelectorAll('i')].forEach((s,i)=>A(s,[{transform:'skewX(-32.6deg) translateX(0)'},{transform:`skewX(-32.6deg) translateX(${d*300}px)`}],{duration:240,delay:i*30/SP,easing:'cubic-bezier(.5,0,.8,.4)'}));return A(e.querySelector('b'),[{opacity:1},{opacity:0}],{duration:200,delay:60/SP})}},
 dial:{name:'Spin dial',desc:'A skip dial spins a full turn per tap',
  make(ov,d){const e=mk(ov,'lbl',`left:${cx(d)}px;top:${cy}px;width:124px;height:124px;opacity:0`);
   e.innerHTML=__tt(`<svg class="rg" width="124" height="124" viewBox="0 0 96 96" style="position:absolute;inset:0;overflow:visible;${d<0?'transform:scaleX(-1)':''}"><path d="M80 48a32 32 0 1 1-9.4-22.6" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M74 12v16H58" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg><div class="num" style="position:relative;color:#fff;font-size:34px;text-shadow:0 1px 6px #000"></div>`);return e},
  hit(e,d,t,first,ov){if(first)A(e,[{opacity:0,transform:'translate(-50%,-50%) scale(.6)'},{opacity:1,transform:'translate(-50%,-50%)'}],200);
   const n=e.querySelector('.num');n.textContent=t;A(n,[{transform:`translateY(${-d*20}px)`,opacity:0,color:Y},{transform:'none',opacity:1,color:'#fff'}],260);
   const g=e.querySelector('.rg');const base=d<0?'scaleX(-1) ':'';A(g,[{transform:base+'rotate(0)'},{transform:base+'rotate(360deg)'}],{duration:420,fill:'none'});
   for(let i=1;i<=3;i++){const c=g.cloneNode(true);c.querySelectorAll('path').forEach(p=>p.setAttribute('stroke',Y));e.insertBefore(c,g);const a=A(c,[{transform:base+'rotate(0)',opacity:.7/i},{transform:base+`rotate(${360-i*26}deg)`,opacity:0}],{duration:420+i*40});a.onfinish=()=>c.remove()}
   for(let i=0;i<10;i++){const an=R(0,6.28);tmp(ov,`left:${cx(d)}px;top:${cy}px;width:6px;height:6px;border-radius:50%;background:${i%2?Y:'#fff'}`,[{transform:`translate(-50%,-50%) translate(${Math.cos(an)*44}px,${Math.sin(an)*44}px)`,opacity:1},{transform:`translate(-50%,-50%) translate(${Math.cos(an)*R(80,120)}px,${Math.sin(an)*R(80,120)}px) scale(.2)`,opacity:0}],{duration:R(380,560)})}},
  out(e){return A(e,[{opacity:1,transform:'translate(-50%,-50%)'},{opacity:0,transform:'translate(-50%,-50%) scale(.5) rotate(90deg)'}],200)}},
 hyper:{name:'Hyperspace',desc:'Stars streak past, half the screen flashes',
  make(ov,d){const e=mk(ov,'lbl',`left:${cx(d)}px;top:${cy}px;opacity:0`);e.innerHTML=__tt(`<div class="num" style="color:#fff;font-size:44px;text-shadow:0 0 18px ${Y}"></div>`);return e},
  hit(e,d,t,first,ov){e.style.opacity=1;const n=e.querySelector('.num');n.textContent=`${d>0?'+':'−'}${t}`;A(n,[{transform:`translateX(${-d*40}px) scaleX(1.8)`,filter:'blur(6px)'},{transform:'none',filter:'blur(0)'}],300);
   tmp(ov,`top:0;height:${H}px;width:${W/2}px;left:${d>0?W/2:0}px;background:radial-gradient(70% 90% at ${d>0?'35%':'65%'} 50%,#fffde0,#fff0 70%)`,[{opacity:.55},{opacity:0}],260);
   for(let i=0;i<22;i++){const y=R(20,H-40),x=d>0?R(W*.5,W*.9):R(W*.1,W*.5);setTimeout(()=>streakLine(ov,x,y,d,R(60,220),i%4?'#fff':Y,R(1.5,3.5),R(300,520)),R(0,140)/SP)}},
  out(e,d){return A(e,[{opacity:1,transform:'translate(-50%,-50%)',filter:'blur(0)'},{opacity:0,transform:`translate(-50%,-50%) translateX(${d*80}px) scaleX(2)`,filter:'blur(8px)'}],220)}}
};

/* ---------- 2x HOLD styles: {on(ov)->state, off(state)} ---------- */
const badge=(ov,html,css)=>mk(ov,'lbl',`left:${W/2}px;top:34px;${css}`,html);
const SPEED={
 plain:{name:'Plain pill',desc:'The current 2× pill, no motion',
  on(ov){const b=badge(ov,`2× <span style="margin-left:6px">››</span>`,`height:36px;padding:0 16px;border-radius:18px;background:#13101Ee6;border:2px solid ${Y};color:${Y};font:800 16px Inter`);A(b,[{opacity:0},{opacity:1}],120);return{b}},
  off(s){A(s.b,[{opacity:1},{opacity:0}],140).onfinish=()=>s.b.remove()}},
 overload:{name:'Overload',desc:'Glitches in, ›› keeps racing, micro-glitches',
  on(ov){const b=badge(ov,`<span class="num" style="font-size:22px">2×</span><span class="ch" style="display:flex;margin-left:6px">${[0,1,2].map(i=>`<span style="display:block;margin-left:${i?-12:0}px">${chev(20,'#101010',4)}</span>`).join('')}</span>`,`height:40px;padding:0 12px 0 14px;border-radius:7px;background:${Y};color:#101010`);
   A(b,[{opacity:0,transform:'translate(-50%,-50%) scale(1.8,.1)',clipPath:'inset(45% 0)'},{opacity:1,transform:'translate(-50%,-50%) translateX(12px) skewX(-18deg)',clipPath:'inset(20% 0 30% 0)',offset:.4},{opacity:1,transform:'translate(-50%,-50%)',clipPath:'inset(0)'}],{duration:240,easing:'steps(4)'});
   ghosts(ov,b);pixels(ov,W/2,34,0,20,120);staticBand(ov,W/2,34,180,50);
   [...b.querySelectorAll('.ch span')].forEach((c,i)=>{const a=c.animate([{opacity:.25},{opacity:1,offset:.3},{opacity:.25}],{duration:540,delay:i*120,iterations:Infinity});a.playbackRate=SP});
   const iv=setInterval(()=>{A(b,[{transform:'translate(-50%,-50%) translateX(5px)',clipPath:'inset(0 0 50% 0)'},{transform:'translate(-50%,-50%)',clipPath:'inset(0)'}],{duration:90,easing:'steps(2)'});pixels(ov,W/2+50,34,1,5,70)},900/SP);return{b,iv,ov}},
  off(s){clearInterval(s.iv);A(s.b,[{opacity:1,transform:'translate(-50%,-50%)'},{opacity:0,transform:'translate(-50%,-50%) scale(1.6,.05)'}],{duration:180,easing:'steps(3)'}).onfinish=()=>s.b.remove();pixels(s.ov,W/2,34,0,10,90)}},
 lines:{name:'Speed lines',desc:'Thin lines race along the edges while held',
  on(ov){const b=badge(ov,`2<span style="color:${Y}">×</span>`,`font:800 26px Inter;color:#fff;text-shadow:0 1px 6px #000`);A(b,[{opacity:0,transform:'translate(-50%,-50%) translateX(-30px)'},{opacity:1,transform:'translate(-50%,-50%)'}],200);
   const iv=setInterval(()=>{for(let k=0;k<2;k++){const top=Math.random()<.5,y=top?R(6,70):R(H-90,H-50);streakLine(ov,R(-40,W*.8),y,1,R(80,240),Math.random()<.4?Y:'#ffffffcc',R(1,2.5),R(380,600))}},55/SP);return{b,iv}},
  off(s){clearInterval(s.iv);A(s.b,[{opacity:1,transform:'translate(-50%,-50%)'},{opacity:0,transform:'translate(-50%,-50%) translateX(30px)'}],160).onfinish=()=>s.b.remove()}},
 hyper:{name:'Hyperspace',desc:'Stars pour from the edges, flash on release',
  on(ov){const v=mk(ov,'',`position:absolute;inset:0;background:radial-gradient(75% 85% at 50% 50%,transparent 55%,#000a 100%);opacity:0`);A(v,[{opacity:0},{opacity:1}],240);
   const b=badge(ov,`<span class="num" style="font-size:22px;color:#fff">2×</span>`,`height:38px;padding:0 14px;border-radius:19px;background:#08080899;box-shadow:0 0 0 1.5px #fff3,0 0 22px ${Y}55`);A(b,[{opacity:0,transform:'translate(-50%,-50%) scale(1.6)',filter:'blur(6px)'},{opacity:1,transform:'translate(-50%,-50%)',filter:'blur(0)'}],240);
   tmp(ov,`inset:0;background:#fff`,[{opacity:.35},{opacity:0}],180);
   const iv=setInterval(()=>{for(let k=0;k<3;k++){const an=R(0,6.283),r0=R(150,200),len=R(40,130),x=W/2+Math.cos(an)*r0*2.1,y=H/2+Math.sin(an)*r0;
    tmp(ov,`left:${x}px;top:${y}px;width:${len}px;height:${R(1.5,3)}px;border-radius:2px;background:linear-gradient(90deg,transparent,${Math.random()<.3?Y:'#fff'});transform-origin:0 50%`,[{transform:`rotate(${an}rad) translateX(0) scaleX(.2)`,opacity:0},{transform:`rotate(${an}rad) translateX(${len*.6}px) scaleX(1)`,opacity:1,offset:.4},{transform:`rotate(${an}rad) translateX(${len*2.6}px) scaleX(1.4)`,opacity:0}],{duration:R(360,560),easing:'cubic-bezier(.4,0,.9,.6)'})}},45/SP);return{b,v,iv,ov}},
  off(s){clearInterval(s.iv);tmp(s.ov,`left:${W/2}px;top:${H/2}px;width:40px;height:40px;margin:-20px;border-radius:50%;background:#fff;box-shadow:0 0 60px #fff`,[{transform:'scale(14)',opacity:.4},{transform:'scale(0)',opacity:0}],{duration:240,easing:'cubic-bezier(.6,0,.9,.5)'});
   A(s.v,[{opacity:1},{opacity:0}],200).onfinish=()=>s.v.remove();A(s.b,[{opacity:1,transform:'translate(-50%,-50%)'},{opacity:0,transform:'translate(-50%,-50%) scale(.4)'}],180).onfinish=()=>s.b.remove()}},
 ribbon:{name:'Streak ribbon',desc:'The header stripes run along the top edge',
  on(ov){const r=mk(ov,'',`position:absolute;left:0;right:0;top:0;height:10px;background:repeating-linear-gradient(57.4deg,${ST.map((c,i)=>`${c} ${i*18}px ${(i+1)*18}px`).join(',')});background-size:${72/Math.sin(57.4*Math.PI/180)}px 10px;transform-origin:0 0`);
   A(r,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:260});const mv=r.animate([{backgroundPosition:'0 0'},{backgroundPosition:`${72/Math.sin(57.4*Math.PI/180)}px 0`}],{duration:260,iterations:Infinity});mv.playbackRate=SP;
   const b=badge(ov,`<span class="num" style="font-size:20px;color:${Y}">2×</span>`,`top:30px;height:34px;padding:0 12px;border-radius:0 0 6px 6px;background:#101010;transform-origin:50% 0`);A(b,[{transform:'translate(-50%,-50%) translateY(-40px)'},{transform:'translate(-50%,-50%)'}],{duration:260,delay:80/SP});return{r,b,mv}},
  off(s){s.r.style.transformOrigin='100% 0';A(s.r,[{transform:'scaleX(1)'},{transform:'scaleX(0)'}],220).onfinish=()=>s.r.remove();A(s.b,[{transform:'translate(-50%,-50%)'},{transform:'translate(-50%,-50%) translateY(-50px)'}],180).onfinish=()=>s.b.remove()}},
 ff:{name:'Fast-forward',desc:'A ▶▶ glyph ripples with trailing ghosts',
  on(ov){const tri=c=>`<svg width="22" height="24" viewBox="0 0 22 24"><path d="M2 2l18 10L2 22z" fill="${c}"/></svg>`;const b=badge(ov,`<span class="tr" style="display:flex">${[0,1].map(()=>`<span style="display:block;margin-right:-4px">${tri('#fff')}</span>`).join('')}</span><span class="num" style="font-size:22px;color:${Y};margin-left:12px">2×</span>`,`filter:drop-shadow(0 1px 4px #000c)`);
   A(b,[{opacity:0,transform:'translate(-50%,-50%) translateX(-24px)'},{opacity:1,transform:'translate(-50%,-50%)'}],200);
   const ts=[...b.querySelectorAll('.tr>span')];ts.forEach((t,i)=>{const a=t.animate([{transform:'translateX(0)',opacity:.45},{transform:'translateX(4px)',opacity:1,offset:.35},{transform:'translateX(0)',opacity:.45}],{duration:520,delay:i*130,iterations:Infinity});a.playbackRate=SP});
   const iv=setInterval(()=>{tmp(ov,`left:${W/2-34}px;top:34px;width:44px;height:24px;margin-top:-12px;background:linear-gradient(90deg,transparent,${Y}88);clip-path:polygon(0 0,45% 50%,0 100%,50% 100%,95% 50%,50% 0)`,[{transform:'translateX(0)',opacity:.8},{transform:'translateX(-60px)',opacity:0}],{duration:420})},260/SP);return{b,iv}},
  off(s){clearInterval(s.iv);A(s.b,[{opacity:1,transform:'translate(-50%,-50%)'},{opacity:0,transform:'translate(-50%,-50%) translateX(40px)'}],160).onfinish=()=>s.b.remove()}}
};

/* ---------- SPONSOR skip: countdown (3 s, × cancels) -> skip -> result (Undo) ---------- */
const xBtn=c=>`<span class="sbx" style="pointer-events:auto;cursor:pointer;width:30px;height:30px;margin-right:-6px;display:flex;align-items:center;justify-content:center;border-radius:50%"><svg width="14" height="14" viewBox="0 0 14 14"><path d="M2 2l10 10M12 2L2 12" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/></svg></span>`;
const undo=c=>`<span class="sbu" style="pointer-events:auto;cursor:pointer;font:800 14px Inter;color:${c};margin-left:14px;letter-spacing:.03em">UNDO</span>`;
const SBX=W-28,SBY=H-74; /* bottom-right, just above the timeline */
const chipAt=(ov,css,html)=>{const e=mk(ov,'sbc',`position:absolute;right:${W-SBX}px;top:${SBY}px;transform:translateY(-50%);display:flex;align-items:center;white-space:nowrap;pointer-events:auto;${css}`,html);return e};
const fmtS=s=>`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
function starRush(ov,n,col){tmp(ov,`inset:0;background:#fff`,[{opacity:.45},{opacity:0}],{duration:260});for(let i=0;i<n;i++)setTimeout(()=>streakLine(ov,R(0,W*1.1),R(10,H-50),1,R(120,340),i%4?'#fff':(col||Y),R(1.5,4),R(320,560)),R(0,200)/SP)}
const SPON={
 plain:{name:'Plain pill',desc:'Today\'s pills, moved down',
  make(ov){return chipAt(ov,`height:40px;padding:0 14px 0 18px;border-radius:20px;background:#2a2a2ae6;border:1px solid #fff6;color:#fff;font:600 15px Inter;gap:10px`)},
  tick(e,n){e.innerHTML=__tt(`Skipping sponsor in ${n}`+xBtn('#fff'))},
  skip(){},
  result(e,s){e.style.cssText+=`;background:#13101Ee6;border:2px solid ${Y};color:${Y};font:800 15px Inter`;e.innerHTML=__tt(`+${s} SECONDS ››`+undo(Y))},
  out(e){return A(e,[{opacity:1},{opacity:0}],180)}},
 hyper:{name:'Hyperspace',desc:'Countdown drains, then a jump to lightspeed',
  make(ov){const e=chipAt(ov,`height:44px;padding:0 14px 0 16px;border-radius:22px;background:#080808cc;box-shadow:0 0 0 1.5px #fff3,0 0 24px ${Y}40;color:#fff;font:700 15px Inter;gap:8px;overflow:hidden`);A(e,[{opacity:0,transform:'translateY(-50%) translateX(40px)',filter:'blur(6px)'},{opacity:1,transform:'translateY(-50%)',filter:'blur(0)'}],260);return e},
  tick(e,n,first){if(first){e.innerHTML=__tt(`<span style="width:8px;height:8px;border-radius:50%;background:#00D975;box-shadow:0 0 8px #00D975"></span>Sponsor<span style="color:#9a96aa;font-weight:500">skipping in</span><b class="n" style="color:${Y};font:800 17px Inter;min-width:12px">${n}</b>${xBtn('#fff')}<i class="dr" style="position:absolute;left:0;bottom:0;height:3px;width:100%;background:${Y};transform-origin:0 0"></i>`);A(e.querySelector('.dr'),[{transform:'scaleX(1)'},{transform:'scaleX(0)'}],{duration:3000,easing:'linear'})}
   else{const b=e.querySelector('.n');b.textContent=n;A(b,[{transform:'scale(1.6)',filter:'blur(3px)'},{transform:'none',filter:'blur(0)'}],240)}},
  skip(e,ov){starRush(ov,46);A(e,[{transform:'translateY(-50%) scaleX(1.25)',filter:'blur(5px)'},{transform:'translateY(-50%)',filter:'blur(0)'}],320)},
  result(e,s){e.innerHTML=__tt(`<span style="color:${Y};font-weight:800">Sponsor skipped</span><span style="color:#9a96aa;font-weight:500;margin-left:6px">${fmtS(s)}</span>`+undo('#fff'))},
  out(e){return A(e,[{opacity:1,transform:'translateY(-50%)',filter:'blur(0)'},{opacity:0,transform:'translateY(-50%) translateX(80px) scaleX(1.6)',filter:'blur(8px)'}],240)}},
 ring:{name:'Countdown ring',desc:'A ring ticks down, then bursts into stardust',
  make(ov){const e=chipAt(ov,`height:48px;padding:0 12px 0 8px;border-radius:24px;background:#13101Ee6;color:#fff;font:700 15px Inter;gap:10px`);A(e,[{opacity:0,transform:'translateY(-50%) scale(.6)'},{opacity:1,transform:'translateY(-50%)'}],220);return e},
  tick(e,n,first){if(first){e.innerHTML=__tt(`<span class="rg" style="position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center"><svg width="34" height="34" viewBox="0 0 34 34" style="position:absolute;inset:0;transform:rotate(-90deg)"><circle cx="17" cy="17" r="14.5" fill="none" stroke="#ffffff22" stroke-width="3"/><circle class="arc" cx="17" cy="17" r="14.5" fill="none" stroke="${Y}" stroke-width="3" stroke-linecap="round" stroke-dasharray="91.1" stroke-dashoffset="0"/></svg><b class="n" style="font:800 15px Inter;color:${Y}">${n}</b></span>Sponsor${xBtn('#fff')}`);A(e.querySelector('.arc'),[{strokeDashoffset:0},{strokeDashoffset:91.1}],{duration:3000,easing:'linear'})}
   else{const b=e.querySelector('.n');b.textContent=n;A(b,[{transform:'translateY(-10px)',opacity:0},{transform:'none',opacity:1}],200)}},
  skip(e,ov){const r=e.getBoundingClientRect(),o=ov.getBoundingClientRect(),k=o.width/W,x=(r.left-o.left)/k+25,y=SBY;
   tmp(ov,`left:${x}px;top:${y}px;width:36px;height:36px;margin:-18px;border-radius:50%;border:3px solid ${Y}`,[{transform:'scale(1)',opacity:1},{transform:'scale(5)',opacity:0}],420);
   for(let i=0;i<26;i++){const an=R(0,6.283),d=R(40,130);tmp(ov,`left:${x}px;top:${y}px;width:${R(3,7)}px;height:${R(3,7)}px;border-radius:50%;background:${[Y,'#fff','#00D975'][i%3]}`,[{transform:'translate(-50%,-50%)',opacity:1},{transform:`translate(${Math.cos(an)*d}px,${Math.sin(an)*d}px) scale(.2)`,opacity:0}],{duration:R(420,700)})}},
  result(e,s){e.innerHTML=__tt(`<svg width="22" height="18" viewBox="0 0 22 18" style="margin-left:8px"><path d="M2 9l6 6L20 3" fill="none" stroke="${Y}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>Skipped ${fmtS(s)}`+undo(Y));A(e,[{transform:'translateY(-50%) scale(1.12)'},{transform:'translateY(-50%)'}],220)},
  out(e){return A(e,[{opacity:1,transform:'translateY(-50%)'},{opacity:0,transform:'translateY(-50%) scale(.7)'}],180)}},
 timeline:{name:'Timeline warp',desc:'Playhead warps across the sponsor bar',
  make(ov){const e=chipAt(ov,`height:38px;padding:0 10px 0 14px;border-radius:10px;background:#00D975;color:#06140c;font:800 14px Inter;gap:8px;letter-spacing:.02em`);A(e,[{opacity:0,transform:'translateY(-50%) translateY(20px)'},{opacity:1,transform:'translateY(-50%)'}],220);return e},
  tick(e,n){e.innerHTML=__tt(`SPONSOR · ${n}`+xBtn('#06140c'));A(e,[{transform:'translateY(-50%) scale(1.06)'},{transform:'translateY(-50%)'}],160)},
  skip(e,ov,c){const x0=c.bx(c.p0),x1=c.bx(c.p1),y=H-20;tmp(ov,`left:${x0}px;top:${y-3}px;width:${x1-x0}px;height:6px;background:linear-gradient(90deg,transparent,${Y},#fff);transform-origin:0 50%;box-shadow:0 0 12px ${Y}`,[{transform:'scaleX(0)',opacity:1},{transform:'scaleX(1)',opacity:1,offset:.5},{transform:'scaleX(1) scaleY(.2)',opacity:0}],{duration:420});
   for(let i=0;i<14;i++)setTimeout(()=>streakLine(ov,R(x0,x1),y+R(-14,10),1,R(30,90),i%2?'#fff':Y,2,380),R(0,160)/SP);
   tmp(ov,`left:${x1}px;top:${y}px;width:22px;height:22px;margin:-11px;border-radius:50%;background:#fff;box-shadow:0 0 18px ${Y}`,[{transform:'scale(.3)',opacity:0},{transform:'scale(1.4)',opacity:1,offset:.6},{transform:'scale(2.2)',opacity:0}],{duration:420,delay:180/SP})},
  result(e,s){e.style.background=Y;e.style.color='#101010';e.innerHTML=__tt(`SKIPPED ${fmtS(s)}`+undo('#101010'))},
  out(e){return A(e,[{opacity:1,transform:'translateY(-50%)'},{opacity:0,transform:'translateY(-50%) translateY(20px)'}],180)}},
 overload:{name:'Overload',desc:'Glitchy yellow block, the picture tears on skip',
  make(ov){const e=chipAt(ov,`height:44px;padding:0 10px 0 14px;border-radius:7px;background:${Y};color:#101010;font:800 14px Inter;gap:10px;letter-spacing:.04em`);A(e,[{opacity:0,clipPath:'inset(45% 0)'},{opacity:1,clipPath:'inset(15% 0 40% 0)',offset:.5},{opacity:1,clipPath:'inset(0)'}],{duration:220,easing:'steps(4)'});return e},
  tick(e,n,first,ov){e.innerHTML=__tt(`SPONSOR<span class="num" style="font-size:24px">${n}</span>`+xBtn('#101010'));if(!first){A(e,[{transform:'translateY(-50%) translateX(6px) skewX(-12deg)',clipPath:'inset(0 0 50% 0)'},{transform:'translateY(-50%)',clipPath:'inset(0)'}],{duration:120,easing:'steps(2)'});pixels(ov,SBX-40,SBY,1,8,60)}},
  skip(e,ov){const ins=ov.parentNode;for(let i=0;i<7;i++){const y=R(0,H-60),h=R(14,50);tmp(ov,`left:0;top:${y}px;width:${W}px;height:${h}px;background:${['#FF2020','#00CFFF','#fff',Y][i%4]};mix-blend-mode:${i%2?'screen':'difference'}`,[{transform:`translateX(${R(-80,80)}px)`,opacity:.7},{transform:`translateX(${R(-160,160)}px)`,opacity:0}],{duration:R(200,360),easing:'steps(4)'})}
   staticBand(ov,W/2,H/2-30,W,H-60);pixels(ov,SBX-60,SBY,0,26,200);const sc=ins.querySelector('.scene');A(sc,[{transform:'translateX(14px)',filter:'hue-rotate(90deg) saturate(3)'},{transform:'translateX(-10px)',filter:'hue-rotate(-60deg)'},{transform:'none',filter:'none'}],{duration:300,easing:'steps(4)',fill:'none'})},
  result(e,s){e.innerHTML=__tt(`SKIPPED<span class="num" style="font-size:20px">${fmtS(s)}</span>`+undo('#101010'))},
  out(e){return A(e,[{opacity:1,transform:'translateY(-50%)',clipPath:'inset(0)'},{opacity:0,transform:'translateY(-50%) translateX(30px) scaleY(.1)',clipPath:'inset(45% 0)'}],{duration:200,easing:'steps(3)'})}},
 tab:{name:'Streak tab',desc:'Stripes light up as it counts down',
  make(ov){const e=chipAt(ov,`right:0;height:46px;padding:0 18px 0 0;border-radius:10px 0 0 10px;background:#13101E;color:#fff;font:700 15px Inter;gap:12px;overflow:hidden`);A(e,[{transform:'translateY(-50%) translateX(100%)'},{transform:'translateY(-50%)'}],260);return e},
  tick(e,n,first){if(first)e.innerHTML=__tt(`<span class="sts" style="display:flex;height:100%;margin-left:-8px">${ST.map(c=>`<i style="display:block;width:12px;height:100%;background:${c};transform:skewX(-32.6deg);margin-right:3px;opacity:.18"></i>`).join('')}</span><span>Sponsor in <b class="n" style="color:${Y}">${n}</b></span>${xBtn('#fff')}`);else e.querySelector('.n').textContent=n;
   const is=e.querySelectorAll('.sts i');is[3-n]&&A(is[3-n],[{opacity:.18,filter:'brightness(2.5)'},{opacity:1,filter:'brightness(1)'}],260)},
  skip(e,ov){const is=e.querySelectorAll('.sts i');A(is[3],[{opacity:.18},{opacity:1}],120);
   ST.forEach((c,i)=>tmp(ov,`top:-20px;bottom:-20px;width:46px;left:${W}px;background:${c};border:2px solid #101010;transform-origin:50% 50%`,[{transform:'skewX(-32.6deg) translateX(0)'},{transform:`skewX(-32.6deg) translateX(${-W-260}px)`}],{duration:420,delay:i*45/SP,easing:'cubic-bezier(.5,0,.6,1)'}))},
  result(e,s){e.querySelector('span:nth-child(2)').innerHTML=__tt(`Skipped <b style="color:${Y}">${fmtS(s)}</b>`);const x=e.querySelector('.sbx');x&&x.remove();e.insertAdjacentHTML('beforeend',__tt(undo(Y)))},
  out(e){return A(e,[{transform:'translateY(-50%)'},{transform:'translateY(-50%) translateX(105%)'}],220)}}
};

/* ---------- player stage with tap/double-tap/hold logic ---------- */
function mount(box,cfg){box.classList.add('skv');box.innerHTML=__tt('');const inn=mk(box,'sk-in');const sc=mk(inn,'scene');
 const dust=[];for(let i=0;i<14;i++){const d=mk(sc,'dust',`left:${R(0,W)}px;top:${R(0,H*.7)}px`);const a=d.animate([{transform:'translate(0,0)'},{transform:`translate(${R(120,260)}px,${R(-30,30)}px)`}],{duration:R(5000,9000),iterations:Infinity,direction:'alternate'});dust.push(a)}
 const bar=mk(inn,'bar','','<b></b><i></i>'),tc=mk(inn,'tc');const ov=mk(inn,'ov');
 let pos=1733,dur=2567,rate=1;const fmt=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
 const draw=()=>{const p=pos/dur*100;bar.querySelector('b').style.width=p+'%';bar.querySelector('i').style.left=p+'%';tc.textContent=`${fmt(pos)} / ${fmt(dur)}`};draw();
 const tick=setInterval(()=>{pos=Math.min(dur,pos+.25*rate);draw()},250);
 const fit=()=>{const k=box.clientWidth/W;inn.style.transform=`scale(${k})`;box.style.height=H*k+'px'};fit();const ro=new ResizeObserver(fit);ro.observe(box);
 let cur=null;// {dir,total,el,timer}
 function seek(d){const st=SEEK[cfg.seek]||SEEK.plain;if(cur&&cur.dir!==d){const o=cur;clearTimeout(o.timer);st0(o)}
  let first=false;if(!cur){first=true;cur={dir:d,total:0,el:st.make(ov,d),st}}
  cur.total+=10;pos=Math.max(0,Math.min(dur,pos+d*10));draw();cur.st.hit(cur.el,d,cur.total,first,ov);clearTimeout(cur.timer);const me=cur;cur.timer=setTimeout(()=>{st0(me)},900/SP)}
 function st0(o){if(cur===o)cur=null;const a=o.st.out(o.el,o.dir);const rm=()=>o.el.remove();if(a)a.onfinish=rm;else setTimeout(rm,300)}
 let hs=null;function holdStart(){if(hs)return;rate=2;dust.forEach(a=>a.playbackRate=4);hs={st:SPEED[cfg.spd]||SPEED.plain};hs.s=hs.st.on(ov)}
 function holdEnd(){if(!hs)return;rate=1;dust.forEach(a=>a.playbackRate=1);hs.st.off(hs.s);hs=null}
 let spx=null,dTok=0,hTok=0,ht=null,held=false,lastTap=0,lastSide=0;
 box.addEventListener('pointerdown',e=>{e.stopPropagation();held=false;ht=setTimeout(()=>{held=true;holdStart()},380)});
 const up=e=>{clearTimeout(ht);if(held){holdEnd();held=false;return}if(e.type!=='pointerup')return;const r=box.getBoundingClientRect(),side=(e.clientX-r.left)<r.width/2?-1:1,now=performance.now();
  if(cur&&cur.dir===side){seek(side)}else if(now-lastTap<320&&lastSide===side){seek(side);lastTap=0}else{lastTap=now;lastSide=side}};
 box.addEventListener('pointerup',up);box.addEventListener('pointerleave',up);box.addEventListener('pointercancel',up);box.addEventListener('click',e=>e.stopPropagation());
 return{seek,holdStart,holdEnd,set(k,v){if(k==='seek'&&cur){clearTimeout(cur.timer);cur.el.remove();cur=null}if(k==='spd')holdEnd();cfg[k]=v},destroy(){clearInterval(tick);ro.disconnect();holdEnd();box.innerHTML=__tt('')},
  demoSeek(){const tk=++dTok;const s=v=>new Promise(r=>setTimeout(r,v/SP));const go=d=>{if(tk===dTok)seek(d)};(async()=>{go(1);await s(180);go(1);await s(260);go(1);await s(1500);go(-1);await s(220);go(-1)})()},
  sponsor(){if(spx)spx.kill();const st=SPON[cfg.sb]||SPON.plain;const SEG=64,p0=(pos+3)/dur,p1=(pos+3+SEG)/dur,bx=p=>24+p*(W-48);
   const seg=mk(bar,'',`position:absolute;top:0;bottom:0;left:${p0*100}%;width:${(p1-p0)*100}%;background:#00D975;border-radius:2px`);
   const e=st.make(ov);let n=3,cancelled=false;const me=spx={kill(){cancelled=true;clearTimeout(me.t);spx=null;e.remove();seg.remove()}};const end=()=>{if(spx===me)spx=null;const a=st.out(e);(a||{}).onfinish=()=>e.remove();if(!a)e.remove();A(seg,[{opacity:1},{opacity:0}],300).onfinish=()=>seg.remove()};
   e.addEventListener('pointerdown',ev=>{ev.stopPropagation();const t=ev.target.closest('.sbx,.sbu');if(!t)return;if(t.classList.contains('sbx')){cancelled=true;clearTimeout(me.t);end()}else{pos=Math.max(0,pos-SEG);draw();clearTimeout(me.t);end()}});
   e.addEventListener('pointerup',ev=>ev.stopPropagation());
   st.tick(e,n,true,ov);const step=()=>{if(cancelled)return;n--;if(n>0){st.tick(e,n,false,ov);me.t=setTimeout(step,1000/SP)}else{pos=Math.min(dur,pos+SEG);draw();st.skip(e,ov,{p0,p1,bx});me.t=setTimeout(()=>{st.result(e,SEG);me.t=setTimeout(end,2600/SP)},(st===SPON.plain?0:300)/SP)}};me.t=setTimeout(step,1000/SP)},
  demoHold(ms){const tk=++hTok;holdEnd();holdStart();setTimeout(()=>{if(tk===hTok)holdEnd()},(ms||1800)/SP)}}}
window.SKFX={SEEK,SPEED,SPON,mount,setSpeed(v){SP=v}};
})();

(()=>{
const OPTS=[
 {id:'nova',name:'Supernova',ms:520,ims:460,feel:'The yellow collapses into the point you tapped and bursts into stardust. Icons squash like a dying star, turn yellow at the low point and explode outward.',ios:'Circle mask at the touch point, Canvas particles, .spring pop on icons.'},
 {id:'beacon',name:'Beacon',ms:380,ims:380,feel:'Radar pulses. The fill drops away in place while echoes of the outline ring travel outward and stars twinkle on. Icons fill and send out two radar rings.',ios:'Opacity on the fill, .trim on the check, overlay Capsule and Circle strokes scaling out.'},
 {id:'eclipse',name:'Eclipse',ms:600,ims:500,feel:'A dark moon slides across the yellow and grows to cover it, finishing with a diamond-ring flash on the far edge. On icons the yellow arrives as the moon slides off.',ios:'Radial-gradient mask with animated centre and radius; one sparkle view at the end.'},
 {id:'warp',name:'Warp',ms:340,ims:280,rec:true,feel:'Tuned: the yellow face stretches and jumps to lightspeed past the right edge on the first frame of your touch, leaving header-colour streaks. Icons fill instantly as they lurch forward with speed lines.',ios:'Offset + scaleEffect on the face; streaks are short Capsules with offset animations.'},
 {id:'orbit',name:'Orbit',ms:720,ims:620,feel:'A satellite runs one lap of the outline ring; when it gets home, the button switches. Icons get their own satellite doing a tight lap before filling.',ios:'Dot following the Capsule path via a trimmed path end point; fill crossfades after the lap.'},
 {id:'lift',name:'Liftoff',ms:620,ims:520,feel:'A shudder, then the yellow face launches up and out with an exhaust puff, and Subscribed drops into place. Icons hop up on a little thrust and land filled.',ios:'Offset on the face clipped to the inner Capsule; exhaust as fading circles.'}
];
const WARPS=[
 {id:'hyper',name:'Hyperspace',ms:420,ims:320,feel:'The jump to lightspeed: a white flash, then the starfield smears into streaks blasting outward from the button while Subscribed zooms back in from too close. Icons punch outward with their own star streaks.',ios:'A flash layer plus ~28 short lines on radial paths; label scale 1.35→1.'},
 {id:'boom',name:'Sonic boom',ms:400,ims:320,feel:'The yellow rips right with a huge stretch, a shockwave cone bursts off the far edge, the whole button kicks with recoil, and Subscribed lands with red/cyan split that snaps into focus.',ios:'Ellipse rings at the right edge, a 240 ms shake, text-shadow split settling to none.'},
 {id:'trail',name:'Streak burn',ms:460,ims:360,feel:'The four header streaks, at the same slant as the header, burn across the button and erase the yellow behind them. Icons get a mini streak pass as they fill. The most on-brand.',ios:'A skewed four-band strip moving across the inner pill, yellow masked from its trailing edge.'},
 {id:'sling',name:'Slingshot',ms:480,ims:400,feel:'Anticipation and release: the yellow pulls back the instant you touch, then fires off right with afterimages trailing, and Subscribed slams in with a heavy overshoot. Icons cock back and fire.',ios:'Two-stage offset on the face, three fading ghost Capsules, strong spring on the label.'},
 {id:'glitch',name:'Glitch jump',ms:420,ims:360,feel:'A broken-transporter jump: the yellow slices, jitters and flickers out with RGB ghosts, then Subscribed flickers in with chromatic split that locks into place. Icons stutter on.',ios:'Stepped slice masks and offsets from a seeded random, red/cyan ghost layers, text-shadow split.'}
];
const GLITCHES=[
 {id:'shatter',name:'Pixel shatter',ms:560,ims:440,feel:'The yellow face breaks into 66 pixels that blow apart with sparks, some flashing in the header colours, while Subscribed glitches in behind them with RGB split. Icons crack into white pixel bits and re-form filled.',ios:'66 short-lived squares with random vectors and spin, spark burst, text-shadow split.'},
 {id:'mosh',name:'Datamosh melt',ms:560,ims:440,feel:'The yellow corrupts into columns that drip and smear down out of the button in stepped frames, with static noise and scanline tears across it. Icons smear downward in stuttering copies.',ios:'20 column slices with stepped downward offsets, noise dots, flickering scanlines.'},
 {id:'static',name:'Static storm',ms:520,ims:420,feel:'Signal lost: the button floods with live TV static and tearing bars, the yellow jitters out underneath, then Subscribed locks in as the noise clears. Icons fizz with static before filling.',ios:'A noise canvas redrawn each frame, intensity following the motion curve; tear bars as offsets.'},
 {id:'crt',name:'CRT teleport',ms:600,ims:480,feel:'The yellow collapses like an old TV switching off, squeezing to a white line and a point of light, then sorted pixel streaks fly in from both sides and Subscribed materialises with RGB split.',ios:'scaleY then scaleX collapse with a white flash; converging streaks; label split.'},
 {id:'overload',name:'Overload',ms:620,ims:500,feel:'Everything at once: pixel shatter, sparks, live static, a hard shake and red and cyan ghost copies of the whole button. Icons explode into pixels with ghosts. Maximum chaos.',ios:'Pixel shatter + static canvas + ghost outlines + 320 ms shake.'}
];
const cl=x=>x<0?0:x>1?1:x, seg=(u,a,b)=>cl((u-a)/(b-a));
const eio=t=>t<.5?4*t*t*t:1-(-2*t+2)**3/2, eo=t=>1-(1-t)**3, ei=t=>t*t*t;
const back=t=>{const c=1.9;return 1+(c+1)*(t-1)**3+c*(t-1)**2};
const STREAK=['#FF2020','#FFD500','#00D975','#00CFFF'];
const hr=n=>{const x=Math.sin(n*127.1+.3)*43758.5453;return x-Math.floor(x)};
const back3=t=>{const c=3;return 1+(c+1)*(t-1)**3+c*(t-1)**2};
let speed=1;

const THUMB='M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z';
const THUMBF='M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H8V10.5l4-8.5a3.13 3.13 0 0 1 3 3.88ZM2 12a2 2 0 0 1 2-2h2v12H4a2 2 0 0 1-2-2Z';
const BOOK='M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z';
const svg=(d,cls,fill,flip)=>`<svg class="${cls}" viewBox="0 0 24 24"><g ${flip?'transform="matrix(1 0 0 -1 0 24)"':''}><path d="${d}" fill="${fill?'#FFFF00':'none'}" stroke="${fill?'#FFFF00':'#fff'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
const ICON=(k,d,df,flip,cnt)=>`<button class="icb" data-k="${k}" aria-label="${k}"><span class="icw">${svg(d,'o',0,flip)}${svg(df,'f',1,flip)}<span class="osat"></span><span class="fx"></span></span>${cnt?`<span class="cnt"><span>${cnt}</span></span>`:''}</button>`;
const SET=`<div class="scaler"><div class="stagebtn" role="button" tabindex="0" aria-label="Subscribe"><div class="xbtn"><div class="ring"></div><div class="ring"></div><div class="inner">
<div class="face dk"><span class="grp"><svg class="ck" viewBox="-1.5 -1.5 18 14"><path d="M0 6l5 5 10-11" pathLength="1" fill="none" stroke="#FFFF00" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1"/></svg><span>Subscribed</span></span></div>
<div class="face yl"><span>Subscribe</span></div><div class="bands"><i style="background:#FF2020"></i><i style="background:#FFD500"></i><i style="background:#00D975"></i><i style="background:#00CFFF"></i></div><div class="clipfx"></div></div><span class="sat"></span><div class="fx"></div></div></div></div>
<div class="icons">${ICON('like',THUMB,THUMBF,0,'3K')}${ICON('dislike',THUMB,THUMBF,1,'23')}${ICON('save',BOOK,BOOK,0,'')}</div>`;

/* particles */
function el(layer,cls,css){const d=document.createElement('i');d.className=cls;d.style.cssText=css;layer.appendChild(d);return d}
function play(d,kf,dur,delay,ease){const a=d.animate(kf,{duration:dur,delay:delay||0,easing:ease||'cubic-bezier(.15,.7,.3,1)',fill:'forwards'});a.playbackRate=speed;a.onfinish=()=>d.remove()}
function burst(L,x,y,n,r0,r1,dur,delay,big){for(let i=0;i<n;i++){const a=Math.PI*2*i/n+Math.random()*.5,r=r0+Math.random()*(r1-r0),s=(big?2:1.5)+Math.random()*(big?2.2:1.5),c=i%3?'#FFFF00':'#FFFFFF';const d=el(L,'pt',`left:${x-s/2}px;top:${y-s/2}px;width:${s}px;height:${s}px;background:${c};box-shadow:0 0 4px ${c}`);play(d,[{transform:'translate(0,0) scale(1)',opacity:1},{transform:`translate(${Math.cos(a)*r}px,${Math.sin(a)*r}px) scale(.3)`,opacity:0}],dur*(.8+Math.random()*.4),delay)}}
function ring(L,x,y,r0,r1,dur,delay,w){const d=el(L,'pt',`left:${x}px;top:${y}px;border:${w||1.3}px solid #FFFF00;transform:translate(-50%,-50%)`);play(d,[{width:r0*2+'px',height:r0*2+'px',opacity:.9},{width:r1*2+'px',height:r1*2+'px',opacity:0}],dur,delay)}
function sparkle(L,x,y,s,delay,dur){const d=el(L,'spk',`left:${x-s/2}px;top:${y-s/2}px;width:${s}px;height:${s}px;background:#fff;filter:drop-shadow(0 0 3px #FFFF00)`);play(d,[{transform:'scale(0) rotate(0deg)',opacity:0},{transform:'scale(1) rotate(45deg)',opacity:1,offset:.4},{transform:'scale(0) rotate(90deg)',opacity:0}],dur||520,delay,'ease-out')}
function streak(L,x,y,w,c,dx,dur,delay){const d=el(L,'pt',`left:${x}px;top:${y}px;width:${w}px;height:2px;border-radius:1px;background:${c}`);play(d,[{transform:'translateX(0)',opacity:1},{transform:`translateX(${dx}px)`,opacity:0}],dur,delay,'cubic-bezier(.2,.7,.4,1)')}
function puff(L,x,y,n,spread,dy,dur,delay){for(let i=0;i<n;i++){const s=5+Math.random()*7,d=el(L,'pt',`left:${x+(Math.random()-.5)*spread-s/2}px;top:${y-s/2}px;width:${s}px;height:${s}px;background:#d9d6e8`);play(d,[{transform:'translate(0,0) scale(.4)',opacity:.85},{transform:`translate(${(Math.random()-.5)*spread*.8}px,${dy*(.6+Math.random()*.6)}px) scale(1.5)`,opacity:0}],dur,delay+i*25)}}

function line(L,x,y,a,len,d0,d1,c,dur,delay,w){w=w||2;const d=el(L,'pt',`left:${x}px;top:${y-w/2}px;width:${len}px;height:${w}px;border-radius:2px;background:${c};transform-origin:0 50%`);const r=`rotate(${a}rad)`;play(d,[{transform:`${r} translateX(${d0}px) scaleX(.15)`,opacity:0},{opacity:1,offset:.2},{transform:`${r} translateX(${d1}px) scaleX(1)`,opacity:0}],dur,delay,'cubic-bezier(.3,.6,.4,1)')}
function pill(L,x,y,w,h,c,kf,dur,delay,ease){const d=el(L,'pt',`left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${h/2}px;background:${c}`);play(d,kf,dur,delay,ease)}
function ghost(L,sv,color,kf,dur,delay,ease){const c=sv.cloneNode(true);c.removeAttribute('class');c.style.cssText='position:absolute;left:-14px;top:-14px;width:28px;height:28px;opacity:0;overflow:visible';if(color)c.querySelectorAll('path').forEach(p=>{p.setAttribute('stroke',color);p.setAttribute('fill','none')});L.appendChild(c);const a=c.animate(kf,{duration:dur,delay:delay||0,fill:'forwards',easing:ease||'linear'});a.playbackRate=speed;a.onfinish=()=>c.remove()}
function ellipse(L,x,y,c,bw,w0,h0,w1,h1,dur,delay){const d=el(L,'pt',`left:${x}px;top:${y}px;border:${bw}px solid ${c};transform:translate(-50%,-50%)`);play(d,[{width:w0+'px',height:h0+'px',opacity:1},{width:w1+'px',height:h1+'px',opacity:0}],dur,delay)}
function shake(t,amp,dur,delay){const a=t.animate([0,-1,.8,-.5,.25,0].map(k=>({transform:`translateX(${k*amp}px)`})),{duration:dur,delay:delay||0});a.playbackRate=speed}

function blocks(L,x0,y0,w,h,cols,rows,col,spread,dur,delay,cx,cy){const cw=w/cols,rh=h/rows;for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){const x=x0+c*cw,y=y0+r*rh,rnd=Math.random(),color=rnd<.12?STREAK[(c+r)%4]:rnd<.2?'#fff':col;const d=el(L,'pt',`left:${x}px;top:${y}px;width:${cw+.5}px;height:${rh+.5}px;border-radius:0;background:${color}`);const dx=(x+cw/2-cx)*spread*.012+(Math.random()-.5)*spread,dy=(y+rh/2-cy)*spread*.05+(Math.random()-.5)*spread*.8;play(d,[{transform:'translate(0,0) rotate(0) scale(1)',opacity:1},{transform:`translate(${dx}px,${dy}px) rotate(${(Math.random()-.5)*360}deg) scale(.3)`,opacity:0}],dur*(.7+Math.random()*.5),delay+Math.random()*50)}}
function noise(L,x0,y0,w,h,n,dur,delay,cols){for(let i=0;i<n;i++){const s=1+Math.random()*2.5,d=el(L,'pt',`left:${x0}px;top:${y0}px;width:${s*(Math.random()<.3?4:1)}px;height:${s}px;border-radius:0;background:${cols[i%cols.length]}`);const kf=[0,1,2,3,4].map(k=>({transform:`translate(${Math.random()*w}px,${Math.random()*h}px)`,opacity:k===4?0:(Math.random()<.75?1:0),easing:'steps(1)'}));play(d,kf,dur,delay+Math.random()*40,'linear')}}
function tears(L,x0,y0,w,h,n,dur,delay){for(let i=0;i<n;i++){const y=y0+Math.random()*h,d=el(L,'pt',`left:${x0+Math.random()*w*.4}px;top:${y}px;width:${30+Math.random()*w*.5}px;height:${1+Math.random()*3}px;border-radius:0;background:${['#FFFF00','#fff','#00CFFF','#FF2020'][i%4]}`);play(d,[{transform:'translateX(0)',opacity:1,easing:'steps(1)'},{transform:`translateX(${(Math.random()-.5)*80}px)`,opacity:1,easing:'steps(1)'},{transform:`translateX(${(Math.random()-.5)*120}px)`,opacity:0}],dur,delay+i*25,'linear')}}
function staticCv(e,amt){if(!e.cv){e.cv=document.createElement('canvas');e.cv.width=660;e.cv.height=78;e.cv.style.cssText='position:absolute;inset:0;width:330px;height:39px;pointer-events:none';e.clip.appendChild(e.cv);e.cx=e.cv.getContext('2d')}const c=e.cx;c.clearRect(0,0,660,78);if(amt<=.01)return;const cols=['#ffffff','#FFFF00','#8a8698','#00CFFF','#FF2020'];c.globalAlpha=Math.min(1,amt*1.2);const n=Math.floor(amt*700);for(let i=0;i<n;i++){c.fillStyle=cols[i%7<4?0:i%5];c.fillRect(Math.random()*660,Math.random()*78,2+Math.random()*5,2+Math.random()*3)}for(let i=0;i<Math.floor(amt*4);i++){c.fillStyle=i%2?'#FFFF00':'#ffffff';c.fillRect(0,Math.random()*78,660,2+Math.random()*8)}c.globalAlpha=1}
function glab(u,e,st,amp){amp=amp||5;const t=1-eo(seg(u,st,1));e.grp.style.opacity=u>st&&u<st+.3?(Math.floor(u*30)%3===0?0:1):(u>=st+.3?1:0);e.grp.style.textShadow=t>.01?`${(-amp*t).toFixed(1)}px 0 #FF2020,${(amp*t).toFixed(1)}px 0 #00CFFF`:'none';e.grp.style.transform=`translateX(${(u>st&&u<1?(hr(Math.floor(u*24))-.5)*6*t:0).toFixed(1)}px)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,st+.15,1)))}
function ylOff(u,e,s){if(s.target){e.yl.style.opacity=u>0?0:1}else{e.yl.style.opacity=u<.08?1:u<.5?(Math.floor(u*30)%2?1:.2):0}}
function rgbRing(e,amp,dur){[['#FF2020',-amp],['#00CFFF',amp]].forEach(([c,dx],i)=>{const d=el(e.fx,'pt',`left:-1.3px;top:-1.3px;width:341.3px;height:50.3px;border:1.3px solid ${c};border-radius:26px`);play(d,[{transform:`translate(${dx}px,${i?1:-1}px)`,opacity:.9,easing:'steps(1)'},{transform:`translate(${-dx*.6}px,0)`,opacity:.7,easing:'steps(1)'},{transform:`translate(${dx*.4}px,0)`,opacity:0}],dur,i*30,'linear')})}

/* Subscribe: u is 0 (off) .. 1 (on) */
const IN=4.35, W=330, H=39;
const SUB={
 nova:{a(u,e,s){const ox=s.ox??165,oy=s.oy??19.5,R=Math.hypot(Math.max(ox,W-ox),Math.max(oy,H-oy))+2;e.yl.style.clipPath=`circle(${(R*(1-eio(seg(u,0,.5)))).toFixed(2)}px at ${ox}px ${oy}px)`;e.grp.style.transform=`scale(${.92+.08*eo(seg(u,.5,1))})`;e.grp.style.opacity=seg(u,.35,.6);e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.6,1)))},
  fx(s,e){const x=(s.ox??165)+IN,y=(s.oy??19.5)+IN,t=s.o.ms*.5;burst(e.fx,x,y,14,24,64,520,t,1);ring(e.fx,x,y,2,40,520,t);sparkle(e.fx,x,y,14,t-60,300)}},
 beacon:{a(u,e){const a=eo(seg(u,0,.45));e.yl.style.opacity=1-a;e.yl.style.transform=`scale(${1-.04*a})`;e.grp.style.opacity=eo(seg(u,.15,.6));e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.3,.85)))},
  fx(s,e){e.rings.forEach((r,i)=>{const a=r.animate([{inset:'-1.3px',opacity:.9},{inset:'-14px',opacity:0}],{duration:650,delay:i*120,easing:'cubic-bezier(.2,.6,.3,1)'});a.playbackRate=speed});[[30,-10],[300,-12],[345,30],[-8,40],[170,60],[90,-14]].forEach(([x,y],i)=>sparkle(e.fx,x,y,7+(i%3)*2,120+i*55,480))}},
 eclipse:{a(u,e){const k=eio(u),x=-24+k*190,r=22+ei(seg(u,.35,1))*190;const m=`radial-gradient(circle ${r.toFixed(1)}px at ${x.toFixed(1)}px 19.5px,transparent ${Math.max(0,r-1.2).toFixed(1)}px,#000 ${(r+.6).toFixed(1)}px)`;e.yl.style.webkitMaskImage=m;e.yl.style.maskImage=m;e.grp.style.opacity=seg(u,.55,.85);e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.7,1)))},
  fx(s,e){sparkle(e.fx,W+IN-6,19.5+IN,18,s.o.ms*.72,520);ring(e.fx,W+IN-6,19.5+IN,1,10,420,s.o.ms*.72)}},
 warp:{a(u,e){const k=eo(u);e.yl.style.transformOrigin='left center';e.yl.style.transform=`translateX(${(k*115).toFixed(2)}%) scaleX(${1+.7*Math.sin(Math.PI*cl(u*1.1))})`;e.yl.style.opacity=1-seg(u,.5,.85);e.grp.style.opacity=seg(u,.2,.45);e.grp.style.transform=`translateX(${(-(1-back(seg(u,.2,1)))*18).toFixed(2)}px)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.35,.9)))},
  fx(s,e){for(let i=0;i<10;i++){streak(e.fx,-10+Math.random()*120,IN+5+((i*7)%30),30+Math.random()*50,STREAK[i%4],260+Math.random()*80,260,i*14)}}},
 orbit:{a(u,e,s){e.sat.style.offsetDistance=(u*100).toFixed(2)+'%';e.sat.style.opacity=(u>0&&u<1)?Math.min(seg(u,0,.06),1-seg(u,.9,1)):0;e.yl.style.opacity=1-eo(seg(u,.72,.9));e.grp.style.opacity=seg(u,.75,.92);e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.8,1)))},
  fx(s,e){sparkle(e.fx,170,-1,14,s.o.ms*.86,420)}},
 lift:{a(u,e){const sh=seg(u,0,.2)<1?Math.sin(u*170)*1.4*Math.sin(Math.PI*seg(u,0,.2)):0;e.yl.style.transform=`translate(${sh.toFixed(2)}px,${(-ei(seg(u,.2,.85))*125).toFixed(2)}%)`;e.grp.style.opacity=seg(u,.55,.8);e.grp.style.transform=`translateY(${(-(1-back(seg(u,.55,1)))*12).toFixed(2)}px)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.7,1)))},
  fx(s,e){puff(e.fx,170,48,9,180,22,560,s.o.ms*.22)}},
 shatter:{a(u,e,s){ylOff(u,e,s);glab(u,e,.3)},
  fx(s,e){blocks(e.fx,IN,IN,W,H,22,3,'#FFFF00',70,620,0,170,24);burst(e.fx,170,24,16,30,90,560,20,1);sparkle(e.fx,60,10,14,60,360);sparkle(e.fx,290,40,12,120,360)}},
 mosh:{a(u,e,s){ylOff(u,e,s);glab(u,e,.4)},
  fx(s,e){for(let i=0;i<20;i++){const c=i%7===3?'#00CFFF':i%7===5?'#FF2020':'#FFFF00';const d=el(e.fx,'pt',`left:${IN+i*16.5}px;top:${IN}px;width:17px;height:39px;border-radius:0;background:${c};transform-origin:50% 0`);play(d,[{transform:'translateY(0) scaleY(1)',opacity:1},{transform:`translateY(${10+Math.random()*20}px) scaleY(${1.2+Math.random()*.6})`,opacity:.9},{transform:`translateY(${25+Math.random()*35}px) scaleY(${1.5+Math.random()})`,opacity:0}],380+Math.random()*220,Math.random()*70,'steps(5)')}noise(e.fx,IN,IN,W,H,40,420,0,['#fff','#fff','#FFFF00','#8a8698']);tears(e.fx,IN,IN,W,H,6,300,40)}},
 static:{a(u,e,s){staticCv(e,Math.sin(Math.PI*u)**.6*(s.target?1:.5));const k=seg(u,.15,.55);if(u>0&&u<.55){e.yl.style.transform=`translateX(${((hr(Math.floor(u*30))-.5)*16).toFixed(1)}px)`;e.yl.style.opacity=(1-k)*(Math.floor(u*40)%3?1:.3)}else{e.yl.style.transform='none';e.yl.style.opacity=u>=.55?0:1}glab(u,e,.5,6)},
  fx(s,e){tears(e.fx,IN,IN,W,H,8,340,30);noise(e.fx,-20,-14,380,78,24,460,0,['#fff','#FFFF00','#00CFFF'])}},
 crt:{a(u,e){const k1=eio(seg(u,0,.22)),k2=eio(seg(u,.2,.36));e.yl.style.transform=`scale(${(1-k2*.98).toFixed(3)},${(1-k1*.94).toFixed(3)})`;e.yl.style.background=u>.12&&u<1?'#fff':'';e.ylt.style.opacity=1-seg(u,0,.12);e.yl.style.opacity=1-seg(u,.34,.4);glab(u,e,.6,6)},
  fx(s,e){const t=s.o.ms;sparkle(e.fx,170,24.5,26,t*.3,380);ring(e.fx,170,24.5,2,46,420,t*.34);for(let i=0;i<18;i++){const left=i%2===0,y=IN+4+hr(i)*31,w=30+hr(i+5)*70,c=i%5===0?STREAK[i%4]:i%2?'#FFFF00':'#fff';streak(e.fx,left?-80:400,y,w,c,left?200:-260,t*.32,t*.42+i*8)}burst(e.fx,170,24.5,10,20,50,400,t*.62)}},
 overload:{a(u,e,s){ylOff(u,e,s);staticCv(e,Math.sin(Math.PI*seg(u,0,.7))**.6*(s.target?1:.4));glab(u,e,.4,9)},
  fx(s,e){blocks(e.fx,IN,IN,W,H,22,3,'#FFFF00',90,680,0,170,24);burst(e.fx,170,24,24,30,110,620,30,1);shake(e.sb,6,320,0);rgbRing(e,6,360);tears(e.fx,IN,IN,W,H,8,320,60);pill(e.fx,IN,IN,W,H,'#fff',[{opacity:.8},{opacity:0}],140,0,'steps(2)');[[40,-8],[300,52],[170,-14],[330,6]].forEach(([x,y],i)=>sparkle(e.fx,x,y,14,80+i*60,360))}},
 hyper:{a(u,e){const k=eo(seg(u,0,.45));e.yl.style.transform=`scale(${(1+.18*k).toFixed(3)})`;e.yl.style.opacity=1-k;e.grp.style.opacity=seg(u,.25,.5);e.grp.style.transform=`scale(${(1+.35*(1-eo(seg(u,.25,1)))).toFixed(3)})`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.4,.95)))},
  fx(s,e){pill(e.fx,IN,IN,W,H,'#fff',[{opacity:.95},{opacity:0}],260,0,'ease-out');for(let i=0;i<28;i++){const a=Math.random()*Math.PI*2;line(e.fx,170.65,24.5,a,30+Math.random()*80,15+Math.random()*30,200+Math.random()*120,i%5?'#fff':STREAK[i%4],380+Math.random()*160,Math.random()*60,1.5)}}},
 boom:{a(u,e){const k=eo(u);e.yl.style.transformOrigin='left center';e.yl.style.transform=`translateX(${(k*130).toFixed(2)}%) scaleX(${(1+1.4*Math.sin(Math.PI*cl(u*1.2))).toFixed(3)})`;e.yl.style.opacity=1-seg(u,.35,.6);const t=1-eo(seg(u,.2,1));e.grp.style.opacity=seg(u,.15,.35);e.grp.style.textShadow=t>.01?`${(-4*t).toFixed(2)}px 0 #FF2020,${(4*t).toFixed(2)}px 0 #00CFFF`:'none';e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.3,.85)))},
  fx(s,e){ellipse(e.fx,338,24.5,'#FFFF00',2.5,6,24,70,130,420,40);ellipse(e.fx,338,24.5,'#fff',1.3,6,24,90,160,420,100);shake(e.sb,4,240,50);for(let i=0;i<8;i++)streak(e.fx,-20+Math.random()*80,IN+4+((i*5)%31),40+Math.random()*60,i%2?'#fff':'#FFFF00',380,220,i*10)}},
 trail:{a(u,e){const bx=-110+eo(u)*470,on=u>0&&u<1;e.bands.style.opacity=on?1:0;e.bands.style.transform=`translateX(${bx.toFixed(1)}px) skewX(-32.6deg)`;e.yl.style.clipPath=`inset(0 0 0 ${Math.max(0,bx+40).toFixed(1)}px)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.3,.7)))},
  fx(s,e){sparkle(e.fx,W+IN-4,19.5+IN,16,s.o.ms*.7,420)}},
 sling:{a(u,e){let tx,sx;if(u<.2){const k=eo(seg(u,0,.2));tx=-7*k;sx=1-.12*k}else{const k=eo(seg(u,.2,.75));tx=-7+137*k;sx=.88+1.5*Math.sin(Math.PI*k)}e.yl.style.transformOrigin='left center';e.yl.style.transform=`translateX(${tx.toFixed(2)}%) scaleX(${sx.toFixed(3)})`;e.yl.style.opacity=1-seg(u,.5,.75);e.grp.style.opacity=seg(u,.35,.5);e.grp.style.transform=`translateX(${(-(1-back3(seg(u,.35,1)))*46).toFixed(2)}px)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.5,1)))},
  fx(s,e){const t=s.o.ms*.2;[.45,.28,.14].forEach((op,i)=>pill(e.clip,0,0,W,H,'#FFFF00',[{transform:'translateX(-7%)',opacity:op},{transform:'translateX(110%)',opacity:0}],300,t+40*(i+1),'cubic-bezier(.3,.6,.4,1)'));for(let i=0;i<6;i++)streak(e.fx,-10+Math.random()*60,IN+6+((i*7)%27),50+Math.random()*50,STREAK[i%4],320,260,t+i*15);shake(e.sb,3,200,t+120)}},
 glitch:{a(u,e){if(u>0&&u<.55){const f=Math.floor(u*28),r=hr(f),r2=hr(f+9),top=Math.round(r*70),bot=Math.max(0,Math.round(100-top-15-r2*40));e.yl.style.clipPath=r2>.25?`inset(${top}% 0 ${bot}% 0)`:'none';e.yl.style.transform=`translateX(${((r-.5)*26).toFixed(1)}px)`;e.yl.style.opacity=u>.4?(f%2?0:.7):1}else{e.yl.style.clipPath='none';e.yl.style.transform='none';e.yl.style.opacity=u>=.55?0:1}
  const t=1-eo(seg(u,.35,1));e.grp.style.opacity=u>.35&&u<.7?(Math.floor(u*30)%3===0?0:1):(u>=.7?1:0);e.grp.style.textShadow=t>.01?`${(-5*t).toFixed(1)}px 0 #FF2020,${(5*t).toFixed(1)}px 0 #00CFFF`:'none';e.grp.style.transform=`translateX(${(u>.35&&u<1?(hr(Math.floor(u*24))-.5)*6*t:0).toFixed(1)}px)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.55,1)))},
  fx(s,e){pill(e.clip,0,0,W,H,'#FF2020',[{transform:'translateX(-7px)',opacity:.4},{transform:'translateX(-12px)',opacity:0}],170,0,'steps(4)');pill(e.clip,0,0,W,H,'#00CFFF',[{transform:'translateX(7px)',opacity:.4},{transform:'translateX(12px)',opacity:0}],170,30,'steps(4)');for(let i=0;i<5;i++){const y=IN+hr(i+3)*36;const d=el(e.fx,'pt',`left:${IN+hr(i)*200}px;top:${y}px;width:${40+hr(i+7)*90}px;height:2px;border-radius:0;background:${i%2?'#fff':'#FFFF00'}`);play(d,[{opacity:1},{opacity:0}],160,i*40+20,'steps(3)')}}}
};

/* Icons */
const ICN={
 nova:{a(u,e){const sc=u<.4?1-.3*eio(seg(u,0,.4)):.7+.3*back(seg(u,.4,1));e.icw.style.transform=`scale(${sc.toFixed(3)})`;e.f.style.opacity=seg(u,.38,.44)},fx(s,e){const t=s.ms*.4;burst(e.fx,0,0,8,14,28,440,t);ring(e.fx,0,0,4,22,420,t)}},
 beacon:{a(u,e){e.f.style.opacity=eo(seg(u,0,.6));e.icw.style.transform=`scale(${(1+.1*Math.sin(Math.PI*u)).toFixed(3)})`},fx(s,e){ring(e.fx,0,0,12,28,560,0);ring(e.fx,0,0,12,28,560,130);sparkle(e.fx,15,-13,7,140,420);sparkle(e.fx,-16,9,6,220,420)}},
 eclipse:{a(u,e){const k=eio(u),x=k*30-4,r=4+k*22;const m=`radial-gradient(circle ${r.toFixed(1)}px at ${(28-x).toFixed(1)}px ${(28-x).toFixed(1)}px,transparent ${(r-.6).toFixed(1)}px,#000 ${(r+.6).toFixed(1)}px)`;const m2=u>=1?'none':u<=0?'linear-gradient(transparent,transparent)':m;e.f.style.opacity=u>0?1:0;e.f.style.webkitMaskImage=m2;e.f.style.maskImage=m2},fx(s,e){sparkle(e.fx,-12,-12,11,s.ms*.75,420)}},
 warp:{a(u,e){const j=Math.sin(Math.PI*eo(seg(u,0,.7)));e.icw.style.transform=`translateX(${(j*5).toFixed(2)}px) scaleX(${(1+j*.25).toFixed(3)})`;e.f.style.opacity=seg(u,.05,.2)},fx(s,e){for(let i=0;i<4;i++)streak(e.fx,-18-i*3,-8+i*6,12+i*3,STREAK[i],-22,240,i*18)}},
 orbit:{a(u,e,s){const a=-Math.PI/2+u*Math.PI*2;e.sat.style.transform=`translate(${(Math.cos(a)*19).toFixed(2)}px,${(Math.sin(a)*19).toFixed(2)}px)`;e.sat.style.opacity=(u>0&&u<1)?Math.min(seg(u,0,.08),1-seg(u,.9,1)):0;e.f.style.opacity=eo(seg(u,.78,.95));e.icw.style.transform=`scale(${(1+.12*Math.sin(Math.PI*seg(u,.78,1))).toFixed(3)})`}},
 lift:{a(u,e){const h=u<.5?-eo(seg(u,0,.5))*9:-(1-eio(seg(u,.5,.9)))*9;e.icw.style.transform=`translateY(${h.toFixed(2)}px)`;e.f.style.opacity=seg(u,.45,.55)},fx(s,e){puff(e.fx,0,12,4,14,12,420,0)}},
 shatter:{a(u,e){e.o.style.opacity=u>0&&u<.35?0:1;e.f.style.opacity=u>=.35?1:u>.12?Math.floor(u*30)%2:0},fx(s,e){blocks(e.fx,-12,-12,24,24,4,4,'#fff',36,420,0,0,0);ghost(e.fx,e.f,null,[{transform:'translateX(-4px)',opacity:.6,easing:'steps(1)'},{transform:'translateX(3px)',opacity:.4,easing:'steps(1)'},{transform:'translateX(0)',opacity:0}],240,120);burst(e.fx,0,0,6,12,26,360,40)}},
 mosh:{a(u,e){e.f.style.opacity=seg(u,.1,.2);e.icw.style.transform=`translateY(${(u>0&&u<.6?(hr(Math.floor(u*20))-.3)*5:0).toFixed(1)}px)`},fx(s,e){[3,7,12].forEach((dy,i)=>ghost(e.fx,e.f,null,[{transform:'translateY(0)',opacity:.7},{transform:`translateY(${dy}px)`,opacity:0}],300,i*40,'steps(3)'));ghost(e.fx,e.o,'#FF2020',[{transform:'translateX(-3px)',opacity:.8},{transform:'translateX(-3px)',opacity:0}],200,0,'steps(3)');ghost(e.fx,e.o,'#00CFFF',[{transform:'translateX(3px)',opacity:.8},{transform:'translateX(3px)',opacity:0}],200,20,'steps(3)')}},
 static:{a(u,e){e.f.style.opacity=u<=0?0:u<.5?(Math.floor(u*24)%3?.3:1):1},fx(s,e){noise(e.fx,-18,-18,36,36,22,360,0,['#fff','#FFFF00','#8a8698'])}},
 crt:{a(u,e){const sy=u<.35?1-.9*eio(seg(u,0,.35)):.1+.9*back(seg(u,.35,1));e.icw.style.transform=`scaleY(${sy.toFixed(3)})`;e.f.style.opacity=u>=.35?1:0},fx(s,e){const t=s.ms*.3;sparkle(e.fx,0,0,12,t-40,260);for(let i=0;i<6;i++){const l=i%2===0;streak(e.fx,l?-40:30,-8+i*3,14,i%3?'#FFFF00':'#fff',l?32:-42,t*.9,t+i*12)}}},
 overload:{a(u,e){e.o.style.opacity=u>0&&u<.4?0:1;e.f.style.opacity=u>=.4?1:u>.15?Math.floor(u*30)%2:0},fx(s,e){blocks(e.fx,-12,-12,24,24,5,5,'#fff',46,480,0,0,0);burst(e.fx,0,0,10,14,34,420,30,1);shake(e.b,4,260,0);ghost(e.fx,e.f,'#FF2020',[{transform:'translateX(-4px)',opacity:.9},{transform:'translateX(-6px)',opacity:0}],260,60,'steps(4)');ghost(e.fx,e.f,'#00CFFF',[{transform:'translateX(4px)',opacity:.9},{transform:'translateX(6px)',opacity:0}],260,90,'steps(4)')}},
 hyper:{a(u,e){e.icw.style.transform=`scale(${(1+.35*Math.sin(Math.PI*eo(u))).toFixed(3)})`;e.f.style.opacity=seg(u,0,.1)},fx(s,e){for(let i=0;i<10;i++)line(e.fx,0,0,Math.PI*2*i/10+Math.random()*.3,8+Math.random()*8,6,34,i%3?'#fff':STREAK[i%4],320,0,1.5)}},
 boom:{a(u,e){const d=Math.sin(Math.PI*seg(u,0,.5));e.icw.style.transform=`translateX(${(d*7).toFixed(2)}px) scaleX(${(1+d*.35).toFixed(3)})`;e.f.style.opacity=seg(u,.05,.2)},fx(s,e){ellipse(e.fx,16,0,'#FFFF00',1.5,3,10,18,44,340,50);shake(e.b,2.5,200,80)}},
 trail:{a(u,e){e.icw.style.transform=`scale(${(1+.12*Math.sin(Math.PI*u)).toFixed(3)})`;e.f.style.opacity=seg(u,.2,.4)},fx(s,e){STREAK.forEach((c,i)=>{const d=el(e.fx,'pt',`left:-34px;top:-22px;width:6px;height:44px;border-radius:0;background:${c}`);play(d,[{transform:`translateX(${i*6}px) skewX(-32.6deg)`,opacity:1},{transform:`translateX(${58+i*6}px) skewX(-32.6deg)`,opacity:0}],320,0,'cubic-bezier(.2,.6,.4,1)')})}},
 sling:{a(u,e){let tx,sx;if(u<.25){const k=eo(seg(u,0,.25));tx=-5*k;sx=1-.1*k}else{const k=seg(u,.25,1);tx=-5+5*back3(k);sx=.9+.1*eo(k)+.3*Math.sin(Math.PI*seg(u,.25,.6))}e.icw.style.transform=`translateX(${tx.toFixed(2)}px) scaleX(${sx.toFixed(3)})`;e.f.style.opacity=seg(u,.25,.35)},fx(s,e){const t=s.ms*.25;[.5,.25].forEach((op,i)=>ghost(e.fx,e.f,null,[{transform:'translateX(-5px)',opacity:op},{transform:'translateX(-22px)',opacity:0}],260,t+40*i,'ease-out'))}},
 glitch:{a(u,e){const f=Math.floor(u*20);e.icw.style.transform=`translateX(${(u>0&&u<1?(hr(f)-.5)*8*(1-u):0).toFixed(1)}px)`;e.f.style.opacity=u<=0?0:u<.6?(f%2?1:0):1},fx(s,e){ghost(e.fx,e.o,'#FF2020',[{transform:'translateX(-3px)',opacity:.8},{transform:'translateX(-5px)',opacity:0}],220,0,'steps(4)');ghost(e.fx,e.o,'#00CFFF',[{transform:'translateX(3px)',opacity:.8},{transform:'translateX(5px)',opacity:0}],220,30,'steps(4)')}}
};

function subEls(r){return{ylt:r.querySelector('.yl span'),clip:r.querySelector('.clipfx'),bands:r.querySelector('.bands'),sb:r.querySelector('.stagebtn'),btn:r.querySelector('.xbtn'),inner:r.querySelector('.inner'),yl:r.querySelector('.yl'),dk:r.querySelector('.dk'),grp:r.querySelector('.grp'),ck:r.querySelector('.ck path'),rings:r.querySelectorAll('.ring'),fx:r.querySelector('.xbtn>.fx'),sat:r.querySelector('.sat')}}
function icEls(b){return{b,o:b.querySelector('.o'),icw:b.querySelector('.icw'),f:b.querySelector('.f'),fx:b.querySelector('.icw .fx'),sat:b.querySelector('.osat'),cnt:b.querySelector('.cnt')}}
function fit(stage){const sc=stage.querySelector('.scaler');const k=Math.min(1,(stage.clientWidth-24)/341.3);sc.style.transform=`scale(${k})`;sc.style.margin=`${-(1-k)*25}px ${-(1-k)*170}px`}
const ro=new ResizeObserver(es=>es.forEach(x=>fit(x.target)));

/* driver: p eases toward target; apply draws the frame */
function makeAnim(ms,apply,onOn){const s={p:0,target:0,ms,raf:0,last:0};s.apply=()=>apply(s.p,s);s.step=now=>{const dt=Math.min(64,now-s.last);s.last=now;const d=s.target>s.p?1:-1;s.p=cl(s.p+d*dt*speed/s.ms);if((d>0&&s.p>=s.target)||(d<0&&s.p<=s.target))s.p=s.target;s.apply();s.raf=s.p!==s.target?requestAnimationFrame(s.step):0};s.set=(v,fire=true)=>{if(s.target===v)return;s.target=v;if(v&&fire&&onOn)onOn(s);if(!s.raf){s.last=performance.now()-16;s.step(performance.now())}};s.snap=v=>{cancelAnimationFrame(s.raf);s.raf=0;s.p=s.target=v;s.apply()};return s}

function build(stage,o,interactive){
 stage.innerHTML=__tt(SET);ro.observe(stage);
 const E=subEls(stage);if(o.id==='flip')E.inner.classList.add('p3d');
 const sub=makeAnim(o.ms,(u,s)=>SUB[o.id].a(u,E,s),s=>SUB[o.id].fx&&SUB[o.id].fx(s,E));sub.o=o;
 const ics={};stage.querySelectorAll('.icb').forEach(b=>{const e=icEls(b);const k=b.dataset.k;const s=makeAnim(o.ims,u=>ICN[o.id].a(u,e,s),s2=>ICN[o.id].fx&&ICN[o.id].fx(s2,e));s.e=e;s.k=k;ics[k]=s;s.snap(0)});
 sub.snap(0);
 if(!interactive)return{sub,ics};
 const sb=stage.querySelector('.stagebtn');
 const press=(t,c)=>{t.addEventListener('pointerdown',()=>c.classList.add('down'));['pointerleave','pointercancel','pointerup'].forEach(n=>t.addEventListener(n,()=>c.classList.remove('down')))};
 press(sb,E.btn);
 const togSub=(ox,oy)=>{if(sub.p===sub.target&&ox!=null){sub.ox=ox;sub.oy=oy}sub.set(sub.target?0:1)};
 sb.addEventListener('pointerdown',ev=>{const r=E.inner.getBoundingClientRect(),k=r.width/W;let ox=(ev.clientX-r.left)/k,oy=(ev.clientY-r.top)/k;if(ox<0||ox>W||oy<0||oy>H){ox=165;oy=19.5}togSub(ox,oy)});
 sb.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();togSub()}});
 const cnt=(s,on)=>{if(s.k!=='dislike')return;const c=s.e.cnt.firstElementChild;c.textContent=on?'24':'23';const a=c.animate([{transform:`translateY(${on?100:-100}%)`},{transform:'translateY(0)'}],{duration:260,easing:'cubic-bezier(.2,.7,.3,1)'});a.playbackRate=speed};
 const togIc=k=>{const s=ics[k],on=!s.target;s.set(on?1:0);cnt(s,on);if(on&&(k==='like'||k==='dislike')){const other=ics[k==='like'?'dislike':'like'];if(other.target){other.set(0);cnt(other,false)}}};
 Object.values(ics).forEach(s=>{press(s.e.b,s.e.b);s.e.b.addEventListener('pointerdown',()=>togIc(s.k));s.e.b.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();togIc(s.k)}})});
 return{sub,ics,togSub,togIc};
}


SUB.broadcast={a:SUB.beacon.a,fx(s,e){e.rings.forEach((r,i)=>{const a=r.animate([{inset:'-1.3px',opacity:.9},{inset:'-13px',opacity:0}],{duration:650,delay:i*110,easing:'cubic-bezier(.2,.6,.3,1)'});a.playbackRate=speed})}};
SUB.iris={a:SUB.nova.a};
SUB.wipe={a(u,e,s){const k=eio(u)*100;e.yl.style.clipPath=s.target?`inset(0 0 0 ${k}%)`:`inset(0 ${k}% 0 0)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.22,.55)))}};
SUB.pinch={a(u,e){const k=eio(seg(u,0,.6));e.yl.style.clipPath=`inset(${(k*19.5).toFixed(2)}px ${(k*165).toFixed(2)}px round 19.5px)`;e.ylt.style.opacity=1-seg(u,0,.3);const t=seg(u,.4,1);e.grp.style.opacity=seg(u,.4,.6);e.grp.style.transform=`scale(${.8+.2*back(t)})`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.55,1)))}};
SUB.flip={a(u,e){const a=180*eio(u);e.yl.style.transform=`rotateX(${-a}deg)`;e.dk.style.transform=`rotateX(${180-a}deg)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.6,1)))}};
SUB.roll={a(u,e){const k=eio(u)*100;e.yl.style.transform=`translateY(${-k}%)`;e.dk.style.transform=`translateY(${100-k}%)`;e.ck.setAttribute('stroke-dashoffset',1-eo(seg(u,.55,1)))}};
SUB.none={a(u,e){e.yl.style.opacity=u>0?0:1;e.ck.setAttribute('stroke-dashoffset',u>0?0:1)}};
ICN.none={a(u,e){e.f.style.opacity=u>0?1:0}};
['broadcast','iris','wipe','pinch','flip','roll'].forEach(k=>ICN[k]=ICN.none);
const ALLO=[...OPTS,...WARPS,...GLITCHES,{id:'broadcast',ms:380,ims:380},{id:'iris',ms:460,ims:460},{id:'wipe',ms:480,ims:480},{id:'pinch',ms:560,ims:560},{id:'flip',ms:560,ims:560},{id:'roll',ms:440,ims:440},{id:'none',ms:1,ims:1}];
const ro2=new ResizeObserver(es=>es.forEach(x=>fit(x.target)));
window.BTNFX={build:(stage,id)=>{const o=ALLO.find(x=>x.id===id);return build(stage,o,true)},setSpeed:v=>{speed=v}};
})();
(()=>{
const Y='#FFFF00',ST=['#FF2020','#FFD500','#00D975','#00CFFF'];
let speed=1;
const sv=(w,inner)=>`<svg width="${w}" height="${w}" viewBox="0 0 24 24">${inner}</svg>`;
const P={
 chev:`<path d="M6 9l6 6 6-6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
 air:`<path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 14l5 7H7z" fill="#fff"/>`,
 gear:`<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" fill="#fff"/><circle cx="12" cy="12" r="3.2" fill="#3a352c"/>`,
 play:c=>`<path d="M7 4.5v15l13-7.5z" fill="${c}" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/>`,
 pause:c=>`<rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="${c}"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="${c}"/>`,
 prev:c=>`<path d="M19 5 9 12l10 7z" fill="${c}" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/><path d="M6 5v14" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
 next:c=>`<path d="M5 5l10 7-10 7z" fill="${c}" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/><path d="M18 5v14" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>`,
 fsIn:c=>`<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
 fsOut:c=>`<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
 cc:(stroke,fill,txt)=>`<rect x="2" y="5" width="20" height="14" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="2"/><text x="12" y="15.6" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="8.6" fill="${txt}">CC</text>`,
 loop:c=>`<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/><path d="M18.6 3.4v3.8h-3.8" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 8.6v6.8l5.6-3.4z" fill="${c}"/>`
};
const ICON={
 auto:st=>[sv(24,P.loop(st.auto?Y:'#ffffff8c')+(st.auto?'':'<path d="M4 20 20 4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>')),24],
 prev:()=>[sv(28,P.prev('#fff')),28],
 play:st=>[sv(44,st.playing?P.pause('#fff'):P.play('#fff')),44],
 next:()=>[sv(28,P.next('#fff')),28],
 cc:st=>[sv(26,st.cc?P.cc(Y,Y,'#101010'):P.cc('#fff','none','#fff')),26],
 fs:st=>[sv(24,st.fs?P.fsOut('#fff'):P.fsIn('#fff')),24]
};
const CUR={
 auto:st=>`<span style="width:57px;height:25px;border-radius:13px;background:${st.auto?'#ffffff66':'#ffffff33'};position:relative;display:block"><span style="position:absolute;top:1.5px;${st.auto?'right':'left'}:1.5px;width:22px;height:22px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center">${sv(12,P.play('#000'))}</span></span>`,
 prev:()=>`<span style="width:40px;height:40px;border-radius:50%;background:#7d786c88;display:flex;align-items:center;justify-content:center">${sv(20,P.prev('#fff'))}</span>`,
 play:st=>`<span style="width:48px;height:48px;border-radius:50%;background:#7d786c88;display:flex;align-items:center;justify-content:center">${sv(26,st.playing?P.pause('#fff'):P.play('#fff'))}</span>`,
 next:()=>`<span style="width:40px;height:40px;border-radius:50%;background:#7d786c88;display:flex;align-items:center;justify-content:center">${sv(20,P.next('#fff'))}</span>`,
 cc:()=>sv(24,P.cc('#fff','none','#fff')),
 fs:st=>`<span style="width:38px;height:38px;border-radius:50%;background:#0006;display:flex;align-items:center;justify-content:center">${sv(18,st.fs?P.fsOut('#fff'):P.fsIn('#fff'))}</span>`
};
const POS={auto:[244,6,40,40],cc:[315,6,40,40],prev:[105,85,48,48],play:[167,81,56,56],next:[237,85,48,48],fs:[346,156,40,40]};
const POSCUR={auto:[222,13,57,25]};

function el(L,cls,css){const d=document.createElement('i');d.className=cls;d.style.cssText=css;L.appendChild(d);return d}
function play(d,kf,dur,delay,ease){const a=d.animate(kf,{duration:dur,delay:delay||0,easing:ease||'cubic-bezier(.15,.7,.3,1)',fill:'forwards'});a.playbackRate=speed;a.onfinish=()=>d.remove();return a}
function anim(t,kf,dur,ease,delay){const a=t.animate(kf,{duration:dur,easing:ease||'ease-out',delay:delay||0});a.playbackRate=speed;return a}
function burst(L,n,r0,r1,dur,delay,big){for(let i=0;i<n;i++){const a=Math.PI*2*i/n+Math.random()*.5,r=r0+Math.random()*(r1-r0),s=(big?2:1.5)+Math.random()*(big?2.2:1.5),c=i%3?Y:'#fff';const d=el(L,'pt',`left:${-s/2}px;top:${-s/2}px;width:${s}px;height:${s}px;background:${c};box-shadow:0 0 4px ${c}`);play(d,[{transform:'translate(0,0) scale(1)',opacity:1},{transform:`translate(${Math.cos(a)*r}px,${Math.sin(a)*r}px) scale(.3)`,opacity:0}],dur*(.8+Math.random()*.4),delay)}}
function ring(L,r0,r1,dur,delay,c,w){const d=el(L,'pt',`left:0;top:0;border:${w||1.5}px solid ${c||Y};transform:translate(-50%,-50%)`);play(d,[{width:r0*2+'px',height:r0*2+'px',opacity:.95},{width:r1*2+'px',height:r1*2+'px',opacity:0}],dur,delay)}
function sparkle(L,x,y,s,delay,dur){const d=el(L,'spk',`left:${x-s/2}px;top:${y-s/2}px;width:${s}px;height:${s}px;background:#fff;filter:drop-shadow(0 0 3px #FFFF00)`);play(d,[{transform:'scale(0) rotate(0)',opacity:0},{transform:'scale(1) rotate(45deg)',opacity:1,offset:.4},{transform:'scale(0) rotate(90deg)',opacity:0}],dur||420,delay,'ease-out')}
function line(L,a,len,d0,d1,c,dur,delay,w){w=w||2;const d=el(L,'pt',`left:0;top:${-w/2}px;width:${len}px;height:${w}px;border-radius:2px;background:${c};transform-origin:0 50%`);const r=`rotate(${a}rad)`;play(d,[{transform:`${r} translateX(${d0}px) scaleX(.15)`,opacity:0},{opacity:1,offset:.2},{transform:`${r} translateX(${d1}px) scaleX(1)`,opacity:0}],dur,delay,'cubic-bezier(.3,.6,.4,1)')}
function blocks(L,sz,n,spread,dur){const cw=sz/n;for(let r=0;r<n;r++)for(let c=0;c<n;c++){const x=-sz/2+c*cw,y=-sz/2+r*cw,rnd=Math.random(),col=rnd<.18?ST[(c+r)%4]:rnd<.3?Y:'#fff';const d=el(L,'pt',`left:${x}px;top:${y}px;width:${cw+.4}px;height:${cw+.4}px;border-radius:0;background:${col}`);const dx=(x+cw/2)/sz*spread*1.6+(Math.random()-.5)*spread*.6,dy=(y+cw/2)/sz*spread*1.6+(Math.random()-.5)*spread*.6;play(d,[{transform:'translate(0,0) rotate(0) scale(1)',opacity:1},{transform:`translate(${dx}px,${dy}px) rotate(${(Math.random()-.5)*300}deg) scale(.3)`,opacity:0}],dur*(.7+Math.random()*.5),Math.random()*40)}}
function noise(L,w,h,n,dur){const cols=['#fff','#fff',Y,'#00CFFF','#FF2020'];for(let i=0;i<n;i++){const s=1+Math.random()*2.2,d=el(L,'pt',`left:${-w/2}px;top:${-h/2}px;width:${s*(Math.random()<.3?3:1)}px;height:${s}px;border-radius:0;background:${cols[i%5]}`);play(d,[0,1,2,3,4].map(k=>({transform:`translate(${Math.random()*w}px,${Math.random()*h}px)`,opacity:k===4?0:(Math.random()<.75?1:0),easing:'steps(1)'})),dur,Math.random()*40,'linear')}}
function tears(L,w,h,n,dur){for(let i=0;i<n;i++){const d=el(L,'pt',`left:${-w/2+Math.random()*w*.3}px;top:${-h/2+Math.random()*h}px;width:${12+Math.random()*w*.6}px;height:${1+Math.random()*2.5}px;border-radius:0;background:${[Y,'#fff','#00CFFF','#FF2020'][i%4]}`);play(d,[{transform:'translateX(0)',opacity:1,easing:'steps(1)'},{transform:`translateX(${(Math.random()-.5)*w*.6}px)`,opacity:1,easing:'steps(1)'},{transform:`translateX(${(Math.random()-.5)*w}px)`,opacity:0}],dur,i*25,'linear')}}
function streak(L,x,y,w,c,dx,dur,delay){const d=el(L,'pt',`left:${x}px;top:${y-1}px;width:${w}px;height:2px;border-radius:1px;background:${c}`);play(d,[{transform:'translateX(0)',opacity:1},{transform:`translateX(${dx}px)`,opacity:0}],dur,delay,'cubic-bezier(.2,.7,.4,1)')}
function ghost(L,g,color,kf,dur,delay,ease){const s=g.querySelector('svg');if(!s)return;const c=s.cloneNode(true),w=+s.getAttribute('width');c.style.cssText=`position:absolute;left:${-w/2}px;top:${-w/2}px;opacity:0`;if(color)c.querySelectorAll('path,rect,text').forEach(p=>{if(p.getAttribute('fill')&&p.getAttribute('fill')!=='none')p.setAttribute('fill',color);if(p.getAttribute('stroke'))p.setAttribute('stroke',color)});L.appendChild(c);play(c,kf,dur,delay,ease)}
function flash(L,sz,dur){const d=el(L,'pt',`left:${-sz/2}px;top:${-sz/2}px;width:${sz}px;height:${sz}px;background:#fff`);play(d,[{opacity:.85,transform:'scale(.6)'},{opacity:0,transform:'scale(1.3)'}],dur,0,'steps(3)')}
function shake(t,amp,dur){anim(t,[0,-1,.8,-.5,.25,0].map(k=>({transform:`translateX(${k*amp}px)`})),dur,'linear')}

const FX={
 overload:{name:'Overload',rec:1,desc:'Matches your Subscribe pick. The old icon blows apart into pixels and sparks, static fizzes around it, red and cyan ghosts stutter, the control kicks, and the new icon flickers into place.',spec:'≈520 ms · 25 pixel bits · 14 sparks · 18 static specks · 140 ms flash · 4 pt shake',f(b,g,L,sz,on){const n=on?1:.6;blocks(L,sz,5,sz*1.4*n+10,480);burst(L,Math.round(14*n),sz*.5,sz*1.7,520,20,1);noise(L,sz*2.2,sz*1.6,Math.round(18*n),380);flash(L,sz*.9,140);ghost(L,g,'#FF2020',[{transform:'translateX(-4px)',opacity:.9,easing:'steps(1)'},{transform:'translateX(3px)',opacity:.7,easing:'steps(1)'},{transform:'translateX(-2px)',opacity:0}],240,40,'linear');ghost(L,g,'#00CFFF',[{transform:'translateX(4px)',opacity:.9,easing:'steps(1)'},{transform:'translateX(-3px)',opacity:.7,easing:'steps(1)'},{transform:'translateX(2px)',opacity:0}],240,70,'linear');shake(b,4,260);anim(g,[{opacity:0,transform:'translateX(3px)'},{opacity:1,transform:'translateX(-2px)'},{opacity:.2,transform:'translateX(1px)'},{opacity:1,transform:'none'}],220,'steps(4)')}},
 nova:{name:'Supernova',desc:'The icon implodes to a point, then detonates: a ring of stardust and a shockwave blast outward as the new icon pops back with overshoot.',spec:'≈440 ms · squash to 50% then 125% → 100% · 16 particles · shock ring to 1.4× icon size',f(b,g,L,sz,on){anim(g,[{transform:'scale(1)'},{transform:'scale(.5)',offset:.32},{transform:'scale(1.25)',offset:.62},{transform:'scale(1)'}],440,'cubic-bezier(.3,.7,.4,1)');burst(L,on?16:9,sz*.5,sz*1.9,520,140,1);ring(L,2,sz*1.4,460,140);if(on){ring(L,2,sz*.9,380,200,'#fff',1);sparkle(L,sz*.7,-sz*.6,12,220);sparkle(L,-sz*.8,sz*.4,10,280)}}},
 hyper:{name:'Hyperspace',desc:'A jump to lightspeed from each control: a white flash, star streaks firing outward in every direction, and the new icon zooming in from too close.',spec:'≈420 ms · 20 radial streaks to 2.4× icon size · icon scale 1.6 → 1',f(b,g,L,sz,on){flash(L,sz*1.1,160);const n=on?20:11;for(let i=0;i<n;i++)line(L,Math.PI*2*i/n+Math.random()*.25,sz*.3+Math.random()*sz*.5,sz*.35,sz*2.4,i%4?'#fff':ST[i%4],380+Math.random()*120,Math.random()*40,1.6);anim(g,[{transform:'scale(1.6)',opacity:.2},{transform:'scale(1)',opacity:1}],300,'cubic-bezier(.2,.8,.3,1)')}},
 warp:{name:'Warp trails',desc:'The icon lurches in the direction of the action and leaves a trail of header-colour streaks and yellow afterimages; previous lurches left, everything else right.',spec:'≈380 ms · 8 streaks in #FF2020 #FFD500 #00D975 #00CFFF · 2 afterimages · lurch 9 pt with 1.4× stretch',f(b,g,L,sz,on,k){const d=k==='prev'?-1:1;anim(g,[{transform:'none'},{transform:`translateX(${d*9}px) scaleX(1.4)`,offset:.3},{transform:`translateX(${-d*2}px) scaleX(.95)`,offset:.7},{transform:'none'}],380,'cubic-bezier(.2,.7,.3,1)');for(let i=0;i<(on?8:5);i++){const y=-sz*.4+i*(sz*.8/7),w=sz*.6+Math.random()*sz*.8;streak(L,d>0?-sz*.4-w:sz*.4,y,w,ST[i%4],-d*(sz*1.4+Math.random()*sz),320,i*18)}[.55,.3].forEach((o,i)=>ghost(L,g,Y,[{transform:'translateX(0)',opacity:o},{transform:`translateX(${-d*(10+i*8)}px)`,opacity:0}],280,40+i*40,'ease-out'))}},
 mosh:{name:'Datamosh',desc:'The icon corrupts: stuttering copies smear downward in stepped frames, red and cyan layers tear sideways, scanlines flicker across, and the new icon locks in.',spec:'≈420 ms · 3 smear copies · RGB layers in 4 steps · 6 scanline tears · stepped jitter',f(b,g,L,sz,on){[4,10,17].forEach((dy,i)=>ghost(L,g,i===1?Y:null,[{transform:'translateY(0)',opacity:.75},{transform:`translateY(${dy}px) scaleY(1.3)`,opacity:0}],320,i*40,'steps(4)'));ghost(L,g,'#FF2020',[{transform:'translateX(-5px)',opacity:.9},{transform:'translateX(-3px)',opacity:0}],240,0,'steps(4)');ghost(L,g,'#00CFFF',[{transform:'translateX(5px)',opacity:.9},{transform:'translateX(3px)',opacity:0}],240,30,'steps(4)');tears(L,sz*2.4,sz*1.2,on?6:3,300);anim(g,[{transform:'translate(3px,-2px)',opacity:.4},{transform:'translate(-3px,1px)',opacity:1},{transform:'translate(2px,0)',opacity:.6},{transform:'none',opacity:1}],260,'steps(4)')}}
};

window.PLFX={FX,ICON,setSpeed:v=>{speed=v}};
})();

}
