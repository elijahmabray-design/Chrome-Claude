// Openings: your repertoire (from your chess.com games), explorer, and a drill trainer.
import { Chess } from 'chess.js';
import { h, clear, toast, nav } from '../ui.js';
import { Board } from '../board.js';
import { settings, load, save } from '../store.js';
import { loadOpenings, search, linesInFamily, POPULAR } from '../openings.js';
import { state as home, currentRating } from './home.js';
import { openingLesson, nextMoveNote } from '../localcoach.js';

export function createOpenings() {
  const root = h('div', { class: 'view openings' });
  const tabs = h('div', { class: 'seg' });
  const body = h('div');
  let tab = 'mine';
  let drill = null;
  const progress = load('drillStats', {}); // openingId -> {tries, perfect, last}

  const setTab = (t) => {
    tab = t;
    render();
  };

  function render() {
    clear(tabs, [['mine', 'My repertoire'], ['explore', 'Explore'], ['drill', 'Drill']].map(([k, label]) =>
      h('button', { class: tab === k ? 'on' : '', onclick: () => setTab(k) }, label)));
    clear(root, tabs, body);
    if (tab === 'mine') renderMine();
    else if (tab === 'explore') renderExplore();
    else renderDrill();
  }

  // ---- repertoire -------------------------------------------------------
  function repertoire() {
    const groups = new Map();
    for (const g of home.games) {
      const fam = g.opening ? g.opening.family : 'Unknown';
      const key = g.color + '|' + fam;
      if (!groups.has(key)) groups.set(key, { color: g.color, family: fam, games: [], w: 0, d: 0, l: 0, lines: new Map() });
      const x = groups.get(key);
      x.games.push(g);
      x[g.result === 'win' ? 'w' : g.result === 'draw' ? 'd' : 'l']++;
      if (g.opening) x.lines.set(g.opening.id, g.opening);
    }
    return [...groups.values()].sort((a, b) => b.games.length - a.games.length);
  }

  function renderMine() {
    if (!settings.username) return clear(body, h('p', { class: 'muted' }, 'Connect your chess.com account on the Home tab to see your repertoire.'));
    if (!home.games.length) return clear(body, h('p', { class: 'muted' }, home.loading ? 'Loading your games…' : 'No recent games found.'));
    const reps = repertoire();
    const section = (color) => {
      const rows = reps.filter((r) => r.color === color);
      return [
        h('h3', {}, h('i', { class: 'dot ' + color }), color === 'white' ? ' As White' : ' As Black'),
        rows.map((r) => {
          const n = r.games.length;
          const score = ((r.w + r.d / 2) / n) * 100;
          const main = [...r.lines.values()].sort((a, b) => a.moves.length - b.moves.length)[0];
          return h('div', { class: 'card op-row' },
            h('div', { class: 'op-head' },
              h('b', {}, r.family),
              h('span', { class: 'score ' + (score >= 55 ? 'good' : score < 45 ? 'bad' : '') }, `${score.toFixed(0)}%`),
            ),
            h('div', { class: 'wdl' },
              h('span', { class: 'w', style: { flex: r.w || 0.0001 } }), h('span', { class: 'd', style: { flex: r.d || 0.0001 } }), h('span', { class: 'l', style: { flex: r.l || 0.0001 } })),
            h('small', { class: 'muted' }, `${n} games · ${r.w}W ${r.d}D ${r.l}L`),
            r.family !== 'Unknown' ? h('div', { class: 'row wrap' },
              main ? h('button', { onclick: () => startDrill(main, color) }, '🎯 Drill') : null,
              h('button', { onclick: () => askAbout(r) }, '🎓 Ask coach'),
            ) : null,
          );
        }),
      ];
    };
    clear(body,
      h('p', { class: 'muted' }, `From your last ${home.games.length} chess.com games.`),
      section('white'), section('black'));
  }

  function askAbout(r) {
    const lines = [...r.lines.values()].map((o) => `${o.name}: ${o.pgn}`).slice(0, 12);
    const games = r.games.slice(0, 15).map((g) => `${g.result} vs ${g.oppRating} — ${g.opening?.name || ''}`);
    nav.views.coach.send(
      `I play the ${r.family} as ${r.color} and score ${r.w}W ${r.d}D ${r.l}L with it. Teach me this opening properly: the key ideas and plans, the main line I should know, the most common traps for both sides, and what I should study next based on the lines I actually get.`,
      { Student: settings.username, Rating: currentRating(), 'Lines I reached (book)': lines.join(' | '), 'Recent results': games.join(' | ') },
      () => {
        const main = [...r.lines.values()].sort((a, b) => a.moves.length - b.moves.length)[0];
        return openingLesson(main, r.color, r);
      },
    );
  }

  // ---- explorer ----------------------------------------------------------
  let query = '';
  function renderExplore() {
    const input = h('input', { type: 'search', placeholder: 'Search openings (e.g. "najdorf", "B90", "london")', value: query });
    const list = h('div', { class: 'op-list' });
    const fill = () => {
      const res = query.trim() ? search(query) : null;
      if (!res) {
        clear(list, h('h3', {}, 'Popular openings'), POPULAR.map((f) => {
          const main = linesInFamily(f).sort((a, b) => a.moves.length - b.moves.length)[0];
          return main ? opItem(main, f) : null;
        }));
      } else clear(list, res.length ? res.map((o) => opItem(o)) : h('p', { class: 'muted' }, 'No matches'));
    };
    input.addEventListener('input', () => {
      query = input.value;
      fill();
    });
    clear(body, input, list);
    loadOpenings().then(fill);
  }

  function opItem(o, title) {
    const st = progress[o.id];
    return h('button', { class: 'op-item', onclick: () => openLine(o) },
      h('span', {}, h('b', {}, title || o.name), h('br'), h('small', { class: 'muted' }, `${o.eco} · ${o.pgn}`)),
      st ? h('small', { class: 'muted' }, `✓${st.perfect}/${st.tries}`) : null,
    );
  }

  function openLine(o) {
    const boardEl = h('div');
    const b = new Board(boardEl, {});
    const c = new Chess();
    let i = 0;
    const show = () => {
      c.reset();
      let last = null;
      for (const s of o.moves.slice(0, i)) last = c.move(s);
      b.setPosition(c, last);
      movesEl.querySelectorAll('.mv').forEach((el) => el.classList.toggle('cur', +el.dataset.i === i));
    };
    const movesEl = h('div', { class: 'move-list' }, o.moves.map((m, k) => [
      k % 2 === 0 ? h('span', { class: 'num' }, k / 2 + 1 + '.') : null,
      h('button', { class: 'mv', 'data-i': k + 1, onclick: () => { i = k + 1; show(); } }, m),
    ]));
    clear(body,
      h('button', { class: 'link', onclick: renderExplore }, '← Back'),
      h('h3', {}, o.name), h('small', { class: 'muted' }, o.eco),
      h('div', { class: 'board-wrap' }, boardEl),
      h('div', { class: 'controls' },
        h('button', { class: 'ctl', onclick: () => { i = 0; show(); } }, '⏮'),
        h('button', { class: 'ctl', onclick: () => { i = Math.max(0, i - 1); show(); } }, '◀'),
        h('button', { class: 'ctl', onclick: () => { i = Math.min(o.moves.length, i + 1); show(); } }, '▶'),
        h('button', { class: 'ctl', onclick: () => { i = o.moves.length; show(); } }, '⏭'),
        h('button', { class: 'ctl', onclick: () => b.flip() }, '⇅')),
      movesEl,
      h('div', { class: 'row wrap' },
        h('button', { class: 'primary', onclick: () => startDrill(o, 'white') }, '🎯 Drill as White'),
        h('button', { class: 'primary', onclick: () => startDrill(o, 'black') }, '🎯 Drill as Black'),
        h('button', { onclick: () => nav.views.coach.send(`Teach me the ${o.name} (${o.pgn}). Explain the ideas behind each move, the typical plans for both sides afterwards, and the common traps.`, { Rating: currentRating() }, () => openingLesson(o, null)) }, '🎓 Ask coach'),
        h('button', { onclick: () => nav.views.play.start({ moves: o.moves, color: 'white' }) }, '♟ Play it out'),
      ),
    );
    show();
  }

  // ---- drill -------------------------------------------------------------
  function startDrill(o, color) {
    drill = { o, color, ply: 0, errors: 0, done: false, hint: false };
    tab = 'drill';
    nav.go('openings');
    render();
  }

  function renderDrill() {
    if (!drill) {
      const recent = Object.entries(progress).sort((a, b) => b[1].last - a[1].last).slice(0, 8);
      return clear(body,
        h('p', { class: 'muted' }, 'Pick an opening in Explore or your repertoire and press Drill. The app plays the other side; you have to find the book moves.'),
        recent.length ? h('h3', {}, 'Recently drilled') : null,
        loadOpeningsSync(recent));
    }
    const { o, color } = drill;
    const c = new Chess();
    const boardEl = h('div');
    const status = h('div', { class: 'drill-status' });
    let last = null;
    const b = new Board(boardEl, {
      canMove: (col) => (col === 'w') === (color === 'white') && !drill.done,
      onMove: (m) => {
        const expected = o.moves[drill.ply];
        let mv;
        try {
          mv = new Chess(c.fen()).move(m);
        } catch {
          return false;
        }
        if (mv.san !== expected) {
          drill.errors++;
          const ex = new Chess(c.fen()).move(expected);
          b.setArrows([{ from: ex.from, to: ex.to, color: '#c0392b' }]);
          status.innerHTML = `<b class="bad">Not the book move.</b> ${mv.san} isn't in this line — the move here is <b>${expected}</b>. Try it.`;
          if (navigator.vibrate) navigator.vibrate(80);
          return false;
        }
        last = c.move(expected);
        drill.ply++;
        b.setArrows([]);
        b.setPosition(c, last);
        step();
        return true;
      },
    });
    b.setOrientation(color);

    const step = () => {
      if (drill.ply >= o.moves.length) {
        drill.done = true;
        const st = (progress[o.id] ||= { tries: 0, perfect: 0, last: 0 });
        st.tries++;
        if (!drill.errors) st.perfect++;
        st.last = Date.now();
        st.name = o.name;
        st.color = color;
        save('drillStats', progress);
        status.innerHTML = drill.errors ? `<b>Line complete</b> with ${drill.errors} slip${drill.errors > 1 ? 's' : ''}. Go again until it's automatic.` : '<b class="good">Perfect!</b> You know this line.';
        again.classList.remove('hidden');
        return;
      }
      const myTurn = (c.turn() === 'w') === (color === 'white');
      if (!myTurn) {
        setTimeout(() => {
          last = c.move(o.moves[drill.ply]);
          drill.ply++;
          b.setPosition(c, last);
          step();
        }, 450);
        status.textContent = '…';
      } else {
        status.textContent = `Your move (${Math.ceil((drill.ply + 1) / 2)}${color === 'white' ? '.' : '…'}) — ${o.moves.length - drill.ply} plies left`;
      }
    };
    const again = h('div', { class: 'row wrap hidden' },
      h('button', { class: 'primary', onclick: () => startDrill(o, color) }, '↻ Again'),
      h('button', { onclick: () => {
        const fam = linesInFamily(o.family).filter((x) => x.moves.length >= o.moves.length && x.id !== o.id);
        if (!fam.length) return toast('No other lines in this family');
        startDrill(fam[Math.floor(Math.random() * fam.length)], color);
      } }, '🎲 Another line'),
      h('button', { onclick: () => nav.views.play.start({ moves: o.moves, color }) }, '♟ Play on vs engine'),
    );
    clear(body,
      h('h3', {}, o.name), h('small', { class: 'muted' }, `Drilling as ${color} · ${o.eco}`),
      h('div', { class: 'board-wrap' }, boardEl), status,
      h('div', { class: 'row wrap' },
        h('button', { onclick: () => {
          const ex = new Chess(c.fen()).move(o.moves[drill.ply]);
          if (ex) b.setArrows([{ from: ex.from, to: ex.to, color: '#d4a017' }]);
        } }, '💡 Hint'),
        h('button', { onclick: () => nav.views.coach.send(`I'm drilling the ${o.name} (${o.pgn}) as ${color}. We're at move ${Math.ceil((drill.ply + 1) / 2)}. Why is the next book move played here, and what's the idea?`, { FEN: c.fen(), Rating: currentRating() }, () => nextMoveNote(o, drill.ply)) }, '🎓 Why this move?'),
      ),
      again,
    );
    b.setPosition(c, null);
    step();
  }

  function loadOpeningsSync(recent) {
    return recent.map(([id, st]) => h('button', { class: 'op-item', onclick: async () => {
      const db = await loadOpenings();
      startDrill(db[+id], st.color || 'white');
    } }, h('span', {}, h('b', {}, st.name || 'Opening #' + id), h('br'), h('small', { class: 'muted' }, `as ${st.color || 'white'}`)), h('small', { class: 'muted' }, `✓${st.perfect}/${st.tries}`)));
  }

  render();
  return { root, onGames: () => tab === 'mine' && render(), startDrill };
}
