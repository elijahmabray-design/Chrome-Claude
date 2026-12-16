// Built-in coach: plain-language explanations generated from Stockfish's analysis and simple
// tactical pattern checks (hanging pieces, forks, missed captures, mates). Works offline, no AI
// model and no account. Every function returns markdown.
import { Chess } from 'chess.js';
import { formatEval, winPct } from './engine.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const SIDE = { w: 'White', b: 'Black' };

const uciMove = (u) => (u && u.length >= 4 ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : null);

function tryMove(fen, uci) {
  const c = new Chess(fen);
  try {
    const m = c.move(uciMove(uci));
    return { c, m };
  } catch {
    return null;
  }
}

function lineSan(fen, pv, n = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of (pv || []).slice(0, n)) {
    try {
      const num = c.moveNumber();
      const white = c.turn() === 'w';
      const m = c.move(uciMove(u));
      out.push(white ? `${num}.${m.san}` : out.length ? m.san : `${num}...${m.san}`);
    } catch {
      break;
    }
  }
  return out.join(' ');
}

/** Pieces of `color` that the opponent can win: undefended and attacked, or attacked by a cheaper piece. */
export function hangingPieces(c, color) {
  const opp = color === 'w' ? 'b' : 'w';
  const out = [];
  for (const row of c.board()) {
    for (const p of row) {
      if (!p || p.color !== color || p.type === 'k') continue;
      const attackers = c.attackers(p.square, opp);
      if (!attackers.length) continue;
      const defenders = c.attackers(p.square, color);
      const cheapest = Math.min(...attackers.map((s) => VAL[c.get(s).type]));
      if (!defenders.length) out.push({ sq: p.square, type: p.type, why: 'undefended' });
      else if (cheapest < VAL[p.type]) out.push({ sq: p.square, type: p.type, why: `attacked by a ${NAME[pieceAt(c, attackers, cheapest)]}` });
    }
  }
  return out.sort((a, b) => VAL[b.type] - VAL[a.type]);
}

function pieceAt(c, squares, value) {
  for (const s of squares) if (VAL[c.get(s).type] === value) return c.get(s).type;
  return 'p';
}

/** Enemy pieces that the piece on `sq` attacks and could win (king, more valuable, or undefended). */
function forkTargets(c, sq) {
  const me = c.get(sq);
  if (!me) return [];
  const opp = me.color === 'w' ? 'b' : 'w';
  const out = [];
  for (const row of c.board()) {
    for (const p of row) {
      if (!p || p.color !== opp) continue;
      if (!c.attackers(p.square, me.color).includes(sq)) continue;
      const defended = c.attackers(p.square, opp).length > 0;
      if (p.type === 'k' || VAL[p.type] > VAL[me.type] || !defended) out.push(p);
    }
  }
  return out;
}

/** Net material change for `color` along the first plies of a PV (negative = color loses). */
function materialSwing(fen, pv, color, plies = 6) {
  const c = new Chess(fen);
  let net = 0;
  const firstCaptures = [];
  for (const u of (pv || []).slice(0, plies)) {
    let m;
    try {
      m = c.move(uciMove(u));
    } catch {
      break;
    }
    if (m.captured) {
      net += (m.color === color ? 1 : -1) * VAL[m.captured];
      if (m.color !== color) firstCaptures.push(m);
    }
  }
  return { net, firstCaptures };
}

function materialCount(c) {
  const m = { w: 0, b: 0 };
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') m[p.color] += VAL[p.type];
  return m;
}

/** Describe what a move does, in words. */
function moveIdea(c0, m) {
  const c = new Chess(c0.fen());
  const bits = [];
  if (m.san.startsWith('O-O')) bits.push(m.san === 'O-O' ? 'castles kingside, tucking the king away' : 'castles queenside');
  else if (m.captured) bits.push(`takes the ${NAME[m.captured]} on ${m.to}`);
  else if (m.piece === 'p' && ['d4', 'e4', 'd5', 'e5', 'c4', 'c5', 'f4', 'f5'].includes(m.to)) bits.push('claims space in the centre');
  else if ((m.piece === 'n' || m.piece === 'b') && ['1', '8'].includes(m.from[1])) bits.push(`develops the ${NAME[m.piece]}`);
  else if (m.piece === 'p') bits.push('pushes a pawn');
  else bits.push(`moves the ${NAME[m.piece]} to ${m.to}`);
  if (m.promotion) bits.push(`promotes to a ${NAME[m.promotion]}`);
  c.move(m.san);
  if (c.isCheckmate()) bits.push('and it is checkmate');
  else if (c.inCheck()) bits.push('with check');
  const targets = forkTargets(c, m.to).filter((p) => p.type !== 'k' || c.inCheck());
  if (targets.length >= 2) bits.push(`and hits ${targets.map((p) => `the ${NAME[p.type]} on ${p.square}`).join(' and ')} at once (a fork)`);
  else if (targets.length === 1 && !c.inCheck()) bits.push(`and attacks the ${NAME[targets[0].type]} on ${targets[0].square}`);
  return bits.join(' ');
}

const RULES = {
  hanging: "**Blunder check:** before you let go of a piece, ask \"what can my opponent capture now, and is it defended?\"",
  fork: '**Watch the forks:** look for squares where one enemy piece (often a knight or pawn) could hit two of your pieces at once, and keep pieces defended.',
  mate: "**King safety first:** when your king is short of defenders, check every check your opponent can give before you move.",
  missedWin: '**Captures every move:** scan every capture on the board each turn. Free material is the fastest way to win.',
  missedMate: '**Checks first:** in sharp positions, look at every check you can give. Forcing moves come first.',
  quiet: '**Compare candidates:** pick 2–3 moves and ask what each does for your worst-placed piece and what it allows.',
};

/**
 * Explain one move.
 * @param {{fenBefore:string, uci:string, before:{cp?:number,mate?:number,best?:string,pv?:string[]}, after:{cp?:number,mate?:number,pv?:string[]}, cls?:string}} a
 * @returns {{md:string, motif:string, short:string}}
 */
export function explainMove({ fenBefore, uci, before, after, cls, me = null }) {
  const played = tryMove(fenBefore, uci);
  if (!played) return { md: "I couldn't read that move.", motif: 'quiet', short: '' };
  const { c: afterPos, m } = played;
  const mover = m.color;
  const opp = mover === 'w' ? 'b' : 'w';
  const sign = mover === 'w' ? 1 : -1;
  const mine = !me || me === mover; // talk to the student as "you" only about their own moves
  const youW = mine ? 'you' : SIDE[mover];
  const yourW = mine ? 'your' : SIDE[mover] + "'s";
  const oppW = mine ? 'your opponent' : SIDE[opp];
  const myWp = (ev) => (sign > 0 ? winPct(ev) : 100 - winPct(ev));
  const evText = (ev) => {
    if (!ev) return '?';
    if (ev.mate != null) return ev.mate * sign > 0 ? `mate for ${youW} in ${Math.abs(ev.mate)}` : ev.mate === 0 ? 'mate' : `mate against ${youW} in ${Math.abs(ev.mate)}`;
    const v = (ev.cp * sign) / 100;
    return (v > 0 ? '+' : '') + v.toFixed(1);
  };
  const num = `${new Chess(fenBefore).moveNumber()}${mover === 'w' ? '.' : '...'}`;
  const lines = [];
  const bad = ['inaccuracy', 'mistake', 'blunder'].includes(cls);
  const label = cls ? ` — ${cls === 'book' ? 'book move' : cls}` : '';
  lines.push(`**${num} ${m.san}**${label}`);
  lines.push(`This move ${moveIdea(new Chess(fenBefore), m)}.`);
  if (before && after) lines.push(`Evaluation for ${mine ? 'you' : SIDE[mover]}: ${evText(before)} → ${evText(after)}.`);

  let motif = 'quiet';
  let short = '';
  const best = before?.best;
  const bestTry = best && best !== uci ? tryMove(fenBefore, best) : null;

  if (bad) {
    // What does the opponent get now?
    const reply = after?.pv?.[0];
    const rep = reply ? tryMove(afterPos.fen(), reply) : null;
    if (after?.mate != null && after.mate * sign < 0) {
      motif = 'mate';
      short = `allows mate in ${Math.abs(after.mate)}`;
      lines.push(`### What went wrong\nIt allows a forced checkmate in ${Math.abs(after.mate)}: ${lineSan(afterPos.fen(), after.pv, 8)}.`);
    } else if (rep && rep.m.captured && VAL[rep.m.captured] >= 3) {
      const hung = hangingPieces(afterPos, mover).find((h) => h.sq === rep.m.to);
      motif = 'hanging';
      short = `drops the ${NAME[rep.m.captured]} on ${rep.m.to}`;
      lines.push(`### What went wrong\n${oppW[0].toUpperCase() + oppW.slice(1)} can play **${rep.m.san}** and win ${yourW} ${NAME[rep.m.captured]} on ${rep.m.to}${hung ? ` — it is ${hung.why}` : ''}. Engine line: ${lineSan(afterPos.fen(), after.pv)}.`);
    } else if (rep && forkTargets(rep.c, rep.m.to).length >= 2) {
      const t = forkTargets(rep.c, rep.m.to);
      motif = 'fork';
      short = `allows the fork ${rep.m.san}`;
      lines.push(`### What went wrong\nIt allows **${rep.m.san}**, forking ${yourW} ${t.map((p) => `${NAME[p.type]} on ${p.square}`).join(' and ')}. Engine line: ${lineSan(afterPos.fen(), after.pv)}.`);
    } else {
      const hung = hangingPieces(afterPos, mover).filter((h) => VAL[h.type] >= 3);
      if (hung.length) {
        motif = 'hanging';
        short = `leaves the ${NAME[hung[0].type]} on ${hung[0].sq} loose`;
        lines.push(`### What went wrong\nAfter this ${yourW} ${NAME[hung[0].type]} on ${hung[0].sq} is ${hung[0].why}. Engine line: ${lineSan(afterPos.fen(), after?.pv)}.`);
      } else if (rep && materialSwing(afterPos.fen(), after.pv, mover).net <= -1) {
        const sw = materialSwing(afterPos.fen(), after.pv, mover);
        const lost = sw.firstCaptures[0];
        motif = 'hanging';
        short = `loses ${-sw.net === 1 ? 'a pawn' : -sw.net + ' points of material'}${lost ? ` (${lost.san})` : ''}`;
        lines.push(`### What went wrong\nIt lets ${oppW} win material: after **${rep.m.san}** (${moveIdea(new Chess(afterPos.fen()), rep.m)}), the engine line ${lineSan(afterPos.fen(), after.pv)} leaves ${mine ? 'you' : SIDE[mover]} ${-sw.net === 1 ? 'a pawn' : -sw.net + ' points'} down.`);
      } else if (rep) {
        short = `lets ${SIDE[opp]} play ${rep.m.san}`;
        lines.push(`### What went wrong\nIt gives ${oppW} **${rep.m.san}**, which ${moveIdea(new Chess(afterPos.fen()), rep.m)}. Engine line: ${lineSan(afterPos.fen(), after.pv)}.`);
      }
    }
  }

  if (bestTry) {
    const bm = bestTry.m;
    let what = `**${bm.san}** was stronger: it ${moveIdea(new Chess(fenBefore), bm)}.`;
    if (before?.mate != null && before.mate * sign > 0) {
      what = `${mine ? 'You' : SIDE[mover]} had **mate in ${before.mate * sign}**: ${lineSan(fenBefore, before.pv, 8)}.`;
      if (bad) { motif = 'missedMate'; short = short || `missed mate in ${before.mate * sign}`; }
    } else if (bm.captured && (VAL[bm.captured] >= 3 || !new Chess(fenBefore).attackers(bm.to, opp).length)) {
      const free = !new Chess(fenBefore).attackers(bm.to, opp).length;
      what = `**${bm.san}** was there: it wins the ${NAME[bm.captured]} on ${bm.to}${free ? ' for free' : ''}.`;
      if (bad && motif === 'quiet') { motif = 'missedWin'; short = short || `missed ${bm.san} winning material`; }
    }
    lines.push(`### Better was\n${what} Engine line: ${lineSan(fenBefore, before.pv)}.`);
  } else if (best === uci) {
    lines.push('That is the engine\'s top choice. 👏');
  }
  if (!bad && after?.pv?.length) lines.push(`Likely continuation: ${lineSan(afterPos.fen(), after.pv)}.`);
  if (bad) lines.push(`### Remember\n${RULES[motif]}`);
  void myWp;
  return { md: lines.join('\n\n'), motif, short: short || (bestTry ? `${bestTry.m.san} was better` : '') };
}

/** Describe a position for the side `me` ('w' | 'b'). ev is White-POV engine data {cp|mate, pv}. */
export function positionReport(fen, ev, me) {
  const c = new Chess(fen);
  const opp = me === 'w' ? 'b' : 'w';
  const lines = [];
  const mat = materialCount(c);
  const diff = mat[me] - mat[opp];
  lines.push(`**Material:** ${diff === 0 ? 'level' : diff > 0 ? `you are up ${diff} point${diff > 1 ? 's' : ''}` : `you are down ${-diff} point${diff < -1 ? 's' : ''}`} (pawn = 1, knight/bishop = 3, rook = 5, queen = 9).`);
  if (ev) {
    let verdict;
    if (ev.mate != null) verdict = (ev.mate > 0) === (me === 'w') ? `you have a forced mate in ${Math.abs(ev.mate)}` : `you are getting mated in ${Math.abs(ev.mate)}`;
    else {
      const v = (ev.cp * (me === 'w' ? 1 : -1)) / 100;
      verdict = Math.abs(v) < 0.4 ? 'about equal' : v > 0 ? (v < 1.2 ? 'slightly better for you' : v < 3 ? 'clearly better for you' : 'winning for you') : v > -1.2 ? 'slightly better for your opponent' : v > -3 ? 'clearly better for your opponent' : 'losing for you';
      verdict += ` (${formatEval(ev)})`;
    }
    lines.push(`**Engine verdict:** ${verdict}.`);
  }
  const myHang = hangingPieces(c, me).filter((h) => VAL[h.type] >= 3);
  const oppHang = hangingPieces(c, opp).filter((h) => VAL[h.type] >= 3);
  if (myHang.length) lines.push(`⚠️ **Careful:** your ${myHang.map((h) => `${NAME[h.type]} on ${h.sq} (${h.why})`).join(', ')}.`);
  if (oppHang.length) lines.push(`🎯 **Target:** their ${oppHang.map((h) => `${NAME[h.type]} on ${h.sq} (${h.why})`).join(', ')}.`);
  const king = c.findPiece({ type: 'k', color: me })[0];
  const rights = c.getCastlingRights(me);
  const homeRank = me === 'w' ? '1' : '8';
  const castled = king && king[1] === homeRank && (king[0] === 'g' || king[0] === 'c' || king[0] === 'b' || king[0] === 'h');
  if (!castled && c.moveNumber() >= 8 && (rights.k || rights.q)) lines.push('**King:** still in the centre. Castling soon is usually wise.');
  const undeveloped = ['b', 'c', 'f', 'g'].map((f) => f + homeRank).filter((s) => {
    const p = c.get(s);
    return p && p.color === me && (p.type === 'n' || p.type === 'b');
  });
  if (undeveloped.length >= 2 && c.moveNumber() <= 15) lines.push(`**Development:** ${undeveloped.length} minor pieces haven't moved yet (${undeveloped.join(', ')}). Get them into play.`);
  if (ev?.pv?.length) {
    const t = tryMove(fen, ev.pv[0]);
    const whose = c.turn() === me ? 'Your best move' : "Your opponent's best move";
    if (t) lines.push(`**${whose}:** ${t.m.san}. It ${moveIdea(new Chess(fen), t.m)}. Engine plan: ${lineSan(fen, ev.pv, 8)}.`);
  }
  lines.push(myHang.length ? RULES.hanging : oppHang.length ? RULES.missedWin : RULES.quiet);
  return lines.join('\n\n');
}

/** Summary of an analysed game. */
export function reviewSummary({ headers, myColor, opening, bookPlies, sans, keyMoments, stats }) {
  const lines = [];
  const meIdx = myColor === 'black' ? 'b' : myColor === 'white' ? 'w' : null;
  lines.push(`**${headers.White || 'White'} vs ${headers.Black || 'Black'}** — ${headers.Result || ''} ${headers.Termination ? '(' + headers.Termination + ')' : ''}`);
  if (opening) {
    const left = bookPlies < sans.length ? ` Book ended after ${Math.ceil(bookPlies / 2)} moves, with ${Math.ceil((bookPlies + 1) / 2)}${bookPlies % 2 ? '...' : '.'}${sans[bookPlies]}.` : '';
    lines.push(`**Opening:** ${opening.name} (${opening.eco}).${left}`);
  }
  lines.push(`**Accuracy:** White ${stats.W.acc.toFixed(0)}% · Black ${stats.B.acc.toFixed(0)}%. Mistakes and blunders: White ${stats.W.mistake + stats.W.blunder}, Black ${stats.B.mistake + stats.B.blunder}.`);
  const mine = keyMoments.filter((k) => !meIdx || k.color === meIdx);
  if (mine.length) {
    lines.push(`### Turning points${meIdx ? ' (your moves)' : ''}`);
    lines.push(mine.slice(0, 4).map((k) => `- **${k.num} ${k.san}** (${k.cls}): ${k.short || 'the evaluation swung here'}`).join('\n'));
    const phases = { opening: 0, middlegame: 0, endgame: 0 };
    for (const k of mine) phases[k.phase]++;
    const worst = Object.entries(phases).sort((a, b) => b[1] - a[1])[0];
    lines.push(`Most of the damage happened in the **${worst[0]}**.`);
    const motifs = {};
    for (const k of mine) motifs[k.motif] = (motifs[k.motif] || 0) + 1;
    const top = Object.entries(motifs).sort((a, b) => b[1] - a[1])[0][0];
    lines.push(`### Main lesson\n${RULES[top]}`);
  } else {
    lines.push('No mistakes or blunders found on your side. Clean game! 👏 Step through the inaccuracies to polish further.');
  }
  lines.push('Tap a key moment, then **Explain this move** for the details.');
  return lines.join('\n\n');
}

const FAMILY_NOTES = {
  'Italian Game': 'White aims the bishop at f7 (Black\'s weakest square), castles fast, and often plays c3 + d4 to build a big centre.',
  'Ruy Lopez': 'White pressures the knight that defends e5, planning a slow build-up with c3, d4 and a kingside attack. Black usually answers with ...a6 and ...b5.',
  'Sicilian Defense': 'Black fights for the centre from the side with ...c5, creating an unbalanced game. White often attacks the king; Black counterattacks on the queenside along the c-file.',
  'French Defense': 'Black builds a solid pawn chain with ...e6 and ...d5, then attacks White\'s centre with ...c5 and ...f6. The light-squared bishop is Black\'s problem piece.',
  'Caro-Kann Defense': 'A solid defence: ...c6 and ...d5 challenge the centre while keeping the light-squared bishop free to develop before ...e6.',
  "Queen's Gambit Declined": 'Black keeps a strong pawn on d5 with ...e6, develops calmly, and aims for ...c5 or ...e5 later.',
  "Queen's Gambit Accepted": 'Black takes on c4, gives up the centre for a while, and wins time to develop. White usually gets the pawn back quickly.',
  'Slav Defense': 'Black supports d5 with ...c6 and keeps the c8 bishop free. Solid, with chances to grab the c4 pawn.',
  "King's Indian Defense": 'Black lets White take the centre, fianchettoes the bishop, and strikes back with ...e5 or ...c5, often followed by a kingside pawn storm.',
  'Nimzo-Indian Defense': 'Black pins the c3 knight to stop e4, often giving up the bishop to double White\'s pawns.',
  'London System': 'White sets up d4, Bf4, e3, c3 and Nf3 almost regardless of what Black does: solid and easy to learn.',
  'English Opening': 'White controls d5 from the side with c4 and often fianchettoes the bishop on g2.',
  'Scandinavian Defense': 'Black hits e4 straight away with ...d5. After exd5 Qxd5 the queen comes out early, so Black must be careful about lost time.',
  'Pirc Defense': 'Black lets White build a centre and plans to undermine it later with ...e5 or ...c5.',
  'Scotch Game': 'White opens the centre at once with d4, getting active pieces and open lines.',
  'Vienna Game': 'White develops the knight before the f-pawn, often preparing f4 for a kingside attack.',
  "King's Gambit": 'White gives the f-pawn to open the f-file and attack quickly. Sharp: both sides must know the lines.',
  'Dutch Defense': 'Black grabs e4 with ...f5 and often attacks on the kingside, at the cost of some king safety.',
  'Grünfeld Defense': 'Black lets White build a big centre, then attacks it with pieces and ...c5.',
  "Petrov's Defense": 'Black mirrors White\'s attack on e4 with ...Nf6. Very solid, but avoid copying White for too long.',
};

/** Teach an opening line from the book. */
export function openingLesson(o, color, record) {
  const lines = [];
  lines.push(`**${o.name}** (${o.eco})`);
  lines.push(FAMILY_NOTES[o.family] || 'Follow the opening principles: fight for the centre, develop knights and bishops, castle early, and don\'t move the same piece twice without a reason.');
  if (record) lines.push(`Your record with it as ${color}: ${record.w}W ${record.d}D ${record.l}L.`);
  const c = new Chess();
  const notes = [];
  for (const san of o.moves) {
    const before = new Chess(c.fen());
    const m = c.move(san);
    const num = `${before.moveNumber()}${m.color === 'w' ? '.' : '...'}`;
    notes.push(`- **${num} ${m.san}** ${moveIdea(before, m)}.`);
  }
  lines.push('### Move by move');
  lines.push(notes.join('\n'));
  const mat = materialCount(c);
  const d = mat.w - mat.b;
  if (d !== 0) lines.push(`Note: by the end of the line ${d > 0 ? 'White' : 'Black'} is ${Math.abs(d)} point${Math.abs(d) > 1 ? 's' : ''} up — this is a gambit, so the other side plays for quick development and attack.`);
  lines.push(`### Practise\nDrill it as ${color || 'your colour'} until you get **Perfect** twice in a row, then play it out against the engine from the end of the line.`);
  return lines.join('\n\n');
}

/** Why the next book move in a drill is played. */
export function nextMoveNote(o, ply) {
  const c = new Chess();
  for (const s of o.moves.slice(0, ply)) c.move(s);
  if (ply >= o.moves.length) return 'You reached the end of this line.';
  const before = new Chess(c.fen());
  const m = c.move(o.moves[ply]);
  return `**${before.moveNumber()}${m.color === 'w' ? '.' : '...'} ${m.san}** ${moveIdea(before, m)}.\n\n${FAMILY_NOTES[o.family] || ''}`;
}

/** Patterns across recent games (summaries from chesscom.summarize + opening). */
export function gamesReport(games) {
  if (!games.length) return 'No games to look at yet.';
  const tally = (arr) => arr.reduce((t, g) => (t[g.result]++, t), { win: 0, draw: 0, loss: 0 });
  const score = (t) => (t.win + t.draw / 2) / Math.max(1, t.win + t.draw + t.loss);
  const fmt = (t) => `${t.win}W ${t.draw}D ${t.loss}L (${Math.round(score(t) * 100)}%)`;
  const lines = [];
  const all = tally(games);
  lines.push(`**Last ${games.length} games:** ${fmt(all)}`);
  const w = tally(games.filter((g) => g.color === 'white'));
  const b = tally(games.filter((g) => g.color === 'black'));
  lines.push(`As White ${fmt(w)} · as Black ${fmt(b)}`);
  const byClass = {};
  for (const g of games) (byClass[g.timeClass] ||= []).push(g);
  lines.push(Object.entries(byClass).map(([k, v]) => `${k}: ${fmt(tally(v))}`).join(' · '));

  const fams = {};
  for (const g of games) {
    const k = `${g.opening ? g.opening.family : 'Unknown'}|${g.color}`;
    (fams[k] ||= []).push(g);
  }
  const ranked = Object.entries(fams).filter(([k, v]) => v.length >= 3 && !k.startsWith('Unknown')).map(([k, v]) => ({ k, t: tally(v), n: v.length }));
  ranked.sort((a, b2) => score(a.t) - score(b2.t));
  const worst = ranked[0];
  const best = ranked[ranked.length - 1];
  if (best && best !== worst) lines.push(`**Best opening:** ${best.k.replace('|', ' as ')} — ${fmt(best.t)}.`);
  if (worst && score(worst.t) < 0.5) lines.push(`**Costing you points:** ${worst.k.replace('|', ' as ')} — ${fmt(worst.t)}.`);

  const losses = games.filter((g) => g.result === 'loss');
  const how = {};
  for (const g of losses) how[g.how] = (how[g.how] || 0) + 1;
  const howText = Object.entries(how).sort((a, b2) => b2[1] - a[1]).map(([k, v]) => `${v} by ${k === 'timeout' ? 'time' : k === 'resigned' ? 'resignation' : k}`).join(', ');
  if (losses.length) lines.push(`**How you lose:** ${howText}.`);
  const upsets = games.filter((g) => g.result === 'loss' && g.oppRating < g.myRating - 100).length;
  if (upsets >= 2) lines.push(`${upsets} losses came against lower-rated players — usually a sign of one-move blunders rather than missing knowledge.`);

  const plan = [];
  if ((how.timeout || 0) >= Math.max(2, losses.length * 0.3)) plan.push('**Clock:** you lose a lot on time. Play a longer time control for a week and aim to keep at least a third of your time after move 20.');
  if ((how.checkmated || 0) >= Math.max(2, losses.length * 0.3)) plan.push('**King safety:** you get mated often. Castle early, keep pawns in front of your king, and check your opponent\'s checks every move.');
  if (worst && score(worst.t) < 0.5) plan.push(`**Openings:** drill the ${worst.k.split('|')[0]} (Openings tab → My repertoire → 🎯 Drill) and review your losses in it.`);
  if (upsets >= 2 || (how.resigned || 0) >= Math.max(2, losses.length * 0.4)) plan.push('**Blunder check:** in Play, keep Coach mode on so every slip gets flagged. Before each move ask "what can they take?"');
  plan.push('**Review:** open your last three losses in Review and read the key moments. Spot the pattern before your next session.');
  lines.push('### Two-week plan');
  lines.push(plan.map((p) => `- ${p}`).join('\n'));
  return lines.join('\n\n');
}

export const BUILTIN_HELP = `The **built-in coach** works offline and doesn't chat. It explains positions using Stockfish and simple pattern checks.

Use the 🎓 buttons:
- **Review** → *Explain this move* or *Coach game review*
- **Openings** → *Ask coach* or *Why this move?*
- **Play** → *Ask coach* or *Why?* after a flagged move
- **Home** → *Coach me on my recent games*

To type questions in your own words, set up the **Iron Flag AI** coach in ⚙ Settings.`;
