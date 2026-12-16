// Play vs Stockfish at your level, with a coach that flags mistakes as you go.
import { Chess } from 'chess.js';
import { h, clear, toast, nav } from '../ui.js';
import { Board, uciToMove } from '../board.js';
import { engine, winPct, classify, formatEval } from '../engine.js';
import { load, save, settings } from '../store.js';
import { currentRating } from './home.js';
import { uciToSan, pvToSan } from './review.js';
import { explainMove as localExplain, positionReport } from '../localcoach.js';

export function createPlay() {
  const root = h('div', { class: 'view play' });
  const prefs = load('playPrefs', { elo: 1200, color: 'white', coachOn: true });
  let c = new Chess();
  let startFen = null;
  let color = 'white';
  let lastEval = null; // white-POV eval of current position
  let thinking = false;
  let gen = 0;
  let over = false;

  const boardEl = h('div');
  const status = h('div', { class: 'drill-status' });
  const feedback = h('div', { class: 'feedback' });
  const board = new Board(boardEl, {
    canMove: (col) => !over && !thinking && (col === 'w') === (color === 'white'),
    onMove: (m) => userMove(m),
  });

  const setup = h('div', { class: 'card' });
  function renderSetup() {
    const elo = h('input', { type: 'range', min: 600, max: 2800, step: 100, value: prefs.elo });
    const eloLabel = h('b', {}, prefs.elo);
    elo.oninput = () => (eloLabel.textContent = elo.value);
    const colorSel = h('div', { class: 'seg' }, ['white', 'random', 'black'].map((k) =>
      h('button', { class: prefs.color === k ? 'on' : '', onclick: (e) => {
        prefs.color = k;
        colorSel.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
        e.target.classList.add('on');
      } }, k[0].toUpperCase() + k.slice(1))));
    const coachChk = h('input', { type: 'checkbox', checked: prefs.coachOn });
    clear(setup,
      h('h2', {}, 'Play vs Coach'),
      h('label', { class: 'field' }, 'Engine strength ≈ ', eloLabel, elo),
      colorSel,
      h('label', { class: 'check' }, coachChk, ' Coach mode — warn me about mistakes and offer a takeback'),
      h('button', { class: 'primary wide', onclick: () => {
        prefs.elo = +elo.value;
        prefs.coachOn = coachChk.checked;
        save('playPrefs', prefs);
        const col = prefs.color === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : prefs.color;
        start({ color: col });
      } }, 'Start game'),
    );
  }

  function start({ fen = null, moves = null, color: col = 'white' } = {}) {
    gen++;
    engine().cancelAll();
    c = new Chess(fen || undefined);
    if (moves) for (const m of moves) c.move(m);
    startFen = fen;
    color = col;
    over = false;
    thinking = false;
    lastEval = null;
    clear(feedback);
    layout();
    board.setOrientation(color);
    refresh();
    nav.go('play');
    evalCurrent();
    maybeEngineMove();
  }

  function layout() {
    clear(root,
      h('div', { class: 'board-wrap' }, boardEl),
      status,
      feedback,
      h('div', { class: 'row wrap' },
        h('button', { onclick: takeback }, '↶ Takeback'),
        h('button', { onclick: hint }, '💡 Hint'),
        h('button', { onclick: askPosition }, '🎓 Ask coach'),
        h('button', { onclick: review }, '📝 Review'),
        h('button', { onclick: () => { over = true; renderSetupScreen(); } }, '✕ New'),
      ),
    );
  }

  function renderSetupScreen() {
    gen++;
    engine().cancelAll();
    renderSetup();
    clear(root, setup);
  }

  function refresh(lastMove) {
    const hist = c.history({ verbose: true });
    board.setPosition(c, lastMove || hist[hist.length - 1] || null);
    if (c.isGameOver()) {
      over = true;
      let msg = 'Game over — ';
      if (c.isCheckmate()) msg += (c.turn() === 'w') === (color === 'white') ? 'you were checkmated.' : 'checkmate, you win! 🎉';
      else if (c.isStalemate()) msg += 'stalemate.';
      else msg += 'draw.';
      status.textContent = msg;
    } else {
      const mine = (c.turn() === 'w') === (color === 'white');
      status.textContent = mine ? 'Your move' : 'Engine is thinking…';
    }
  }

  async function evalCurrent() {
    const g = gen;
    const fen = c.fen();
    const r = await engine().analyze(fen, { depth: Math.min(settings.depth, 12) });
    if (!r || g !== gen) return null;
    const t = r.lines[0] || {};
    const ev = { cp: t.cp, mate: t.mate, best: r.bestmove, pv: t.pv };
    if (c.fen() === fen) lastEval = ev;
    return ev;
  }

  function userMove(m) {
    let mv;
    const fenBefore = c.fen();
    try {
      mv = c.move(m);
    } catch {
      return false;
    }
    const prevEval = lastEval;
    lastEval = null;
    board.setArrows([]);
    refresh(mv);
    if (prefs.coachOn) coachCheck(fenBefore, mv, prevEval);
    else maybeEngineMove();
    return true;
  }

  async function coachCheck(fenBefore, mv, prevEval) {
    const g = gen;
    thinking = true;
    status.textContent = 'Coach is checking your move…';
    const before = prevEval && prevEval.best ? prevEval : await (async () => {
      const r = await engine().analyze(fenBefore, { depth: Math.min(settings.depth, 12) });
      if (!r) return null;
      const t = r.lines[0] || {};
      return { cp: t.cp, mate: t.mate, best: r.bestmove, pv: t.pv };
    })();
    if (g !== gen) return;
    let after;
    if (c.isCheckmate()) after = { mate: color === 'white' ? 1 : -1 };
    else if (c.isGameOver()) after = { cp: 0 };
    else after = await evalCurrent();
    if (g !== gen || !before || !after) {
      thinking = false;
      return;
    }
    const sign = color === 'white' ? 1 : -1;
    const wb = sign > 0 ? winPct(before) : 100 - winPct(before);
    const wa = sign > 0 ? winPct(after) : 100 - winPct(after);
    const uci = mv.from + mv.to + (mv.promotion || '');
    const cls = classify(wb - wa, before.best === uci);
    thinking = false;
    if (['mistake', 'blunder', 'inaccuracy'].includes(cls)) {
      const best = uciToSan(fenBefore, before.best);
      const threat = after.pv && after.pv.length ? pvToSan(c.fen(), after.pv.slice(0, 3)) : '';
      clear(feedback,
        h('div', { class: 'card warn ' + cls },
          h('b', {}, `${mv.san} is ${cls === 'inaccuracy' ? 'an inaccuracy' : 'a ' + cls}`), ` (${formatEval(before)} → ${formatEval(after)})`,
          threat ? h('div', { class: 'small' }, `Opponent's idea: ${threat}`) : null,
          h('div', { class: 'row wrap' },
            h('button', { class: 'primary', onclick: () => { takeback(); board.setArrows([]); } }, '↶ Take it back'),
            h('button', { onclick: () => { clear(feedback); board.setArrows([{ ...uciToMove(before.best), color: '#2f8f46' }]); takeback(true); toast(`Better was ${best}`); } }, `Show better (${best})`),
            h('button', { onclick: () => { clear(feedback); maybeEngineMove(); } }, 'Play on'),
            h('button', { onclick: () => explainMistake(fenBefore, mv, before, after, cls) }, '🎓 Why?'),
          ),
        ));
      status.textContent = 'Coach flagged your move';
      return;
    }
    clear(feedback, cls === 'best' ? h('div', { class: 'small good' }, `✓ ${mv.san} — best move!`) : null);
    maybeEngineMove();
  }

  function explainMistake(fenBefore, mv, before, after, cls) {
    nav.views.coach.send(`In my game I just played ${mv.san} and the engine calls it ${cls === 'inaccuracy' ? 'an inaccuracy' : 'a ' + cls}. What did I miss and how should I think about positions like this?`, {
      Rating: currentRating(), 'I play': color, 'Position before my move (FEN)': fenBefore, 'Eval before': formatEval(before),
      'Engine best': uciToSan(fenBefore, before.best), 'Engine best line': pvToSan(fenBefore, (before.pv || []).slice(0, 8)),
      'Eval after my move': formatEval(after), 'Engine reply line': pvToSan(c.fen(), (after.pv || []).slice(0, 8)),
    }, () => localExplain({ fenBefore, uci: mv.from + mv.to + (mv.promotion || ''), before, after, cls }).md);
  }

  async function maybeEngineMove() {
    if (over || c.isGameOver()) return refresh();
    const mine = (c.turn() === 'w') === (color === 'white');
    if (mine) return refresh();
    const g = gen;
    thinking = true;
    status.textContent = 'Engine is thinking…';
    const r = await engine().analyze(c.fen(), { elo: prefs.elo, movetime: 600, depth: prefs.elo < 1320 ? 6 : 18 });
    if (g !== gen) return;
    thinking = false;
    if (!r || !r.bestmove) return refresh();
    const mv = c.move(uciToMove(r.bestmove));
    lastEval = null;
    refresh(mv);
    if (!c.isGameOver()) evalCurrent();
  }

  function takeback(keepFeedback) {
    if (thinking) {
      gen++;
      engine().cancelAll();
      thinking = false;
    }
    // undo until it's the user's turn again
    if (c.history().length === 0) return;
    c.undo();
    while (c.history().length && (c.turn() === 'w') !== (color === 'white')) c.undo();
    over = false;
    lastEval = null;
    if (keepFeedback !== true) clear(feedback);
    refresh();
    evalCurrent();
  }

  async function hint() {
    if (over) return;
    const r = lastEval && lastEval.best ? lastEval : await evalCurrent();
    if (r && r.best) {
      const m = uciToMove(r.best);
      board.setArrows([{ ...m, color: '#d4a017' }]);
      toast('Hint: move the highlighted piece');
    }
  }

  async function askPosition() {
    const fen = c.fen();
    const ev = lastEval || (over ? null : await evalCurrent());
    nav.views.coach.send('What is going on in this position? What should my plan be, and what should I be careful about?', {
      Rating: currentRating(), 'I play': color, FEN: c.fen(), 'Moves so far': c.pgn(),
      Eval: lastEval ? formatEval(lastEval) : undefined,
      'Engine best line': lastEval && lastEval.pv ? pvToSan(c.fen(), lastEval.pv.slice(0, 8)) : undefined,
    }, () => positionReport(fen, ev, color === 'white' ? 'w' : 'b'));
  }

  function review() {
    if (!c.history().length) return toast('No moves yet');
    const pgnGame = new Chess(startFen || undefined);
    for (const m of c.history()) pgnGame.move(m);
    pgnGame.setHeader('White', color === 'white' ? settings.username || 'You' : `Stockfish ~${prefs.elo}`);
    pgnGame.setHeader('Black', color === 'black' ? settings.username || 'You' : `Stockfish ~${prefs.elo}`);
    nav.views.review.openPgn(pgnGame.pgn(), { color });
  }

  renderSetupScreen();
  return { root, start };
}
