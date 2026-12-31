/**
 * Makes an email's HTML safe to show. The result goes into a sandboxed frame that cannot run
 * scripts, and a content policy inside the frame blocks every network request except images
 * once the person taps "Show images".
 */
const DROP = 'script,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,link,meta,base,audio,video,source,track,svg,math,noscript,template';

export function sanitizeEmail(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(DROP).forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'src' || name === 'xlink:href' || name === 'action') && /^(javascript|vbscript|data:text\/html)/.test(value.replace(/\s+/g, ''))) el.removeAttribute(attr.name);
    }
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  });
  const styles = [...doc.querySelectorAll('style')].map((s) => s.textContent || '').join('\n').replace(/@import[^;]+;/gi, '');
  doc.querySelectorAll('style').forEach((s) => s.remove());
  return `<style>${styles.replace(/<\/style/gi, '')}</style>${doc.body ? doc.body.innerHTML : ''}`;
}

/** The complete document for the sandboxed frame. */
export function emailFrame(html: string, showImages: boolean, dark: boolean): string {
  const img = showImages ? 'img-src https: data:;' : 'img-src data:;';
  const base = `html{color-scheme:${dark ? 'dark' : 'light'}}body{margin:0;padding:0 2px;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; ${img}"><base target="_blank"><style>${base}</style></head><body>${sanitizeEmail(html)}</body></html>`;
}

export function hasRemoteImages(html: string): boolean {
  return /<img[^>]+src\s*=\s*["']?https?:/i.test(html) || /url\(\s*["']?https?:/i.test(html);
}
