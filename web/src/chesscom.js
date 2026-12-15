// chess.com Published-Data API (public, read-only, no login needed).
// Inside the Android app, requests go through a native proxy at /chesscom/ (same origin, app
// User-Agent) because chess.com's Cloudflare challenges browser-looking clients.
const IN_APP = location.hostname === 'appassets.androidplatform.net';
const API = IN_APP ? '/chesscom/pub/player/' : 'https://api.chess.com/pub/player/';
const cache = new Map();

async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  const r = await fetch(url);
  if (r.status === 404) throw new Error('chess.com user not found');
  if (r.status === 429) throw new Error('chess.com is rate-limiting us, try again in a minute');
  if (!r.ok) throw new Error(`chess.com error ${r.status}`);
  const j = await r.json();
  cache.set(url, j);
  return j;
}

const u = (name) => API + encodeURIComponent(name.trim().toLowerCase());

export const getProfile = (name) => getJson(u(name));
export const getStats = (name) => getJson(u(name) + '/stats');

/** Most recent standard-chess games first. */
export async function getRecentGames(name, { months = 2, max = 120 } = {}) {
  const { archives = [] } = await getJson(u(name) + '/games/archives');
  const games = [];
  for (const url of archives.slice(-months).reverse()) {
    const m = await getJson(IN_APP ? url.replace('https://api.chess.com/', '/chesscom/') : url);
    games.push(...(m.games || []).filter((g) => g.rules === 'chess' && g.pgn).reverse());
    if (games.length >= max) break;
  }
  return games.slice(0, max);
}

export function clearCache() {
  cache.clear();
}

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

/** Summarise a chess.com game from `me`'s point of view. */
export function summarize(g, me) {
  const meLower = (me || '').toLowerCase();
  const color = g.black.username.toLowerCase() === meLower ? 'black' : 'white';
  const mine = g[color];
  const opp = g[color === 'white' ? 'black' : 'white'];
  const result = mine.result === 'win' ? 'win' : DRAWS.has(mine.result) ? 'draw' : 'loss';
  const how = result === 'win' ? opp.result : mine.result;
  return {
    id: g.url,
    url: g.url,
    pgn: g.pgn,
    color,
    result,
    how,
    myRating: mine.rating,
    opponent: opp.username,
    oppRating: opp.rating,
    timeClass: g.time_class,
    timeControl: g.time_control,
    rated: g.rated,
    endTime: g.end_time,
    ecoUrl: g.eco || '',
  };
}
