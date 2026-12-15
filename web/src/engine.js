// Stockfish (WASM, lite single-threaded) running in a Web Worker on the phone.

export class Engine {
  constructor(path = 'engine/stockfish-19-lite-single.js') {
    this.worker = new Worker(path);
    this.listeners = new Set();
    this.worker.onmessage = (e) => {
      const line = String(e.data);
      for (const l of [...this.listeners]) l(line);
    };
    this.queue = Promise.resolve();
    this.generation = 0;
    this.options = {};
    this.ready = this.waitFor('uci', 'uciok').then(() => this.waitFor('isready', 'readyok'));
  }

  send(cmd) {
    this.worker.postMessage(cmd);
  }

  waitFor(cmd, token) {
    return new Promise((resolve) => {
      const f = (line) => {
        if (line.startsWith(token)) {
          this.listeners.delete(f);
          resolve();
        }
      };
      this.listeners.add(f);
      this.send(cmd);
    });
  }

  setOption(name, value) {
    if (this.options[name] === value) return;
    this.options[name] = value;
    this.send(`setoption name ${name} value ${value}`);
  }

  /** Cancel everything queued and stop the current search. */
  cancelAll() {
    this.generation++;
    this.send('stop');
  }

  /**
   * Analyse a position.
   * Scores in the result are from WHITE's point of view.
   * @returns {Promise<null | {bestmove:string, lines:{multipv:number, cp?:number, mate?:number, pv:string[], depth:number}[]}>}
   */
  analyze(fen, { depth = 14, multipv = 1, movetime = null, elo = null, onInfo = null } = {}) {
    const gen = this.generation;
    const job = async () => {
      await this.ready;
      if (gen !== this.generation) return null;
      this.applyStrength(elo);
      this.setOption('MultiPV', multipv);
      await this.waitFor('isready', 'readyok');
      if (gen !== this.generation) return null;
      const whiteToMove = fen.split(' ')[1] !== 'b';
      const lines = new Map();
      return new Promise((resolve) => {
        const f = (line) => {
          if (line.startsWith('info') && line.includes(' pv ')) {
            const info = parseInfo(line);
            if (info) {
              if (!whiteToMove) {
                if (info.cp != null) info.cp = -info.cp;
                if (info.mate != null) info.mate = -info.mate;
              }
              lines.set(info.multipv, info);
              if (onInfo) onInfo(info);
            }
          } else if (line.startsWith('bestmove')) {
            this.listeners.delete(f);
            const bestmove = line.split(' ')[1];
            resolve({
              bestmove: bestmove === '(none)' ? null : bestmove,
              lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv),
            });
          }
        };
        this.listeners.add(f);
        this.send(`position fen ${fen}`);
        if (movetime) this.send(`go movetime ${movetime}${depth ? ' depth ' + depth : ''}`);
        else this.send(`go depth ${depth}`);
      });
    };
    const p = this.queue.then(job, job);
    this.queue = p.catch(() => null);
    return p;
  }

  applyStrength(elo) {
    if (!elo) {
      this.setOption('UCI_LimitStrength', 'false');
      this.setOption('Skill Level', 20);
      return;
    }
    if (elo >= 1320) {
      this.setOption('Skill Level', 20);
      this.setOption('UCI_LimitStrength', 'true');
      this.setOption('UCI_Elo', Math.min(3190, elo));
    } else {
      // Below Stockfish's UCI_Elo floor: use Skill Level (0..5) instead.
      this.setOption('UCI_LimitStrength', 'false');
      this.setOption('Skill Level', Math.max(0, Math.round((elo - 600) / 140)));
    }
  }
}

function parseInfo(line) {
  const t = line.split(' ');
  const out = { multipv: 1, depth: 0, pv: [] };
  for (let i = 0; i < t.length; i++) {
    switch (t[i]) {
      case 'depth': out.depth = +t[++i]; break;
      case 'multipv': out.multipv = +t[++i]; break;
      case 'score':
        if (t[i + 1] === 'cp') out.cp = +t[i + 2];
        else if (t[i + 1] === 'mate') out.mate = +t[i + 2];
        i += 2;
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') return null;
        break;
      case 'pv': out.pv = t.slice(i + 1); i = t.length; break;
    }
  }
  return out;
}

let shared = null;
export function engine() {
  if (!shared) shared = new Engine();
  return shared;
}

// ---- evaluation helpers -------------------------------------------------

/** White-POV win percentage 0..100 (Lichess formula). */
export function winPct(ev) {
  if (!ev) return 50;
  if (ev.mate != null) return ev.mate > 0 ? 100 : ev.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, ev.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatEval(ev) {
  if (!ev) return '…';
  if (ev.mate != null) return ev.mate === 0 ? '#' : (ev.mate > 0 ? '+' : '-') + 'M' + Math.abs(ev.mate);
  const v = ev.cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

/** Accuracy (0..100) of a single move given win% before/after for the mover. */
export function moveAccuracy(wpBefore, wpAfter) {
  const drop = Math.max(0, wpBefore - wpAfter);
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

export function classify(drop, isBest) {
  if (isBest) return 'best';
  if (drop >= 20) return 'blunder';
  if (drop >= 10) return 'mistake';
  if (drop >= 5) return 'inaccuracy';
  return 'good';
}
