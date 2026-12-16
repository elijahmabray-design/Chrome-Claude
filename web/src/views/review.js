// Game review: step through a game, Stockfish classifies every move, coach explains.
import { Chess } from 'chess.js';
import { h, clear, toast, nav } from '../ui.js';
import { Board, uciToMove } from '../board.js';
import { engine, winPct, formatEval, moveAccuracy, classify } from '../engine.js';
import { settings, load, save } from '../store.js';
import { identify, loadOpenings } from '../openings.js';
import { contextBlock } from '../coach.js';
import { currentRating } from './home.js';
import { explainMove as localExplain, reviewSummary } from '../localcoach.js';

const BADGE = { best: '★', good: '', inaccuracy: '?!', mistake: '?', blunder: '??', book: '📖' };

export function createReview() {
  const root = h('div', { class: 'view review' });
  const boardEl = h('div');
  const evalFill = h('div', { class: 'eval-fill' });
  const evalText = h('div', { class: 'eval-text' });
  const evalBar = h('div', { class: 'eval-bar' }, evalFill, evalText);
  const header = h('div', { class: 'review-head' });
  const info = h('div', { class: 'move-info' });
  const moveList = h('div', { class: 'move-list' });
  const summary = h('div', { class: 'summary' });
  const progress = h('div', { class: 'progress hidden' }, h('div'));

  let game = null; // {pgn, white, black, meta, sans[], fens[], moves[]}
  let ply = 0;
  let analysis = []; // per position: {cp|mate, best, pv}
  let classes = []; // per move
  let showBest = true;
  let running = false;
  let runToken = 0;

  const board = new Board(boardEl, {});

  const btn = (label, fn, cls = '') => h('button', { class: 'ctl ' + cls, onclick: fn }, label);
  const controls = h('div', { class: 'controls' },
    btn('⏮', () => go(0)), btn('◀', () => go(ply - 1)), btn('▶', () => go(ply + 1)), btn('⏭', () => go(game ? game.sans.length : 0)),
    btn('⇅', () => { board.flip(); }),
    btn('💡', () => { showBest = !showBest; go(ply); }),
  );
  const actions = h('div', { class: 'row wrap' },
    h('button', { onclick: explainMove }, '🎓 Explain this move'),
    h('button', { onclick: reviewGame }, '📝 Coach game review'),
    h('button', { onclick: playFromHere }, '♟ Play from here'),
  );

  function empty() {
    const ta = h('textarea', { placeholder: 'Paste a PGN here…', rows: 6 });
    clear(root,
      h('div', { class: 'card' },
        h('h2', {}, 'Game review'),
        h('p', { class: 'muted' }, 'Pick a game on the Home tab, share a game from the chess.com app (Share → PGN → Chess Coach), or paste a PGN.'),
        ta,
        h('button', { class: 'primary', onclick: () => ta.value.trim() && openPgn(ta.value) }, 'Load PGN'),
      ));
  }

  function layout() {
    clear(root, header, h('div', { class: 'board-wrap' }, evalBar, boardEl), controls, progress, info, actions, summary, moveList);
  }

  function openPgn(pgn, meta = {}, { show = true } = {}) {
    const c = new Chess();
    try {
      c.loadPgn(pgn);
    } catch (e) {
      toast('Could not read that PGN');
      return false;
    }
    const hist = c.history({ verbose: true });
    const headers = c.getHeaders ? c.getHeaders() : c.header();
    const replay = new Chess(headers.FEN || undefined);
    const fens = [replay.fen()];
    for (const m of hist) {
      replay.move(m.san);
      fens.push(replay.fen());
    }
    let myColor = meta.color;
    if (!myColor && settings.username) {
      const u = settings.username.toLowerCase();
      if ((headers.Black || '').toLowerCase() === u) myColor = 'black';
      else if ((headers.White || '').toLowerCase() === u) myColor = 'white';
    }
    game = { pgn, headers, meta, myColor, sans: hist.map((m) => m.san), moves: hist, fens, final: replay };
    save('lastGame', { pgn, meta });
    analysis = [];
    classes = [];
    engine().cancelAll();
    runToken++;
    running = false;
    progress.classList.add('hidden');
    layout();
    board.setOrientation(myColor === 'black' ? 'black' : 'white');
    const w = headers.White || 'White', b = headers.Black || 'Black';
    clear(header,
      h('div', {}, h('b', {}, `${w} (${headers.WhiteElo || '?'})`), ' vs ', h('b', {}, `${b} (${headers.BlackElo || '?'})`)),
      h('small', { class: 'muted' }, [headers.Result, headers.Termination || meta.how, headers.Date].filter(Boolean).join(' · ')),
    );
    go(0);
    if (show) {
      nav.go('review');
      analyze();
    }
    return true;
  }

  async function analyze() {
    if (!game) return;
    const token = ++runToken;
    running = true;
    await loadOpenings();
    const myGame = game;
    const live = () => token === runToken && game === myGame;
    const n = myGame.fens.length;
    progress.classList.remove('hidden');
    const book = identify(myGame.sans);
    const bookPlies = book ? book.plies : 0;
    for (let i = 0; i < n; i++) {
      if (!live()) break;
      progress.firstChild.style.width = `${(i / n) * 100}%`;
      const c = new Chess(myGame.fens[i]);
      let ev;
      if (c.isCheckmate()) ev = { mate: 0, winner: c.turn() === 'w' ? 'b' : 'w' };
      else if (c.isDraw() || c.isStalemate()) ev = { cp: 0 };
      else {
        const r = await engine().analyze(myGame.fens[i], { depth: settings.depth });
        if (!r || !live()) break;
        const top = r.lines[0] || {};
        ev = { cp: top.cp, mate: top.mate, best: r.bestmove, pv: top.pv || [] };
      }
      analysis[i] = ev;
      if (i > 0) classifyMove(i - 1, bookPlies);
      if (i === ply || i === ply + 1) go(ply);
      if (i % 4 === 0) renderMoves();
    }
    if (!live()) return;
    progress.classList.add('hidden');
    running = false;
    {
      renderMoves();
      renderSummary();
      go(ply);
    }
  }

  function wp(ev) {
    if (ev && ev.mate === 0 && ev.winner) return ev.winner === 'w' ? 100 : 0;
    return winPct(ev);
  }

  function classifyMove(i, bookPlies) {
    const before = analysis[i], after = analysis[i + 1];
    if (!before || !after) return;
    const white = game.fens[i].split(' ')[1] === 'w';
    const sign = white ? 1 : -1;
    const wb = sign > 0 ? wp(before) : 100 - wp(before);
    const wa = sign > 0 ? wp(after) : 100 - wp(after);
    const m = game.moves[i];
    const uci = m.from + m.to + (m.promotion || '');
    const isBest = before.best === uci;
    const drop = wb - wa;
    classes[i] = {
      cls: i < bookPlies && drop < 10 ? 'book' : classify(drop, isBest),
      drop,
      acc: moveAccuracy(wb, wa),
      white,
    };
  }

  function go(p) {
    if (!game) return;
    ply = Math.max(0, Math.min(game.sans.length, p));
    const c = new Chess(game.fens[ply]);
    const last = ply > 0 ? game.moves[ply - 1] : null;
    board.setPosition(c, last);
    const ev = analysis[ply];
    const arrows = [];
    if (showBest && ev && ev.best) arrows.push({ ...uciToMove(ev.best), color: '#2f8f46' });
    const cl = ply > 0 ? classes[ply - 1] : null;
    if (showBest && cl && ['mistake', 'blunder', 'inaccuracy'].includes(cl.cls)) {
      const prevBest = analysis[ply - 1]?.best;
      if (prevBest) arrows.push({ ...uciToMove(prevBest), color: '#3b78c4' });
    }
    board.setArrows(arrows);
    board.setMarks(last && cl ? { [last.to]: 'mark-' + cl.cls } : {});
    // eval bar (from white's view; flipped visually when board is flipped)
    const w = ev ? wp(ev) : 50;
    evalFill.style.height = `${w}%`;
    evalText.textContent = ev ? (ev.mate === 0 ? '#' : formatEval(ev)) : '';
    evalBar.classList.toggle('flipped', board.orientation === 'black');
    // move info
    const parts = [];
    if (last) {
      const num = Math.ceil(ply / 2) + (ply % 2 ? '.' : '...');
      parts.push(h('b', {}, `${num} ${last.san}`));
      if (cl) parts.push(' ', h('span', { class: 'badge ' + cl.cls }, cl.cls));
      const prevBest = analysis[ply - 1]?.best;
      if (cl && cl.cls !== 'best' && cl.cls !== 'book' && prevBest) {
        parts.push(h('div', { class: 'muted' }, `Best was ${uciToSan(game.fens[ply - 1], prevBest)}`));
      }
    } else parts.push(h('span', { class: 'muted' }, 'Start position'));
    if (ev && ev.pv && ev.pv.length) parts.push(h('div', { class: 'muted small' }, `Engine line: ${pvToSan(game.fens[ply], ev.pv.slice(0, 6))}`));
    clear(info, parts);
    // highlight in move list
    moveList.querySelectorAll('.mv').forEach((el) => el.classList.toggle('cur', +el.dataset.ply === ply));
    const cur = moveList.querySelector('.mv.cur');
    if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function renderMoves() {
    if (!game) return;
    const cells = [];
    for (let i = 0; i < game.sans.length; i += 2) {
      cells.push(h('span', { class: 'num' }, i / 2 + 1 + '.'));
      for (const j of [i, i + 1]) {
        if (j >= game.sans.length) break;
        const cl = classes[j];
        cells.push(h('button', { class: 'mv ' + (cl ? cl.cls : ''), 'data-ply': j + 1, onclick: () => go(j + 1) },
          game.sans[j], cl && BADGE[cl.cls] ? h('sup', {}, BADGE[cl.cls]) : null));
      }
    }
    clear(moveList, cells);
    go(ply);
  }

  function stats(white) {
    const mine = classes.filter((c) => c && c.white === white);
    const acc = mine.length ? mine.reduce((a, c) => a + c.acc, 0) / mine.length : 0;
    const count = (k) => mine.filter((c) => c.cls === k).length;
    return { acc, blunder: count('blunder'), mistake: count('mistake'), inaccuracy: count('inaccuracy'), best: count('best') };
  }

  function renderSummary() {
    const W = stats(true), B = stats(false);
    const row = (label, k) => h('tr', {}, h('td', {}, label), h('td', {}, W[k]), h('td', {}, B[k]));
    const keys = keyMoments();
    clear(summary,
      h('table', { class: 'stats' },
        h('tr', {}, h('th'), h('th', {}, 'White'), h('th', {}, 'Black')),
        h('tr', {}, h('td', {}, 'Accuracy'), h('td', {}, W.acc.toFixed(0) + '%'), h('td', {}, B.acc.toFixed(0) + '%')),
        row('Best moves', 'best'), row('Inaccuracies', 'inaccuracy'), row('Mistakes', 'mistake'), row('Blunders', 'blunder'),
      ),
      keys.length ? h('div', { class: 'keys' }, h('b', {}, 'Key moments: '),
        keys.map((k) => h('button', { class: 'chip ' + classes[k].cls, onclick: () => go(k + 1) }, `${Math.floor(k / 2) + 1}${k % 2 ? '…' : '.'} ${game.sans[k]}`))) : null,
    );
  }

  function keyMoments() {
    return classes
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c && (c.cls === 'blunder' || c.cls === 'mistake'))
      .sort((a, b) => b.c.drop - a.c.drop)
      .slice(0, 8)
      .sort((a, b) => a.i - b.i)
      .map(({ i }) => i);
  }

  function annotatedPgn() {
    const out = [];
    for (let i = 0; i < game.sans.length; i++) {
      if (i % 2 === 0) out.push(`${i / 2 + 1}.`);
      let s = game.sans[i];
      const cl = classes[i];
      const ev = analysis[i + 1];
      if (cl && ['inaccuracy', 'mistake', 'blunder'].includes(cl.cls)) {
        const best = analysis[i]?.best;
        s += ` {${cl.cls}; eval after ${formatEval(ev)}${best ? '; best was ' + uciToSan(game.fens[i], best) : ''}}`;
      } else if (ev && i % 6 === 5) s += ` {${formatEval(ev)}}`;
      out.push(s);
    }
    return out.join(' ');
  }

  function baseContext() {
    const hd = game.headers;
    return {
      Student: settings.username || undefined,
      'Student plays': game.myColor || 'unknown',
      'Student rating': currentRating() || undefined,
      Players: `${hd.White || '?'} (${hd.WhiteElo || '?'}) vs ${hd.Black || '?'} (${hd.BlackElo || '?'})`,
      Result: [hd.Result, hd.Termination].filter(Boolean).join(' '),
      Opening: identify(game.sans)?.opening.name,
    };
  }

  function explainMove() {
    if (!game) return;
    if (ply === 0) return toast('Step to a move first');
    const i = ply - 1;
    const cl = classes[i];
    const before = analysis[i], after = analysis[ply];
    const ctx = {
      ...baseContext(),
      'Moves so far': game.sans.slice(0, ply).map((s, k) => (k % 2 ? s : `${k / 2 + 1}.${s}`)).join(' '),
      'Position before the move (FEN)': game.fens[i],
      'Move played': `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'} ${game.sans[i]}`,
      'Engine verdict': cl ? `${cl.cls} (win chance change ${(-cl.drop).toFixed(0)}%)` : 'not analysed yet',
      'Eval before': before ? formatEval(before) : undefined,
      'Engine best move': before?.best ? uciToSan(game.fens[i], before.best) : undefined,
      'Engine best line': before?.pv ? pvToSan(game.fens[i], before.pv.slice(0, 8)) : undefined,
      'Eval after move played': after ? formatEval(after) : undefined,
      'Engine reply line after move played': after?.pv ? pvToSan(game.fens[ply], after.pv.slice(0, 8)) : undefined,
    };
    nav.views.coach.send(`Explain move ${ctx['Move played']}. What was the idea, ${cl && cl.cls !== 'best' && cl.cls !== 'good' && cl.cls !== 'book' ? 'why is it a ' + cl.cls + ' and what should I have seen' : 'and why it works'}? Give me a rule of thumb to remember.`, ctx,
      () => localMove(i).md);
  }

  function reviewGame() {
    if (!game) return;
    if (running) toast('Analysis still running — the coach will get what is done so far');
    const W = stats(true), B = stats(false);
    const ctx = {
      ...baseContext(),
      Accuracy: `White ${W.acc.toFixed(0)}%, Black ${B.acc.toFixed(0)}%`,
      'Error counts': `White ${W.inaccuracy}/${W.mistake}/${W.blunder}, Black ${B.inaccuracy}/${B.mistake}/${B.blunder} (inaccuracies/mistakes/blunders)`,
      'Annotated game (engine evals)': annotatedPgn(),
    };
    nav.views.coach.send('Review this game with me like a coach: the opening, the 2–3 turning points, what I did well, and the main lesson to take from it.', ctx, () => {
      const id = identify(game.sans);
      const moments = keyMoments().map((i) => {
        const r = localMove(i);
        return {
          num: `${Math.floor(i / 2) + 1}${game.fens[i].split(' ')[1] === 'w' ? '.' : '...'}`,
          san: game.sans[i], cls: classes[i].cls, short: r.short, motif: r.motif,
          color: game.fens[i].split(' ')[1], phase: phaseOf(i),
        };
      });
      return reviewSummary({ headers: game.headers, myColor: game.myColor, opening: id?.opening, bookPlies: id ? id.plies : 0, sans: game.sans, keyMoments: moments, stats: { W, B } });
    });
  }

  /** Built-in explanation of move i (0-based ply index). */
  function localMove(i) {
    const m = game.moves[i];
    return localExplain({ fenBefore: game.fens[i], uci: m.from + m.to + (m.promotion || ''), before: analysis[i], after: analysis[i + 1], cls: classes[i]?.cls, me: game.myColor ? game.myColor[0] : null });
  }

  function phaseOf(i) {
    if (i < 20) return 'opening';
    const board = new Chess(game.fens[i]).board().flat().filter(Boolean);
    const queens = board.filter((p) => p.type === 'q').length;
    const pieces = board.filter((p) => p.type !== 'p' && p.type !== 'k').length;
    return queens === 0 || pieces <= 6 ? 'endgame' : 'middlegame';
  }

  function playFromHere() {
    if (!game) return;
    nav.views.play.start({ fen: game.fens[ply], color: game.myColor || (ply % 2 === 0 ? 'white' : 'black') });
  }

  function openGame(g) {
    openPgn(g.pgn, { color: g.color, how: g.how, url: g.url });
  }

  const last = load('lastGame', null);
  if (last) setTimeout(() => openPgn(last.pgn, last.meta, { show: false }), 0);
  else empty();

  return { root, openPgn, openGame, onShow: () => {
    if (!game) return;
    go(ply);
    if (!running && analysis.length < game.fens.length) analyze();
  }, keys: (k) => {
    if (k === 'ArrowLeft') go(ply - 1);
    if (k === 'ArrowRight') go(ply + 1);
  } };
}

export function uciToSan(fen, uci) {
  try {
    const c = new Chess(fen);
    return c.move(uciToMove(uci)).san;
  } catch {
    return uci;
  }
}

export function pvToSan(fen, pv) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv) {
    try {
      const fullmove = c.moveNumber();
      const white = c.turn() === 'w';
      const m = c.move(uciToMove(u));
      out.push(white ? `${fullmove}.${m.san}` : out.length === 0 ? `${fullmove}...${m.san}` : m.san);
    } catch {
      break;
    }
  }
  return out.join(' ');
}
