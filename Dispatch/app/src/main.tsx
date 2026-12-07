import { render } from 'preact';
import { useEffect, useState } from 'preact/compat';
import { boot, type AppContext } from './ui/shared/app';
import { Desktop } from './ui/desktop/Desktop';
import { Mobile } from './ui/mobile/Mobile';
import { detectHost } from './ui/shared/host';
import './ui/shared/base.css';
import './ui/desktop/desktop.css';
import './ui/mobile/mobile.css';

function pickLayout(): 'desktop' | 'mobile' {
  const forced = new URLSearchParams(location.search).get('layout');
  if (forced === 'mobile' || forced === 'desktop') return forced;
  const host = detectHost().kind;
  if (host === 'ios') return 'mobile';
  if (host === 'windows') return 'desktop';
  return matchMedia('(max-width: 700px)').matches ? 'mobile' : 'desktop';
}

function Root() {
  const layout = pickLayout();
  const [demo, setDemo] = useState(() => localStorage.getItem('dispatch.demo') === '1');
  const [ctx, setCtx] = useState<AppContext>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    let live = true; setCtx(undefined);
    boot(demo).then(c => { if (live) { setCtx(c); void c.engine.syncAll().catch(() => undefined); } }, e => setErr(String(e?.message ?? e)));
    return () => { live = false; };
  }, [demo]);
  const toggle = (d: boolean) => { localStorage.setItem('dispatch.demo', d ? '1' : '0'); setDemo(d); };
  document.documentElement.dataset.layout = layout;
  if (err) return <div class="boot-error">Dispatch couldn't start: {err}</div>;
  if (!ctx) return <div class="boot"><span class="brand-mark">D</span></div>;
  return layout === 'mobile' ? <Mobile ctx={ctx} onDemoToggle={toggle} /> : <Desktop ctx={ctx} onDemoToggle={toggle} />;
}

render(<Root />, document.getElementById('root')!);
