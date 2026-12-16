// Coach chat: free conversation with the AI coach; other screens send questions here.
import { h, clear, toast, nav } from '../ui.js';
import { ask, contextBlock, renderMarkdown, CoachSetupError, provider } from '../coach.js';
import { BUILTIN_HELP } from '../localcoach.js';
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

  const builtinQuick = [
    ['Analyse my recent games', () => nav.views.home.coachMe()],
    ['How do I stop blundering?', () => send('How do I stop blundering?', null, () => BLUNDER_TIPS)],
    ['What can the built-in coach do?', () => send('What can you do?', null, () => BUILTIN_HELP)],
  ];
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
    const builtin = provider() === 'builtin';
    input.placeholder = builtin ? 'Built-in coach: use the 🎓 buttons (typing needs Iron Flag AI)' : 'Ask your coach anything…';
    if (!messages.length) {
      log.appendChild(h('div', { class: 'card' },
        h('h2', {}, builtin ? '🎓 Built-in coach' : provider() === 'ollama' ? '🎓 Iron Flag AI coach' : '🎓 Your coach'),
        h('p', { class: 'muted' }, builtin
          ? 'Works offline. Tap a 🎓 button on Review, Openings or Play, or pick one below. To type your own questions, set up the Iron Flag AI coach in ⚙ Settings.'
          : 'Ask anything, or use the 🎓 buttons on Review, Openings and Play — the coach gets the position and Stockfish analysis automatically.'),
        h('div', { class: 'quick' }, builtin
          ? builtinQuick.map(([q, fn]) => h('button', { class: 'chip', onclick: fn }, q))
          : quick.map((q) => h('button', { class: 'chip', onclick: () => send(q) }, q))),
      ));
    }
    for (const m of messages) bubble(m.role, m.role === 'user' ? escape(m.shown || m.content) : renderMarkdown(m.content));
  }

  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');

  /**
   * Send a question to the coach. `context` is an object of facts (position, engine data) that is
   * passed to the model but not shown in the chat bubble. `local` builds the built-in coach's
   * answer (markdown); it is also handed to the AI coach as verified facts.
   */
  async function send(text, context = null, local = null) {
    text = (text || '').trim();
    if (!text) return;
    if (busy) busy.abort();
    nav.go('coach');
    let localMd = null;
    if (local) {
      try {
        localMd = local();
      } catch (e) {
        console.warn('built-in coach failed', e);
      }
    }
    if (provider() === 'builtin') {
      if (messages.length && messages[messages.length - 1].role === 'user') messages.pop();
      messages.push({ role: 'user', content: text, shown: text, local: true });
      messages.push({ role: 'assistant', local: true, content: localMd || "The built-in coach can't answer typed questions — it explains positions, moves, games and openings from the 🎓 buttons. To chat in your own words, set up the Iron Flag AI coach in ⚙ Settings.\n\n" + BUILTIN_HELP });
      renderAll();
      return;
    }
    let ctx = context || (messages.length ? null : { Student: settings.username, Rating: currentRating() });
    if (localMd) ctx = { ...(ctx || {}), 'Built-in analysis': '\n' + localMd };
    const content = (ctx ? contextBlock(ctx) : '') + text;
    // Never send two user turns in a row (e.g. after an error).
    if (messages.length && messages[messages.length - 1].role === 'user') messages.pop();
    messages.push({ role: 'user', content, shown: text + (context ? '\n📎 position & engine analysis attached' : '') });
    renderAll();
    const out = bubble('assistant', '<span class="typing">Thinking…</span>');
    busy = new AbortController();
    const mine = busy;
    try {
      // Built-in answers stay on screen but aren't sent; small models get a short history.
      let history = messages.filter((m) => !m.local).map(({ role, content }) => ({ role, content }));
      if (provider() === 'ollama' && history.length > 7) {
        history = history.slice(-7);
        if (history[0].role !== 'user') history = history.slice(1);
      }
      const reply = await ask(history, {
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

const BLUNDER_TIPS = `Most games below 1500 are decided by one-move blunders, not deep strategy. A routine that works:

1. **After every opponent move**, ask: *what does this move attack, and what does it threaten next?*
2. **Before every one of your moves**, check:
   - **Checks:** every check they could give after your move.
   - **Captures:** every capture they could make. Is the piece defended? Defended enough?
   - **Threats:** anything they could attack twice.
3. **Look for loose pieces.** Undefended pieces get forked; keep pieces protecting each other.
4. **Don't rush in good positions.** Most blunders happen right after things go well.

**Practise:** Play tab → Coach mode on, aim for 10 moves in a row without a flag. Then do the same in Review with your own losses.`;
