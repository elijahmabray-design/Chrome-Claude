import { h, nav, toast } from './ui.js';
import { createHome } from './views/home.js';
import { createReview } from './views/review.js';
import { createOpenings } from './views/openings.js';
import { createPlay } from './views/play.js';
import { createCoach } from './views/coach.js';
import { createSettings } from './views/settings.js';
import { sanList } from './openings.js';
import { state as home } from './views/home.js';
import { settings } from './store.js';

const TABS = [
  ['home', '🏠', 'Home'],
  ['review', '🔍', 'Review'],
  ['openings', '📖', 'Openings'],
  ['play', '♟', 'Play'],
  ['coach', '🎓', 'Coach'],
];

const main = document.getElementById('main');
const tabbar = document.getElementById('tabbar');
document.getElementById('gear').onclick = () => nav.go('settings');

const views = {
  home: createHome(),
  review: createReview(),
  openings: createOpenings(),
  play: createPlay(),
  coach: createCoach(),
  settings: createSettings(),
};
nav.views = views;
for (const v of Object.values(views)) {
  v.root.classList.add('hidden');
  main.appendChild(v.root);
}

let current = null;
const history = [];
nav.go = (tab, { back = false } = {}) => {
  if (!views[tab]) return;
  if (current === tab) return views[tab].onShow?.();
  if (current && !back) history.push(current);
  if (current) views[current].root.classList.add('hidden');
  current = tab;
  views[tab].root.classList.remove('hidden');
  views[tab].onShow?.();
  for (const b of tabbar.children) b.classList.toggle('on', b.dataset.tab === tab);
  main.scrollTop = 0;
};

for (const [k, icon, label] of TABS) {
  tabbar.appendChild(h('button', { 'data-tab': k, onclick: () => nav.go(k) }, h('span', {}, icon), h('small', {}, label)));
}
nav.go('home');

// Android back button: return true if we handled it.
window.appBack = () => {
  const prev = history.pop();
  if (prev) {
    nav.go(prev, { back: true });
    return true;
  }
  return false;
};

// Text shared into the app (e.g. chess.com → Share → PGN or link).
window.onSharedText = async (text) => {
  text = String(text || '');
  if (/\[Event |\b1\.\s*[a-hNBRQKO]/.test(text) && sanList(text).length) {
    if (views.review.openPgn(text)) return;
  }
  const m = text.match(/chess\.com\/(?:[a-z]+\/)?game\/(?:live\/|daily\/)?(\d+)/i);
  if (m) {
    if (!settings.username) return toast('Connect your chess.com username first, then share again.');
    if (!home.games.length) await views.home.refresh();
    const g = home.games.find((x) => x.url && x.url.endsWith('/' + m[1]));
    if (g) return views.review.openGame(g);
    return toast("Couldn't find that game in your recent games — share it as PGN instead.", 5000);
  }
  views.coach.send(text);
};
if (window.__pendingShare) window.onSharedText(window.__pendingShare);

document.addEventListener('keydown', (e) => views[current]?.keys?.(e.key));
