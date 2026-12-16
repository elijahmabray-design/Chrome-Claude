// Free coach: Google Gemini API (free tier; key from aistudio.google.com, no billing needed).
// Free-tier model names and daily limits change often, so instead of hard-coding one model we
// ask Google which models this key can use, prefer the best free text models, and fall through
// to the next one when a model's free quota is used up (HTTP 429).
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const EXHAUSTED_KEY = 'coach.gemini.exhausted'; // model -> day it ran out

let modelCache = null; // { key, models: string[] }

export class GeminiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function call(path, key, init = {}) {
  const r = await fetch(BASE + path, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key, ...(init.headers || {}) },
  });
  if (!r.ok) {
    let msg = `Gemini error ${r.status}`;
    try {
      const j = await r.json();
      if (j.error?.message) msg = j.error.message;
    } catch {}
    throw new GeminiError(msg, r.status);
  }
  return r;
}

function score(name) {
  // higher is better; skip anything that isn't a general text model
  const n = name.toLowerCase();
  if (/(image|tts|audio|live|embedding|aqa|vision|robotics|computer|veo|imagen|nano|lyria|genie|omni|native)/.test(n)) return -1;
  let s = 0;
  const ver = parseFloat((n.match(/(\d+(?:\.\d+)?)/) || [])[1] || '0');
  if (n.includes('gemini') && n.includes('flash') && !n.includes('lite')) s = 300;
  else if (n.includes('gemini') && n.includes('flash-lite')) s = 200;
  else if (n.includes('gemma')) s = 100;
  else return -1;
  s += ver * 10;
  if (/(preview|exp)/.test(n)) s -= 5;
  if (/\d{3}$/.test(n)) s -= 1; // pinned snapshots after the alias
  return s;
}

export async function listModels(key) {
  if (modelCache && modelCache.key === key) return modelCache.models;
  const r = await call('/models?pageSize=200', key);
  const j = await r.json();
  const models = (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .map((name) => ({ name, s: score(name) }))
    .filter((m) => m.s > 0)
    .sort((a, b) => b.s - a.s)
    .map((m) => m.name);
  if (!models.length) throw new GeminiError('No free Gemini text models are available for this key.', 404);
  modelCache = { key, models };
  return models;
}

const today = () => new Date().toISOString().slice(0, 10);
function exhausted() {
  try {
    const m = JSON.parse(localStorage.getItem(EXHAUSTED_KEY) || '{}');
    for (const k of Object.keys(m)) if (m[k] !== today()) delete m[k];
    return m;
  } catch {
    return {};
  }
}
function markExhausted(model) {
  const m = exhausted();
  m[model] = today();
  localStorage.setItem(EXHAUSTED_KEY, JSON.stringify(m));
}

/**
 * Stream a reply. messages: [{role:'user'|'assistant', content:string}]
 * @returns {Promise<{text:string, model:string}>}
 */
export async function askGemini(key, system, messages, { onText, signal } = {}) {
  const models = await listModels(key);
  const done = exhausted();
  const order = [...models.filter((m) => !done[m]), ...models.filter((m) => done[m])];
  const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  let lastErr = null;
  for (const model of order.slice(0, 6)) {
    // Gemma models don't accept a separate system instruction: fold it into the first turn.
    const gemma = model.toLowerCase().includes('gemma');
    const body = gemma
      ? { contents: [{ role: 'user', parts: [{ text: system + '\n\n' + contents[0].parts[0].text }] }, ...contents.slice(1)] }
      : { systemInstruction: { parts: [{ text: system }] }, contents };
    body.generationConfig = { maxOutputTokens: 4096 };
    let r;
    try {
      r = await call(`/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, key, {
        method: 'POST',
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = e;
      if (e.status === 429) {
        markExhausted(model);
        continue;
      }
      if (e.status === 404 || e.status === 400 && /not (found|supported)|developer instruction/i.test(e.message)) continue;
      throw e;
    }
    let text = '';
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        try {
          const j = JSON.parse(line.slice(5));
          const parts = j.candidates?.[0]?.content?.parts || [];
          const delta = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
          if (delta) {
            text += delta;
            onText?.(delta, text);
          }
        } catch {}
      }
    }
    if (!text) {
      lastErr = new GeminiError('The free coach returned an empty answer.', 0);
      continue;
    }
    return { text, model };
  }
  if (lastErr && lastErr.status === 429) {
    throw new GeminiError("You've used today's free coach replies. They reset daily — or add a Claude key in Settings for unlimited coaching.", 429);
  }
  throw lastErr || new GeminiError('Free coach unavailable right now.', 0);
}

export function describeGeminiError(e) {
  if (e.status === 400 && /api key/i.test(e.message)) return 'Google rejected the Gemini key (check Settings).';
  if (e.status === 403) return 'This Gemini key is not allowed to use the API (check it in Google AI Studio).';
  if (e instanceof TypeError) return 'No connection to the free coach. Check your internet.';
  return e.message;
}
