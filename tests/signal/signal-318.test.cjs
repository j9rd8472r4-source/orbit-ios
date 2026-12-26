const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = name => fs.readFileSync(require.resolve('../../Signal/SignalWeb/' + name), 'utf8');
const section = (s, start, end) => s.slice(s.indexOf(start), s.indexOf(end, s.indexOf(start)));
const flush = () => new Promise(resolve => setImmediate(resolve));

test('Signal read sharing isolates consumers, rejects old accounts and retries failed reads', async () => {
  const sent = []; let fail = false;
  const ctx = vm.createContext({DOMException, accountGeneration:0, sendSignedRequest:(...args)=>new Promise((resolve,reject)=>sent.push({args,resolve,reject}))});
  vm.runInContext(section(source('local.js'), '  const signedReads', '  async function sendSignedRequest'),ctx);
  const a=ctx.signed('next','',{videoId:'one'}), b=ctx.signed('next','',{videoId:'one'});
  assert.equal(sent.length,1);
  sent[0].resolve({items:[{name:'same'}]});
  const [aa,bb]=await Promise.all([a,b]); aa.items[0].name='changed'; assert.equal(bb.items[0].name,'same');
  const old=ctx.signed('page','home'); ctx.accountGeneration++;
  const fresh=ctx.signed('page','home'); assert.equal(sent.length,3);
  sent[1].resolve({});sent[2].resolve({});await assert.rejects(old,{name:'AbortError'});await fresh;
  const failed=ctx.signed('subs');sent[3].reject(new Error('offline'));await assert.rejects(failed,/offline/);
  const retry=ctx.signed('subs');assert.equal(sent.length,5);sent[4].resolve({});await retry;
  const first=ctx.signed('subscribe','channel'),second=ctx.signed('subscribe','channel');
  assert.equal(sent.length,7,'mutations are not deduplicated by the read layer');sent[5].resolve({});sent[6].resolve({});await Promise.all([first,second]);
});

function element() {
  const handlers={};const classes=new Set();
  return {handlers,isConnected:true,hidden:false,scrollTop:0,scrollHeight:1000,clientHeight:400,
    style:{setProperty(){}},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),toggle(c,on){on?classes.add(c):classes.delete(c);}},
    closest:()=>null,before(){},append(){},addEventListener:(k,fn)=>handlers[k]=fn,removeEventListener:k=>delete handlers[k]};
}
test('Signal cancelled and multitouch pulls never refresh; deliberate release refreshes once', async () => {
  const screen=element(),area=element();let requests=0;
  const ctx=vm.createContext({document:{createElement:element,documentElement:element()},icon:()=>'',performance:{now:()=>1},setTimeout,clearTimeout,buzz(){},toast(){}});
  vm.runInContext(section(source('video.js'),'function pullToRefresh(', '// Home › Subs'),ctx);
  ctx.pullToRefresh(screen,area,async()=>requests++);
  const touch=(y,n=1)=>({touches:Array.from({length:n},()=>({clientY:y})),cancelable:true,preventDefault(){}});
  screen.handlers.touchstart(touch(0));screen.handlers.touchmove(touch(180));screen.handlers.touchcancel(touch(180,0));await flush();assert.equal(requests,0);assert.equal(area.style.transform||'','');
  screen.handlers.touchstart(touch(0));screen.handlers.touchmove(touch(180));screen.handlers.touchmove(touch(180,2));screen.handlers.touchend(touch(180,0));await flush();assert.equal(requests,0);
  screen.handlers.touchstart(touch(0));screen.handlers.touchmove(touch(180));screen.handlers.touchend(touch(180,0));await flush();assert.equal(requests,1);
});
test('Nothing on Home may hold back a scroll', () => {
  assert.doesNotMatch(section(source('video.js'),'function pullToRefresh(', '// Home › Subs'),/passive: false|preventDefault/);
  assert.doesNotMatch(source('app.css'),/\.vcard[^{]*\{ content-visibility: auto|\.vrow \{ content-visibility: auto|vhome-screen \{ overscroll-behavior-y: none/);
});
test('Signal pagination batches geometry checks and respects stop and hidden pages', async () => {
  const frames=new Map();let id=0,reads=0,loads=0;const scroller=element();
  Object.defineProperty(scroller,'scrollHeight',{get(){reads++;return 1000;}});scroller.scrollTop=700;
  const ctx=vm.createContext({requestAnimationFrame:f=>{frames.set(++id,f);return id;},cancelAnimationFrame:n=>frames.delete(n)});
  vm.runInContext(section(source('video.js'),'function scrollPager(', '// A public playlist'),ctx);
  const stop=ctx.scrollPager(scroller,100,async()=>loads++);
  for(let i=0;i<50;i++)scroller.handlers.scroll();assert.equal(frames.size,1);assert.equal(reads,0);
  const run=async()=>{const q=[...frames.values()];frames.clear();for(const f of q)await f();};
  await run();assert.equal(loads,1);assert.equal(reads,1);
  scroller.hidden=true;scroller.handlers.scroll();await run();assert.equal(loads,1);
  scroller.hidden=false;scroller.handlers.scroll();stop();await run();assert.equal(loads,1);
});
test('Signal subscription actions share one pending change per channel', async () => {
  let sent=0,release;
  const ctx=vm.createContext({performToggleSub:()=>{sent++;return new Promise(r=>release=r);}});
  vm.runInContext(section(source('video.js'),'const subscriptionJobs', 'async function performToggleSub'),ctx);
  const a=ctx.toggleSub({id:'channel'}),b=ctx.toggleSub({id:'channel'});assert.equal(sent,1);assert.equal(a,b);release();await a;await flush();
  const c=ctx.toggleSub({id:'channel'});assert.equal(sent,2);release();await c;
});
test('Signal effect driver stops scheduling as soon as its surface is inactive', () => {
  let frames=0,paints=0,live=true;const ctx=vm.createContext({cl:x=>Math.max(0,Math.min(1,x)),performance:{now:()=>20},requestAnimationFrame:()=>++frames,cancelAnimationFrame(){}});
  vm.runInContext(section(source('motion.js'),'  function makeAnim(', '  const prefs'),ctx);
  const anim=ctx.makeAnim(500,()=>paints++,null,()=>{},()=>live);anim.set(1);assert.equal(frames,1);live=false;anim.step(40);assert.equal(frames,1);assert.equal(paints,1);assert.equal(anim.raf,0);
});
