/**
 * Email HTML sanitiser for the reader. Allowlist-based: scripts, forms, frames, event handlers and javascript: URLs are
 * removed. Remote images are blocked by default (tracking pixels) and reported so the UI can offer "Load images".
 * The result is shown in a sandboxed iframe (no scripts, no same-origin) with a CSP that blocks all network access
 * unless remote images were allowed; this file is the first of those two layers.
 */
const ALLOWED = new Set(('a abbr address b bdi bdo big blockquote br caption center cite code col colgroup dd del dfn div dl dt em font ' +
  'h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q s samp small span strike strong sub sup table tbody td tfoot th thead tr tt u ul wbr html head body style title').split(' '));
const DROP_WITH_CONTENT = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select', 'textarea', 'link', 'meta', 'base', 'svg', 'math', 'template', 'noscript', 'audio', 'video', 'source', 'track', 'canvas']);
const URL_ATTRS = new Set(['href', 'src', 'background', 'cite', 'poster']);

export interface SanitizeResult { html: string; blockedImages: number; links: number }

export function sanitizeEmailHtml(html: string, opts: { allowRemoteImages?: boolean } = {}): SanitizeResult {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let blockedImages = 0, links = 0;
  const walk = (el: Element) => {
    for (const child of [...el.children]) {
      const tag = child.tagName.toLowerCase();
      if (DROP_WITH_CONTENT.has(tag)) { child.remove(); continue; }
      if (!ALLOWED.has(tag)) { walk(child); child.replaceWith(...child.childNodes); continue; }
      for (const attr of [...child.attributes]) {
        const n = attr.name.toLowerCase(); const v = attr.value.trim();
        if (n.startsWith('on') || n === 'srcset' || n === 'formaction' || n === 'xmlns' || n.includes(':')) { child.removeAttribute(attr.name); continue; }
        if (n === 'style') { child.setAttribute('style', cleanCss(v, !!opts.allowRemoteImages)); continue; }
        if (URL_ATTRS.has(n)) {
          const lower = v.toLowerCase().replace(/[\s\u0000-\u001f]/g, '');
          if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || (lower.startsWith('data:') && !lower.startsWith('data:image/'))) { child.removeAttribute(attr.name); continue; }
          if ((n === 'src' || n === 'background') && /^(https?:)?\/\//.test(lower) && !opts.allowRemoteImages) {
            child.setAttribute(`data-blocked-${n}`, v); child.removeAttribute(attr.name); blockedImages++; continue;
          }
        }
      }
      if (tag === 'a' && child.getAttribute('href')) { links++; child.setAttribute('target', '_blank'); child.setAttribute('rel', 'noopener noreferrer'); }
      if (tag === 'style') child.textContent = cleanCss(child.textContent ?? '', !!opts.allowRemoteImages);
      walk(child);
    }
  };
  walk(doc.documentElement);
  return { html: doc.body ? `${doc.head?.querySelector('style') ? [...doc.head.querySelectorAll('style')].map(s => s.outerHTML).join('') : ''}${doc.body.innerHTML}` : '', blockedImages, links };
}

function cleanCss(css: string, allowRemote: boolean) {
  let out = css.replace(/expression\s*\(/gi, '').replace(/@import[^;]*;?/gi, '').replace(/behavior\s*:/gi, '').replace(/-moz-binding/gi, '');
  if (!allowRemote) out = out.replace(/url\(\s*(['"]?)(?!data:)[^)]*\1\s*\)/gi, 'none');
  return out;
}

export function textToHtml(text: string) {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="white-space:pre-wrap">${esc.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</div>`;
}

/** The full document placed in the reader iframe's srcdoc. */
export function readerDocument(bodyHtml: string, theme: { fg: string; bg: string; link: string }, allowRemoteImages: boolean) {
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data: ${allowRemoteImages ? 'https: http:' : ''}; font-src data:`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">` +
    `<style>html,body{margin:0;padding:0;background:${theme.bg};color:${theme.fg};font:15px/1.45 -apple-system,"Segoe UI",system-ui,sans-serif;word-wrap:break-word;overflow-wrap:anywhere}` +
    `body{padding:4px 2px 24px}a{color:${theme.link}}img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 8px;padding-left:10px;border-left:3px solid #8884}pre{white-space:pre-wrap}</style>` +
    `</head><body>${bodyHtml}</body></html>`;
}
