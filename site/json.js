// Colors JSON. The build uses it for the pages, and the home page for its live log.
export const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const TOKEN = /("(?:[^"\\]|\\.)*")(?=(\s*:)?)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?!\w))|\b(true|false|null)\b|[{}[\],:]+/g;

/** JSON text as HTML. A piece of JSON will do, and anything else in it is left plain. */
export function json(text) {
  let html = '', done = 0;
  for (const m of text.matchAll(TOKEN)) {
    const [token, string, colon, number, word] = m;
    const kind = string ? (colon ? 'key' : 'str') : number ? 'num' : word ? 'word' : 'mark';
    // A long line may break after a comma.
    const inner = kind === 'mark' ? token.replaceAll(',', ',<wbr>') : escape(token);
    html += `${escape(text.slice(done, m.index))}<span class="j-${kind}">${inner}</span>`;
    done = m.index + token.length;
  }
  return html + escape(text.slice(done));
}
