// The AI chess coach: Claude, called straight from the phone (your own API key)
// or through your Iron Flag coach server (key stays on that machine).
import Anthropic from '@anthropic-ai/sdk';
import { settings } from './store.js';
import { askOllama } from './ollama.js';

const MODEL = 'claude-opus-5-5';

const SYSTEM = `You are a warm, sharp chess coach inside a phone app. Your student plays on chess.com.

How to coach:
- Match the student's level (their chess.com rating is given in the context when known). Below ~1200 focus on blunder checks, piece safety, basic tactics and opening principles; 1200-1800 add plans, pawn structure and typical tactical motifs; above that go deeper.
- Ground concrete claims in the engine data supplied in <context> (Stockfish evals are from White's point of view, in pawns). Never invent engine evaluations or lines. If you need a line the engine did not give, say it is your own suggestion.
- Use standard algebraic notation (e.g. Nf3, exd5, O-O) and move numbers.
- Explain the *idea* behind moves: what each side wants, what was missed, and a simple rule of thumb to remember.
- The screen is small: keep answers tight. Short paragraphs, bullets where helpful, bold the key takeaway. No tables.
- When teaching openings, give the main line, the plans behind it, the common traps, and what to do when the opponent deviates.
- End with one concrete thing to practise when it fits.`;

export class CoachSetupError extends Error {}

/** Which coach is active: 'builtin' (offline, default), 'ollama' (Iron Flag AI) or 'claude'. */
export function provider() {
  return ['builtin', 'ollama', 'claude'].includes(settings.provider) ? settings.provider : 'builtin';
}

const SMALL_MODEL_NOTE = `

You run on a small model, so lean on the facts you are given: <context> may include a "Built-in analysis" section computed by Stockfish and verified pattern checks. Treat it as correct, explain it in friendly words, and do not invent other moves or evaluations.`;

function client() {
  if (settings.serverUrl) {
    return new Anthropic({
      apiKey: settings.serverToken || 'iron-flag',
      baseURL: settings.serverUrl.replace(/\/+$/, ''),
      dangerouslyAllowBrowser: true,
      maxRetries: 1,
    });
  }
  if (!settings.apiKey) {
    throw new CoachSetupError('Add a Claude API key (or your Iron Flag coach server) in Settings to use the coach.');
  }
  return new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });
}

/**
 * Stream a coach reply.
 * @param {import('@anthropic-ai/sdk').default.Beta.BetaMessageParam[]} messages
 * @param {{onText?: (delta:string, snapshot:string)=>void, signal?: AbortSignal, effort?: string}} opts
 * @returns {Promise<string>} the full reply text
 */
export async function ask(messages, opts = {}) {
  if (provider() === 'ollama') {
    if (!settings.ollamaUrl) throw new CoachSetupError('Add the Iron Flag address in Settings to use the Iron Flag AI coach.');
    try {
      return await askOllama(settings.ollamaUrl, settings.ollamaModel || 'qwen3:4b', SYSTEM + SMALL_MODEL_NOTE, messages, opts);
    } catch (e) {
      if (opts.signal?.aborted || e.name === 'AbortError') throw new Error('Stopped.');
      if (e instanceof TypeError) throw new Error(`Can't reach Iron Flag at ${settings.ollamaUrl}. Is it on, is Ollama running, and is your phone on the same network (or Tailscale)?`);
      throw e;
    }
  }
  return askClaude(messages, opts);
}

async function askClaude(messages, { onText, signal, effort = 'medium' } = {}) {
  const c = client();
  try {
    const stream = c.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort },
        system: SYSTEM,
        messages,
      },
      { signal },
    );
    if (onText) stream.on('text', onText);
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') {
      return "Sorry — I can't help with that one. Try asking about the position a different way.";
    }
    return final.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');
  } catch (err) {
    if (err instanceof CoachSetupError) throw err;
    throw new Error(describeError(err));
  }
}

function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) {
    return settings.serverUrl ? 'Iron Flag server rejected the access token (check Settings).' : 'Claude rejected the API key (check Settings).';
  }
  if (err instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use the coach model.';
  if (err instanceof Anthropic.RateLimitError) return 'Rate limited by Claude — wait a moment and try again.';
  if (err instanceof Anthropic.APIConnectionError) {
    return settings.serverUrl ? `Can't reach the coach server at ${settings.serverUrl}. Is Iron Flag up and reachable from your phone?` : 'No connection to Claude. Check your internet.';
  }
  if (err instanceof Anthropic.APIUserAbortError) return 'Stopped.';
  if (err instanceof Anthropic.APIError) return `Claude error ${err.status ?? ''}: ${err.message}`;
  return err?.message || String(err);
}

/** Build a <context> block to prepend to a user message. */
export function contextBlock(parts) {
  const lines = Object.entries(parts)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}: ${v}`);
  return lines.length ? `<context>\n${lines.join('\n')}\n</context>\n\n` : '';
}

// ---- tiny, safe markdown renderer for coach replies ----------------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
}

export function renderMarkdown(md) {
  const out = [];
  let list = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^#{1,6}\s+(.*)/))) {
      closeList();
      out.push(`<h4>${inline(m[1])}</h4>`);
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) {
      if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if (!line.trim()) {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return out.join('');
}
