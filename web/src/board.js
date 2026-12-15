// Touch-friendly chessboard: tap-tap or drag to move, arrows, highlights.
const FILES = 'abcdefgh';

export class Board {
  /**
   * @param {HTMLElement} el
   * @param {{onMove?: (m:{from:string,to:string,promotion?:string})=>boolean|void, canMove?: (color:string)=>boolean}} opts
   */
  constructor(el, opts = {}) {
    this.el = el;
    this.onMove = opts.onMove || null;
    this.canMove = opts.canMove || (() => !!this.onMove);
    this.orientation = 'white';
    this.chess = null;
    this.lastMove = null;
    this.arrows = [];
    this.marks = {}; // square -> css class
    this.selected = null;
    this.targets = [];
    this.drag = null;

    el.classList.add('board');
    el.innerHTML = '';
    this.grid = document.createElement('div');
    this.grid.className = 'board-grid';
    el.appendChild(this.grid);
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'board-arrows');
    this.svg.setAttribute('viewBox', '0 0 8 8');
    el.appendChild(this.svg);
    this.promo = document.createElement('div');
    this.promo.className = 'promo hidden';
    el.appendChild(this.promo);

    this.squares = {};
    for (let i = 0; i < 64; i++) {
      const sq = document.createElement('div');
      sq.className = 'sq';
      this.grid.appendChild(sq);
    }
    this.grid.addEventListener('pointerdown', (e) => this.pointerDown(e));
    window.addEventListener('pointermove', (e) => this.pointerMove(e));
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    window.addEventListener('pointercancel', () => this.endDrag());
  }

  squareAt(clientX, clientY) {
    const r = this.grid.getBoundingClientRect();
    const x = Math.floor(((clientX - r.left) / r.width) * 8);
    const y = Math.floor(((clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this.orientation === 'white' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
  }

  indexOf(square) {
    const f = FILES.indexOf(square[0]);
    const r = +square[1];
    return this.orientation === 'white' ? (8 - r) * 8 + f : (r - 1) * 8 + (7 - f);
  }

  xy(square) {
    const i = this.indexOf(square);
    return [(i % 8) + 0.5, Math.floor(i / 8) + 0.5];
  }

  setOrientation(o) {
    this.orientation = o;
    this.render();
  }

  flip() {
    this.setOrientation(this.orientation === 'white' ? 'black' : 'white');
  }

  setPosition(chess, lastMove = null) {
    this.chess = chess;
    this.lastMove = lastMove;
    this.selected = null;
    this.targets = [];
    this.render();
  }

  setArrows(arrows) {
    this.arrows = arrows || [];
    this.renderArrows();
  }

  setMarks(marks) {
    this.marks = marks || {};
    this.render();
  }

  render() {
    if (!this.chess) return;
    const board = this.chess.board();
    const cells = this.grid.children;
    const inCheck = this.chess.inCheck();
    const turn = this.chess.turn();
    for (let rank = 8; rank >= 1; rank--) {
      for (let f = 0; f < 8; f++) {
        const square = FILES[f] + rank;
        const cell = cells[this.indexOf(square)];
        const piece = board[8 - rank][f];
        const light = (f + rank) % 2 === 1;
        let cls = 'sq ' + (light ? 'light' : 'dark');
        if (this.lastMove && (this.lastMove.from === square || this.lastMove.to === square)) cls += ' last';
        if (this.selected === square) cls += ' selected';
        if (this.targets.includes(square)) cls += piece ? ' target-capture' : ' target';
        if (inCheck && piece && piece.type === 'k' && piece.color === turn) cls += ' check';
        if (this.marks[square]) cls += ' ' + this.marks[square];
        cell.className = cls;
        cell.innerHTML = '';
        if (piece) {
          const img = document.createElement('img');
          img.src = `pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
          img.draggable = false;
          img.className = 'piece';
          if (this.drag && this.drag.from === square) img.classList.add('dragging-src');
          cell.appendChild(img);
        }
        // coordinates on edge squares
        const idx = this.indexOf(square);
        if (idx % 8 === 0) cell.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank}</span>`);
        if (Math.floor(idx / 8) === 7) cell.insertAdjacentHTML('beforeend', `<span class="coord file">${FILES[f]}</span>`);
      }
    }
    this.renderArrows();
  }

  renderArrows() {
    const parts = [];
    const colors = new Set();
    for (const a of this.arrows) {
      if (!a || !a.from || !a.to) continue;
      const color = a.color || '#15781B';
      colors.add(color);
      const [x1, y1] = this.xy(a.from);
      const [x2, y2] = this.xy(a.to);
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ex = x2 - (dx / len) * 0.35, ey = y2 - (dy / len) * 0.35;
      const id = 'ah' + color.replace(/[^a-z0-9]/gi, '');
      parts.push(`<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="0.16" stroke-linecap="round" opacity="0.8" marker-end="url(#${id})"/>`);
    }
    const defs = [...colors].map((c) => {
      const id = 'ah' + c.replace(/[^a-z0-9]/gi, '');
      return `<marker id="${id}" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L4,2 L0,4 z" fill="${c}" opacity="0.8"/></marker>`;
    });
    this.svg.innerHTML = `<defs>${defs.join('')}</defs>${parts.join('')}`;
  }

  movable(square) {
    if (!this.chess || !this.onMove) return false;
    const p = this.chess.get(square);
    return !!p && p.color === this.chess.turn() && this.canMove(p.color);
  }

  select(square) {
    this.selected = square;
    this.targets = square ? this.chess.moves({ square, verbose: true }).map((m) => m.to) : [];
    this.render();
  }

  pointerDown(e) {
    if (!this.chess || !this.onMove) return;
    const square = this.squareAt(e.clientX, e.clientY);
    if (!square) return;
    if (this.selected && this.targets.includes(square)) {
      this.tryMove(this.selected, square);
      return;
    }
    if (this.movable(square)) {
      e.preventDefault();
      this.select(square);
      const cellImg = this.grid.children[this.indexOf(square)].querySelector('img');
      if (cellImg) {
        const ghost = cellImg.cloneNode();
        ghost.className = 'piece ghost';
        const size = this.grid.getBoundingClientRect().width / 8;
        ghost.style.width = ghost.style.height = size + 'px';
        document.body.appendChild(ghost);
        this.drag = { from: square, ghost, size, moved: false, x0: e.clientX, y0: e.clientY };
        this.positionGhost(e);
      }
    } else {
      this.select(null);
    }
  }

  positionGhost(e) {
    if (!this.drag) return;
    const { ghost, size } = this.drag;
    ghost.style.left = e.clientX - size / 2 + 'px';
    ghost.style.top = e.clientY - size / 2 + 'px';
  }

  pointerMove(e) {
    if (!this.drag) return;
    if (!this.drag.moved && Math.hypot(e.clientX - this.drag.x0, e.clientY - this.drag.y0) > 6) {
      this.drag.moved = true;
      this.drag.ghost.classList.add('visible');
      this.render();
    }
    this.positionGhost(e);
  }

  pointerUp(e) {
    if (!this.drag) return;
    const { from, moved } = this.drag;
    this.endDrag();
    if (!moved) return; // it was a tap: keep selection
    const to = this.squareAt(e.clientX, e.clientY);
    if (to && to !== from && this.targets.includes(to)) this.tryMove(from, to);
    else this.render();
  }

  endDrag() {
    if (this.drag) {
      this.drag.ghost.remove();
      this.drag = null;
    }
  }

  async tryMove(from, to) {
    const piece = this.chess.get(from);
    let promotion;
    if (piece && piece.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this.askPromotion(piece.color);
      if (!promotion) {
        this.select(null);
        return;
      }
    }
    this.selected = null;
    this.targets = [];
    const ok = this.onMove({ from, to, promotion });
    if (ok === false) this.render();
  }

  askPromotion(color) {
    return new Promise((resolve) => {
      this.promo.innerHTML = '';
      for (const t of ['q', 'r', 'b', 'n']) {
        const b = document.createElement('button');
        b.innerHTML = `<img src="pieces/${color}${t.toUpperCase()}.svg">`;
        b.onclick = (ev) => {
          ev.stopPropagation();
          this.promo.classList.add('hidden');
          resolve(t);
        };
        this.promo.appendChild(b);
      }
      const cancel = document.createElement('button');
      cancel.textContent = '✕';
      cancel.className = 'promo-cancel';
      cancel.onclick = (ev) => {
        ev.stopPropagation();
        this.promo.classList.add('hidden');
        resolve(null);
      };
      this.promo.appendChild(cancel);
      this.promo.classList.remove('hidden');
    });
  }
}

export function uciToMove(uci) {
  if (!uci || uci.length < 4) return null;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}
