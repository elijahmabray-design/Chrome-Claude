// Home: connect chess.com, ratings, recent games, "coach me" entry point.
import { h, clear, toast, timeAgo, nav } from '../ui.js';
import { settings, saveSettings } from '../store.js';
import * as cc from '../chesscom.js';
import { loadOpenings, identify, sanList } from '../openings.js';
import { gamesReport } from '../localcoach.js';

export const state = { profile: null, stats: null, games: [], loading: false, error: '' };

export function createHome() {
  const root = h('div', { class: 'view home' });

  async function refresh(force = false) {
    if (!settings.username) return render();
    if (force) cc.clearCache();
    state.loading = true;
    state.error = '';
    render();
    try {
      await loadOpenings();
      const [profile, stats, games] = await Promise.all([
        cc.getProfile(settings.username),
        cc.getStats(settings.username),
        cc.getRecentGames(settings.username),
      ]);
      state.profile = profile;
      state.stats = stats;
      state.games = games.map((g) => {
        const s = cc.summarize(g, settings.username);
        const id = identify(sanList(g.pgn));
        s.opening = id ? id.opening : null;
        return s;
      });
    } catch (e) {
      state.error = e.message;
    }
    state.loading = false;
    render();
    nav.views.openings?.onGames?.();
  }

  function connectCard() {
    const input = h('input', { type: 'text', placeholder: 'chess.com username', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
    const btn = h('button', { class: 'primary' }, 'Connect');
    btn.onclick = async () => {
      const name = input.value.trim();
      if (!name) return;
      btn.disabled = true;
      btn.textContent = 'Checking…';
      try {
        await cc.getProfile(name);
        settings.username = name;
        saveSettings();
        refresh();
      } catch (e) {
        toast(e.message);
        btn.disabled = false;
        btn.textContent = 'Connect';
      }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && btn.click());
    return h('div', { class: 'card' },
      h('h2', {}, 'Connect your chess.com account'),
      h('p', { class: 'muted' }, 'Just your username — chess.com publishes your games and ratings publicly, so no password is needed. Your games feed the coach, game reviews and your opening repertoire.'),
      h('div', { class: 'row' }, input, btn),
    );
  }

  function ratings() {
    const s = state.stats || {};
    const items = [
      ['Rapid', s.chess_rapid],
      ['Blitz', s.chess_blitz],
      ['Bullet', s.chess_bullet],
      ['Daily', s.chess_daily],
    ].filter(([, v]) => v && v.last);
    const puzzle = s.tactics?.highest?.rating;
    return h('div', { class: 'ratings' },
      items.map(([k, v]) => h('div', { class: 'rating' }, h('b', {}, v.last.rating), h('span', {}, k),
        h('small', { class: 'muted' }, `${v.record?.win ?? 0}W ${v.record?.loss ?? 0}L ${v.record?.draw ?? 0}D`))),
      puzzle ? h('div', { class: 'rating' }, h('b', {}, puzzle), h('span', {}, 'Puzzles'), h('small', { class: 'muted' }, 'best')) : null,
    );
  }

  function gameRow(g) {
    return h('button', { class: 'game-row ' + g.result, onclick: () => nav.views.review.openGame(g) },
      h('span', { class: 'res' }, g.result === 'win' ? 'W' : g.result === 'loss' ? 'L' : '½'),
      h('span', { class: 'gmain' },
        h('span', {}, h('i', { class: 'dot ' + g.color }), ` vs ${g.opponent} (${g.oppRating})`),
        h('small', { class: 'muted' }, `${g.opening ? g.opening.name : 'Unknown opening'}`),
      ),
      h('small', { class: 'muted gside' }, g.timeClass, h('br'), timeAgo(g.endTime)),
    );
  }

  function coachMe() {
    const games = state.games.slice(0, 40);
    if (!games.length) return toast('No games yet');
    const lines = games.map((g) =>
      `${g.result.toUpperCase()} as ${g.color} vs ${g.oppRating} (${g.timeClass}, ${g.how}) — ${g.opening ? g.opening.name : 'unknown opening'}`);
    const rating = currentRating();
    nav.views.coach.send(
      `Here are my last ${games.length} chess.com games (newest first):\n${lines.join('\n')}\n\n` +
      `Look for patterns: which openings and colours are costing me points, how I tend to lose (time, resignation, checkmate), and give me a focused training plan for the next two weeks.`,
      { 'Student': settings.username, 'Rating': rating },
      () => gamesReport(games),
    );
  }

  function render() {
    if (!settings.username) return clear(root, h('div', { class: 'hero' }, h('h1', {}, '♞ Chess Coach'), h('p', { class: 'muted' }, 'Your games, Stockfish analysis, and an AI coach in your pocket.')), connectCard());
    const p = state.profile;
    clear(root,
      h('div', { class: 'card profile' },
        p?.avatar ? h('img', { class: 'avatar', src: p.avatar, alt: '' }) : h('div', { class: 'avatar' }, '♟'),
        h('div', {},
          h('h2', {}, p?.title ? h('span', { class: 'title' }, p.title) : null, ' ', p?.username || settings.username),
          h('small', { class: 'muted' }, p?.name || 'chess.com'),
        ),
        h('button', { class: 'icon', title: 'Refresh', onclick: () => refresh(true) }, '⟳'),
      ),
      state.error ? h('div', { class: 'card error' }, state.error) : null,
      state.stats ? ratings() : null,
      h('button', { class: 'primary wide', onclick: coachMe, disabled: !state.games.length }, '🎓 Coach me on my recent games'),
      h('h3', {}, 'Recent games'),
      state.loading ? h('p', { class: 'muted' }, 'Loading games from chess.com…') : null,
      h('div', { class: 'game-list' }, state.games.slice(0, 30).map(gameRow)),
    );
  }

  render();
  refresh();
  return { root, refresh, render, coachMe };
}

export function currentRating() {
  const s = state.stats || {};
  const r = ['chess_rapid', 'chess_blitz', 'chess_bullet', 'chess_daily']
    .map((k) => s[k]?.last?.rating && `${k.replace('chess_', '')} ${s[k].last.rating}`)
    .filter(Boolean);
  return r.join(', ');
}
