// Opening book from lichess-org/chess-openings (CC0).
let db = null;
let bySeq = null;

export async function loadOpenings() {
  if (db) return db;
  const rows = await (await fetch('openings.json')).json();
  db = rows.map(([eco, name, pgn], i) => ({ id: i, eco, name, pgn, moves: sanList(pgn), family: name.split(':')[0] }));
  bySeq = new Map();
  for (const o of db) bySeq.set(o.moves.join(' '), o);
  return db;
}

/** Extract SAN moves from PGN (headers, comments, variations, NAGs, numbers removed). */
export function sanList(pgn) {
  let text = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, ' ');
  text = text.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  // strip nested variations
  let prev;
  do {
    prev = text;
    text = text.replace(/\([^()]*\)/g, ' ');
  } while (text !== prev);
  return text
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/[!?]+$/, ''))
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}

/** Longest book opening matching the start of a SAN move list. Returns {opening, plies}. */
export function identify(sans) {
  if (!bySeq) return null;
  for (let i = Math.min(sans.length, 36); i > 0; i--) {
    const o = bySeq.get(sans.slice(0, i).join(' '));
    if (o) return { opening: o, plies: i };
  }
  return null;
}

export function search(q, limit = 60) {
  if (!db) return [];
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const res = [];
  for (const o of db) {
    const hay = (o.eco + ' ' + o.name).toLowerCase();
    if (terms.every((t) => hay.includes(t))) {
      res.push(o);
      if (res.length >= limit) break;
    }
  }
  return res;
}

export function linesInFamily(family) {
  return db ? db.filter((o) => o.family === family) : [];
}

export const POPULAR = [
  'Italian Game', 'Ruy Lopez', 'Sicilian Defense', 'French Defense', 'Caro-Kann Defense',
  "Queen's Gambit Declined", "Queen's Gambit Accepted", 'Slav Defense', "King's Indian Defense",
  'Nimzo-Indian Defense', 'London System', 'English Opening', 'Scandinavian Defense',
  'Pirc Defense', 'Scotch Game', 'Vienna Game', "King's Gambit", 'Dutch Defense',
  'Grünfeld Defense', 'Petrov\'s Defense',
];
