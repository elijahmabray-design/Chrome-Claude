// Settings: chess.com account, coach connection (direct key or Iron Flag server), engine depth.
import { h, clear, toast, nav } from '../ui.js';
import { settings, saveSettings } from '../store.js';
import { ask, provider } from '../coach.js';
import { listModels } from '../ollama.js';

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
        h('h3', {}, 'Coach'),
        h('div', { class: 'seg' }, [['builtin', 'Built-in'], ['ollama', 'Iron Flag AI'], ['claude', 'Claude (18+)']].map(([k, label]) =>
          h('button', { class: provider() === k ? 'on' : '', onclick: () => { settings.provider = k; saveSettings(); render(); } }, label))),
        provider() === 'builtin' ? [
          h('p', { class: 'muted' }, 'Free and offline, no account. Explains moves, games and openings from Stockfish analysis and pattern checks (hanging pieces, forks, missed wins and mates). It can\'t answer typed questions.'),
        ] : provider() === 'ollama' ? [
          h('p', { class: 'muted' }, 'A free open AI model running in Ollama on Iron Flag. No account anywhere. You can type questions, and the coach also gets the built-in analysis so it sticks to the facts. Your phone must reach Iron Flag (same Wi-Fi, or Tailscale when you are out).'),
          field('Iron Flag address', 'ollamaUrl', { placeholder: '192.168.1.50  or  ironflag:11434' }, 'Iron Flag\'s IP address or Tailscale name. Port 11434 is added if you leave it out.'),
          field('Model', 'ollamaModel', { placeholder: 'qwen3:4b' }, 'Must be installed on Iron Flag (ollama pull <model>). qwen3:4b suits most PCs; qwen3:8b is smarter if Iron Flag has a graphics card or 16 GB+ RAM.'),
          h('button', { onclick: testOllama }, 'Check Iron Flag'),
        ] : [
          h('p', { class: 'error' }, 'Anthropic requires the person using a Claude API key to be 18 or older.'),
          h('p', { class: 'muted' }, 'Paste a Claude API key, or point the app at the Claude coach server on Iron Flag so the key stays there.'),
          field('Claude API key', 'apiKey', { type: 'password', placeholder: 'sk-ant-…' }),
          field('Iron Flag Claude server (optional)', 'serverUrl', { type: 'url', placeholder: 'http://ironflag:8787' }, 'If set, this is used instead of the API key above.'),
          field('Iron Flag access token', 'serverToken', { type: 'password' }),
        ],
        provider() !== 'builtin' ? h('button', { onclick: test }, 'Test coach') : null,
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

  async function testOllama() {
    root.querySelectorAll('input').forEach((i) => i.dispatchEvent(new Event('change')));
    if (!settings.ollamaUrl) return toast('Enter the Iron Flag address first');
    toast('Contacting Iron Flag…');
    try {
      const models = await listModels(settings.ollamaUrl);
      const want = settings.ollamaModel || 'qwen3:4b';
      const has = models.some((m) => m === want || m === want + ':latest');
      if (!models.length) toast('✗ Ollama is running but has no models. On Iron Flag run: ollama pull ' + want, 7000);
      else if (!has) toast(`✗ "${want}" isn't installed. Installed: ${models.join(', ')}`, 7000);
      else toast(`✓ Iron Flag is ready (${want})`, 4000);
    } catch (e) {
      toast(`✗ Can't reach Ollama at ${settings.ollamaUrl}: ${e.message}`, 7000);
    }
  }

  render();
  return { root, onShow: render };
}
