// Coach chat: free conversation with the AI coach; other screens send questions here.
import { h, clear, toast, nav } from '../ui.js';
import { ask, contextBlock, renderMarkdown, CoachSetupError } from '../coach.js';
import { settings } from '../store.js';
import { currentRating } from './home.js';

export function createCoach() {
  const root = h('div', { class: 'view coach' });
  const log = h('div', { class: 'chat-log' });
  const input = h('textarea', { rows: 2, placeholder: 'Ask your coach anything…' });
  const sendBtn = h('button', { class: 'primary' }, 'Send');
  /** @type {{role:'user'|'assistant', content:string, shown?:string}[]} */
  let messages = [];
  let busy = null; // AbortController

  const quick = [
    'What should I study this week to gain rating?',
    'Give me a simple opening repertoire for my level.',
    'Quiz me: give me a tactic to solve (describe the position in FEN).',
    'How do I stop blundering pieces?',
  ];

  function bubble(role, html) {
    const b = h('div', { class: 'msg ' + role, html });
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
    return b;
  }

  function renderAll() {
    clear(log);
    if (!messages.length) {
      log.appendChild(h('div', { class: 'card' },
        h('h2', {}, '🎓 Your coach'),
        h('p', { class: 'muted' }, 'Ask anything, or use the 🎓 buttons on Review, Openings and Play — the coach gets the position and Stockfish analysis automatically.'),
        !settings.geminiKey && !settings.apiKey && !settings.serverUrl ? h('p', {}, h('span', { class: 'error' }, 'One-time setup: '), 'add your free Google Gemini key in ', h('button', { class: 'link', onclick: () => nav.go('settings') }, '⚙ Settings'), ' (about a minute).') : null,
        h('div', { class: 'quick' }, quick.map((q) => h('button', { class: 'chip', onclick: () => send(q) }, q))),
      ));
    }
    for (const m of messages) bubble(m.role, m.role === 'user' ? escape(m.shown || m.content) : renderMarkdown(m.content));
  }

  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');

  /**
   * Send a question to the coach. `context` is an object of facts (position, engine data) that is
   * passed to the model but not shown in the chat bubble.
   */
  async function send(text, context = null) {
    text = (text || '').trim();
    if (!text) return;
    if (busy) busy.abort();
    nav.go('coach');
    const ctx = context || (messages.length ? null : { Student: settings.username, Rating: currentRating() });
    const content = (ctx ? contextBlock(ctx) : '') + text;
    // Never send two user turns in a row (e.g. after an error).
    if (messages.length && messages[messages.length - 1].role === 'user') messages.pop();
    messages.push({ role: 'user', content, shown: text + (context ? '\n📎 position & engine analysis attached' : '') });
    renderAll();
    const out = bubble('assistant', '<span class="typing">Thinking…</span>');
    busy = new AbortController();
    const mine = busy;
    try {
      const reply = await ask(messages.map(({ role, content }) => ({ role, content })), {
        signal: busy.signal,
        onText: (_d, snap) => {
          out.innerHTML = renderMarkdown(snap);
          log.scrollTop = log.scrollHeight;
        },
      });
      messages.push({ role: 'assistant', content: reply });
      out.innerHTML = renderMarkdown(reply);
    } catch (e) {
      if (mine.signal.aborted) return;
      out.innerHTML = `<span class="error">${escape(e.message)}</span>`;
      if (e instanceof CoachSetupError || /Settings/.test(e.message)) {
        out.appendChild(h('button', { onclick: () => nav.go('settings') }, 'Open Settings'));
      }
    } finally {
      if (busy === mine) busy = null;
    }
  }

  sendBtn.onclick = () => {
    const t = input.value;
    input.value = '';
    send(t);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendBtn.click();
    }
  });

  root.append(
    h('div', { class: 'chat-head' }, h('b', {}, 'Coach'), h('button', { class: 'link', onclick: () => { if (busy) busy.abort(); messages = []; renderAll(); toast('New conversation'); } }, 'New chat')),
    log,
    h('div', { class: 'chat-input' }, input, sendBtn),
  );
  renderAll();
  return { root, send, onShow: renderAll };
}
