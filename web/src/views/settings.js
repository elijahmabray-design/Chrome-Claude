// Settings: chess.com account, coach connection (direct key or Iron Flag server), engine depth.
import { h, clear, toast, nav } from '../ui.js';
import { settings, saveSettings } from '../store.js';
import { ask, provider } from '../coach.js';

export function createSettings() {
  const root = h('div', { class: 'view settings' });

  function field(label, key, attrs = {}, help) {
    const input = h('input', { value: settings[key] ?? '', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', ...attrs });
    input.addEventListener('change', () => {
      settings[key] = attrs.type === 'number' ? +input.value : input.value.trim();
      saveSettings();
    });
    return h('label', { class: 'field' }, h('span', {}, label), input, help ? h('small', { class: 'muted' }, help) : null);
  }

  function render() {
    clear(root,
      h('h2', {}, '⚙ Settings'),
      h('div', { class: 'card' },
        h('h3', {}, 'chess.com'),
        field('Username', 'username', {}, 'Public games and ratings only — no password.'),
        h('button', { onclick: () => { saveSettings(); nav.views.home.refresh(true); nav.go('home'); } }, 'Reload my games'),
      ),
      h('div', { class: 'card' },
        h('h3', {}, 'AI coach'),
        h('div', { class: 'seg' }, [['gemini', 'Free (Google Gemini)'], ['claude', 'Claude (paid)']].map(([k, label]) =>
          h('button', { class: provider() === k ? 'on' : '', onclick: () => { settings.provider = k; saveSettings(); render(); } }, label))),
        provider() === 'gemini' ? [
          h('p', { class: 'muted' }, 'Free with your Google account, no card needed. Tap the button below, sign in, press "Create API key", copy it, and paste it here.'),
          h('a', { class: 'btnlink', href: 'https://aistudio.google.com/apikey' }, '🔑 Get my free key (opens Google AI Studio)'),
          field('Gemini API key', 'geminiKey', { type: 'password', placeholder: 'AIza…' }),
          h('small', { class: 'muted' }, 'The free tier has a daily limit; the app switches between Google’s free models automatically. Google may use free-tier prompts to improve its products.'),
        ] : [
          h('p', { class: 'muted' }, 'Option A: paste a Claude API key from console.anthropic.com — stored only on this phone. Option B: run the coach server on Iron Flag so the key never lives on your phone.'),
          field('Claude API key', 'apiKey', { type: 'password', placeholder: 'sk-ant-…' }),
          field('Iron Flag coach server (optional)', 'serverUrl', { type: 'url', placeholder: 'http://ironflag:8787' }, 'If set, this is used instead of the API key above.'),
          field('Iron Flag access token', 'serverToken', { type: 'password' }),
        ],
        h('button', { onclick: test }, 'Test coach connection'),
      ),
      h('div', { class: 'card' },
        h('h3', {}, 'Engine'),
        field('Analysis depth (8–20)', 'depth', { type: 'number', min: 8, max: 20 }, 'Higher is stronger but slower on the phone. 12 is a good balance.'),
      ),
      h('p', { class: 'muted small' }, 'Stockfish 19 (GPLv3) · openings from lichess-org/chess-openings (CC0) · pieces by Colin M.L. Burnett (CC BY-SA 3.0).'),
    );
  }

  async function test() {
    root.querySelectorAll('input').forEach((i) => i.dispatchEvent(new Event('change')));
    toast('Contacting coach…');
    try {
      const r = await ask([{ role: 'user', content: 'Reply with exactly: Coach ready ♞' }], { effort: 'low' });
      toast('✓ ' + r.slice(0, 60), 4000);
    } catch (e) {
      toast('✗ ' + e.message, 6000);
    }
  }

  render();
  return { root, onShow: render };
}
