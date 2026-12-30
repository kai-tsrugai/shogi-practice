/* 将棋れんしゅう 盤面の描画と操作（クリック・ドラッグ＆ドロップ対応） */
(function (global) {
  'use strict';
  const E = global.ShogiEngine;

  // 盤の座標：row 0..8（上から下＝一〜九段）、col 0..8（左から右＝９〜１筋）
  function BoardView(opts) {
    this.container = opts.container;      // 盤を描く親要素（正方形）
    this.onSelect = opts.onSelect || function () {};
    this.orientation = opts.orientation || E.SENTE; // 手前側の手番
    this.interactive = false;
    this.state = null;
    this.selected = null;       // 選択中のマス [r,c]
    this.legalTargets = [];     // {r,c,promote}
    this.lastMove = null;       // {from:[r,c]|null, to:[r,c]}
    this.checkSquare = null;    // 王手されている玉の位置
    this.hintMove = null;       // ヒント表示 {from,to}
    this.flipped = false;
    this.cellEls = [];          // 盤上のマスDOM
    this.lastMoveTo = null;     // 直前に動いたマス（アニメーション用）
    this.build();
  }

  BoardView.prototype.build = function () {
    const self = this;
    this.container.innerHTML = '';
    this.container.classList.add('board');
    this.grid = document.createElement('div');
    this.grid.className = 'board-grid';
    this.container.appendChild(this.grid);
    this.coordsTop = document.createElement('div');
    this.coordsTop.className = 'board-coords coords-top';
    this.coordsRight = document.createElement('div');
    this.coordsRight.className = 'board-coords coords-right';
    this.container.appendChild(this.coordsTop);
    this.container.appendChild(this.coordsRight);
    this.cellEls = [];
    for (let r = 0; r < 9; r++) {
      this.cellEls.push([]);
      for (let c = 0; c < 9; c++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.dataset.r = r; cell.dataset.c = c;
        const p = document.createElement('div');
        p.className = 'piece-layer';
        cell.appendChild(p);
        this.cellEls[r].push({ cell: cell, layer: p });
        this.grid.appendChild(cell);
      }
    }
    this.container.addEventListener('click', function (ev) {
      const cell = ev.target.closest('.cell');
      if (!cell) return;
      self.handleSquareClick(+cell.dataset.r, +cell.dataset.c, false);
    });
    // ドラッグ＆ドロップ（ポインターイベント：マウス・タッチ両対応）
    this.grid.addEventListener('pointerdown', function (ev) {
      if (!self.interactive || !self.state) return;
      if (ev.button !== undefined && ev.button !== 0) return;
      const piece = ev.target.closest('.piece');
      if (!piece) return;
      const r = +piece.dataset.r, c = +piece.dataset.c;
      if (piece.dataset.side !== String(self.state.side)) return; // 動かせるのは手番の駒だけ
      ev.preventDefault();
      self.dragStart = { r: r, c: c, x: ev.clientX, y: ev.clientY, moved: false, ghost: null, piece: piece };
      const move = function (e2) { self.dragMove(e2); };
      const up = function (e2) { self.dragEnd(e2, move, up); };
      global.addEventListener('pointermove', move);
      global.addEventListener('pointerup', up);
      global.addEventListener('pointercancel', up);
    });
  };

  BoardView.prototype.dragMove = function (ev) {
    const d = this.dragStart;
    if (!d) return;
    if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 7) return;
    if (!d.moved) {
      d.moved = true;
      // アプリ側の選択ロジックを呼んでからゴーストを作る
      this.onSelect(d.r, d.c);
      if (!this.selected) return; // 選択できなかった（動かせない駒など）
      const ghost = d.piece.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.classList.remove('dragging');
      ghost.style.position = 'fixed';
      ghost.style.pointerEvents = 'none';
      ghost.style.zIndex = '9999';
      ghost.style.opacity = '0.85';
      document.body.appendChild(ghost);
      d.ghost = ghost;
    }
    if (d.ghost) {
      const rect = d.ghost.getBoundingClientRect();
      d.ghost.style.left = (ev.clientX - rect.width / 2) + 'px';
      d.ghost.style.top = (ev.clientY - rect.height / 2) + 'px';
    }
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    const cell = el && el.closest ? el.closest('.cell') : null;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) this.cellEls[r][c].cell.classList.remove('drag-over');
    if (cell) cell.classList.add('drag-over');
  };

  BoardView.prototype.dragEnd = function (ev, move, up) {
    global.removeEventListener('pointermove', move);
    global.removeEventListener('pointerup', up);
    global.removeEventListener('pointercancel', up);
    const d = this.dragStart;
    this.dragStart = null;
    if (!d) return;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) this.cellEls[r][c].cell.classList.remove('drag-over');
    if (d.ghost) d.ghost.remove();
    if (!d.moved) return; // ただのクリックは click イベントで処理
    this._justDragged = true;
    setTimeout(() => { this._justDragged = false; }, 30);
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    const cell = el && el.closest ? el.closest('.cell') : null;
    if (cell) this.handleSquareClick(+cell.dataset.r, +cell.dataset.c, true);
  };

  // 盤上のマスがクリック（またはドロップ）された
  BoardView.prototype.handleSquareClick = function (r, c, fromDrag) {
    if (!this.interactive || !this.state) return;
    if (!fromDrag && this._justDragged) return;
    this.onSelect(r, c);
  };

  // 盤の向き：flipped=false のとき手前（下）が先手
  BoardView.prototype.displayPos = function (r, c) {
    if (this.flipped) return [8 - r, 8 - c];
    return [r, c];
  };

  BoardView.prototype.render = function () {
    const st = this.state;
    if (!st) return;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const cellInfo = this.cellEls[r][c];
      const cell = cellInfo.cell;
      cell.classList.remove('selected', 'last-from', 'last-to', 'target', 'target-capture', 'check', 'hint', 'promote-target', 'drag-over');
      cellInfo.layer.innerHTML = '';
      const dp = this.displayPos(r, c);
      cell.style.gridRow = String(dp[0] + 1);
      cell.style.gridColumn = String(dp[1] + 1);
      const p = st.board[r][c];
      if (p) {
        const el = this.makePieceEl(p.t, p.s, r, c);
        cellInfo.layer.appendChild(el);
      }
    }
    // 筋・段のラベル
    let topHtml = '', rightHtml = '';
    const ZEN = E.ZEN, RANKS = '一二三四五六七八九';
    for (let i = 0; i < 9; i++) {
      topHtml += '<span>' + (this.flipped ? ZEN[i] : ZEN[8 - i]) + '</span>';
      rightHtml += '<span>' + RANKS[this.flipped ? 8 - i : i] + '</span>';
    }
    this.coordsTop.innerHTML = topHtml;
    this.coordsRight.innerHTML = rightHtml;
    // ハイライト
    if (this.lastMove) {
      if (this.lastMove.from) this.cellEls[this.lastMove.from[0]][this.lastMove.from[1]].cell.classList.add('last-from');
      this.cellEls[this.lastMove.to[0]][this.lastMove.to[1]].cell.classList.add('last-to');
    }
    if (this.selected) this.cellEls[this.selected[0]][this.selected[1]].cell.classList.add('selected');
    const self = this;
    (this.legalTargets || []).forEach(function (t) {
      const info = self.cellEls[t.r][t.c];
      const target = st.board[t.r][t.c];
      info.cell.classList.add(target ? 'target-capture' : 'target');
      if (t.promote) info.cell.classList.add('promote-target');
    });
    if (this.checkSquare) this.cellEls[this.checkSquare[0]][this.checkSquare[1]].cell.classList.add('check');
    if (this.hintMove) {
      if (this.hintMove.from) this.cellEls[this.hintMove.from[0]][this.hintMove.from[1]].cell.classList.add('hint');
      this.cellEls[this.hintMove.to[0]][this.hintMove.to[1]].cell.classList.add('hint');
    }
  };

  // 駒のDOM（五角形の駒）を作る
  BoardView.prototype.makePieceEl = function (t, side, r, c) {
    const el = document.createElement('div');
    el.className = 'piece' + (E.isPromoted(t) ? ' promoted' : '') + (side === E.GOTE ? ' gote' : ' sente');
    el.dataset.t = t; el.dataset.side = String(side);
    if (r !== undefined) { el.dataset.r = r; el.dataset.c = c; }
    const shape = document.createElement('div');
    shape.className = 'piece-shape';
    el.appendChild(shape);
    const label = document.createElement('span');
    label.className = 'piece-label';
    label.textContent = E.pieceName(t, side);
    if (E.isPromoted(t)) label.classList.add('red');
    el.appendChild(label);
    return el;
  };

  global.BoardView = BoardView;
})(typeof window !== 'undefined' ? window : globalThis);
