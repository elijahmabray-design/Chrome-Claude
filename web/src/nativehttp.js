// HTTP for talking to Iron Flag. Inside the Android app requests go through the native layer
// (window.NativeHttp), which avoids WebView CORS, mixed-content and local-network restrictions.
// In a normal browser it falls back to fetch().
const pending = new Map();
let seq = 0;

window.__nativeHttp = (id, type, data) => {
  const p = pending.get(id);
  if (!p) return;
  if (type === 'status') p.status = +data;
  else if (type === 'chunk') {
    p.body += data;
    p.onChunk?.(data);
  } else if (type === 'end') {
    pending.delete(id);
    p.resolve({ status: p.status, body: p.body });
  } else if (type === 'error') {
    pending.delete(id);
    p.reject(new TypeError(data || 'Network error'));
  }
};

/**
 * @returns {Promise<{status:number, body:string}>} body is the full response text; onChunk sees it as it streams.
 */
export function httpRequest(url, { method = 'GET', headers = {}, body = null, signal, onChunk } = {}) {
  if (!window.NativeHttp) return fetchFallback(url, { method, headers, body, signal, onChunk });
  return new Promise((resolve, reject) => {
    const id = 'r' + ++seq;
    pending.set(id, { onChunk, resolve, reject, status: 0, body: '' });
    signal?.addEventListener('abort', () => {
      if (!pending.has(id)) return;
      pending.delete(id);
      window.NativeHttp.cancel(id);
      reject(new DOMException('Aborted', 'AbortError'));
    });
    window.NativeHttp.request(id, method, url, JSON.stringify(headers), body);
  });
}

async function fetchFallback(url, { method, headers, body, signal, onChunk }) {
  const r = await fetch(url, { method, headers, body, signal });
  let text = '';
  if (r.body) {
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const s = dec.decode(value, { stream: true });
      text += s;
      onChunk?.(s);
    }
  }
  return { status: r.status, body: text };
}
