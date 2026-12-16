// Small localStorage-backed settings/state.
const KEY = 'coach.settings.v1';

export const settings = Object.assign(
  {
    username: '',
    provider: 'builtin', // 'builtin' (offline) | 'ollama' (Iron Flag AI) | 'claude'
    ollamaUrl: '',
    ollamaModel: 'qwen3:4b',
    apiKey: '',
    serverUrl: '', // optional: Iron Flag coach server, e.g. http://ironflag:8787
    serverToken: '',
    depth: 12,
  },
  safeParse(localStorage.getItem(KEY)) || {},
);

export function saveSettings() {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

export function load(key, fallback) {
  const v = safeParse(localStorage.getItem('coach.' + key));
  return v == null ? fallback : v;
}

export function save(key, value) {
  try {
    localStorage.setItem('coach.' + key, JSON.stringify(value));
  } catch (e) {
    console.warn('save failed', key, e);
  }
}

function safeParse(s) {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}
