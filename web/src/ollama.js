// Iron Flag AI coach: a free, open model (e.g. Qwen3, Apache-2.0) running in Ollama on Iron Flag.
// No account anywhere: the phone talks straight to Ollama's API on your own machine.
import { httpRequest } from './nativehttp.js';

const base = (url) => {
  let u = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(u)) u = 'http://' + u;
  if (!/:\d+$/.test(u.replace(/^https?:\/\//, ''))) u += ':11434';
  return u;
};

function errorText(status, body, model) {
  let msg = '';
  try {
    msg = JSON.parse(body).error || '';
  } catch {}
  if (status === 404 && /model/i.test(msg)) return `The model "${model}" isn't installed on Iron Flag yet. On Iron Flag run: ollama pull ${model}`;
  return msg ? `Iron Flag AI: ${msg}` : `Iron Flag AI error ${status}`;
}

/** Installed model names. */
export async function listModels(url, signal) {
  const r = await httpRequest(base(url) + '/api/tags', { signal });
  if (r.status !== 200) throw new Error(errorText(r.status, r.body));
  return (JSON.parse(r.body).models || []).map((m) => m.name);
}

/**
 * Stream a chat reply. messages: [{role:'user'|'assistant', content}]
 * @returns {Promise<string>}
 */
export async function askOllama(url, model, system, messages, { onText, signal } = {}) {
  let buf = '';
  let raw = '';
  const visible = () => raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trimStart();
  const request = (think) => httpRequest(base(url) + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: true,
      // Reasoning goes in message.thinking, which is not shown. With think:false, qwen3:4b
      // writes its reasoning into the answer instead.
      think,
      keep_alive: '30m',
      options: { num_ctx: 8192, temperature: 0.4 },
      messages: [{ role: 'system', content: system }, ...messages],
    }),
    signal,
    onChunk: (s) => {
      buf += s;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const j = JSON.parse(line);
          const delta = j.message?.content || '';
          if (delta) {
            raw += delta;
            onText?.(delta, visible());
          }
        } catch {}
      }
    },
  });
  let r = await request(true);
  // Models without reasoning reject think:true.
  if (r.status === 400 && /does not support thinking/i.test(r.body)) {
    buf = '';
    r = await request(false);
  }
  if (r.status !== 200) throw new Error(errorText(r.status, r.body, model));
  const text = visible().trim();
  if (!text) throw new Error('Iron Flag AI sent an empty answer. Try again, or try a different model in Settings.');
  return text;
}
