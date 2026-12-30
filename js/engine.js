/* 将棋れんしゅう ルールエンジン（本将棋：移動・成り・持ち駒・二歩・打ち歩詰め・王手・詰み） */
(function (global) {
  'use strict';

  const SENTE = 1, GOTE = -1;
  const BASE_TYPES = ['P', 'L', 'N', 'S', 'G', 'B', 'R', 'K'];
  const PROMOTABLE = { P: 1, L: 1, N: 1, S: 1, B: 1, R: 1 };
  const KANJI = { P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', K: '玉' };
  const KANJI_PROMOTED = { P: 'と', L: '成香', N: '成桂', S: '成銀', B: '馬', R: '龍' };
  const KANJI_GOTE = { P: '歩', L: '香', N: '桂', S: '銀', G: '金', B: '角', R: '飛', K: '玉' };
  const VALUES = { P: 100, L: 300, N: 320, S: 450, G: 520, B: 780, R: 900, K: 0, '+P': 620, '+L': 580, '+N': 600, '+S': 560, '+B': 1150, '+R': 1400 };

  function baseType(t) { return t.length > 1 ? t.slice(1) : t; }
  function isPromoted(t) { return t.length > 1 && t[0] === '+'; }

  // 駒の表示名（成駒は「龍」「馬」「と」など）
  function pieceName(t, side) {
    if (isPromoted(t)) return KANJI_PROMOTED[t.slice(1)];
    return side === GOTE ? KANJI_GOTE[t] : KANJI[t];
  }

  function emptyHand() { return { P: 0, L: 0, N: 0, S: 0, G: 0, B: 0, R: 0 }; }
  function cloneHand(h) { return { P: h.P, L: h.L, N: h.N, S: h.S, G: h.G, B: h.B, R: h.R }; }

  function newGame() {
    const sfen = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';
    return fromSfen(sfen);
  }

  // 平手初期配置（暗記用）
  function startBoard() { return newGame().board; }

  function fromSfen(sfen) {
    const parts = sfen.trim().split(/\s+/);
    const rows = parts[0].split('/');
    const board = [];
    for (let r = 0; r < 9; r++) {
      const row = [];
      let c = 0;
      let i = 0;
      const s = rows[r];
      while (i < s.length) {
        let promote = false;
        if (s[i] === '+') { promote = true; i++; }
        const ch = s[i]; i++;
        if (/[1-9]/.test(ch)) {
          for (let k = 0; k < parseInt(ch, 10); k++) row.push(null);
        } else {
          const side = ch === ch.toUpperCase() ? SENTE : GOTE;
          const t = (promote ? '+' : '') + ch.toUpperCase();
          row.push({ t: t, s: side });
        }
      }
      while (row.length < 9) row.push(null);
      board.push(row);
    }
    const side = parts[1] === 'w' ? GOTE : SENTE;
    const hands = { 1: emptyHand(), '-1': emptyHand() };
    if (parts[2] && parts[2] !== '-') {
      const re = /(\d*)([PLNSGBRplnsgbr])/g; let m;
      while ((m = re.exec(parts[2]))) {
        const n = m[1] ? parseInt(m[1], 10) : 1;
        const ch = m[2];
        const sd = ch === ch.toUpperCase() ? SENTE : GOTE;
        hands[String(sd)][ch.toUpperCase()] += n;
      }
    }
    const moveNum = parts[3] ? parseInt(parts[3], 10) : 1;
    return { board: board, side: side, hands: hands, moveNum: moveNum };
  }

  function toSfen(st) {
    const rows = [];
    for (let r = 0; r < 9; r++) {
      let s = '', empty = 0;
      for (let c = 0; c < 9; c++) {
        const p = st.board[r][c];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        const ch = baseType(p.t);
        s += (isPromoted(p.t) ? '+' : '') + (p.s === SENTE ? ch : ch.toLowerCase());
      }
      if (empty) s += empty;
      rows.push(s);
    }
    let hand = '';
    const order = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
    for (const k of order) { const n = st.hands['1'][k]; if (n) hand += (n > 1 ? n : '') + k; }
    for (const k of order) { const n = st.hands['-1'][k]; if (n) hand += (n > 1 ? n : '') + k.toLowerCase(); }
    return rows.join('/') + ' ' + (st.side === SENTE ? 'b' : 'w') + ' ' + (hand || '-') + ' ' + st.moveNum;
  }

  function cloneState(st) {
    const board = st.board.map(function (row) { return row.map(function (p) { return p ? { t: p.t, s: p.s } : null; }); });
    return { board: board, side: st.side, hands: { '1': cloneHand(st.hands['1']), '-1': cloneHand(st.hands['-1']) }, moveNum: st.moveNum };
  }

  function inBoard(r, c) { return r >= 0 && r < 9 && c >= 0 && c < 9; }

  // 駒の動き（攻撃できるマス）。駒の種類ごとの相対座標（先手から見た向き）。
  const STEP = {
    P: [[-1, 0]],
    L: [],
    N: [[-2, -1], [-2, 1]],
    S: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 1]],
    G: [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]],
    K: [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]],
    B: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    '+P': [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]],
    '+L': [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]],
    '+N': [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]],
    '+S': [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0]],
    '+B': [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    '+R': [[-1, 0], [0, -1], [0, 1], [1, 0]]
  };
  const SLIDE = { L: [[-1, 0]], B: [[-1, -1], [-1, 1], [1, -1], [1, 1]], R: [[-1, 0], [0, -1], [0, 1], [1, 0]] };
  const STEP_EXTRA = { '+B': [[-1, 0], [0, -1], [0, 1], [1, 0]], '+R': [[-1, -1], [-1, 1], [1, -1], [1, 1]] };
  const SLIDE_EXTRA = { '+B': [[-1, -1], [-1, 1], [1, -1], [1, 1]], '+R': [[-1, 0], [0, -1], [0, 1], [1, 0]] };

  // ある駒が利いているマスの一覧
  function attacksFrom(board, r, c, piece) {
    const res = [];
    const s = piece.s, t = piece.t;
    // テーブルは「先手から見た向き」で定義しているので、後手は上下反転（行に s を掛ける）
    function step(drs) {
      for (const d of drs) {
        const nr = r + d[0] * s, nc = c + d[1] * s;
        if (inBoard(nr, nc)) res.push([nr, nc]);
      }
    }
    function slide(dirs) {
      for (const d of dirs) {
        let nr = r + d[0] * s, nc = c + d[1] * s;
        while (inBoard(nr, nc)) {
          res.push([nr, nc]);
          if (board[nr][nc]) break;
          nr += d[0] * s; nc += d[1] * s;
        }
      }
    }
    if (STEP[t]) step(STEP[t]);
    if (SLIDE[t]) slide(SLIDE[t]);
    if (STEP_EXTRA[t]) step(STEP_EXTRA[t]);
    if (SLIDE_EXTRA[t]) slide(SLIDE_EXTRA[t]);
    return res;
  }

  // (r,c) が bySide の駒に利かれているか
  function isAttacked(board, r, c, bySide) {
    for (let rr = 0; rr < 9; rr++) {
      for (let cc = 0; cc < 9; cc++) {
        const p = board[rr][cc];
        if (!p || p.s !== bySide) continue;
        const t = p.t;
        const dr = r - rr, dc = c - cc;
        // 簡易チェック：利きの可能性がある駒だけ攻撃判定
        if (t === 'P') { if (dc === 0 && dr === -bySide) return true; continue; }
        if (t === 'L') {
          if (dc === 0 && dr * -bySide > 0) {
            let nr = rr - bySide, ok = true;
            while (nr !== r) { if (!inBoard(nr, c) || board[nr][c]) { ok = false; break; } nr -= bySide; }
            if (ok) return true;
          }
          continue;
        }
        if (t === 'N') {
          if (dr === -2 * bySide && Math.abs(dc) === 1) return true; continue;
        }
        const atk = attacksFrom(board, rr, cc, p);
        for (let i = 0; i < atk.length; i++) if (atk[i][0] === r && atk[i][1] === c) return true;
      }
    }
    return false;
  }

  function findKing(board, side) {
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (p && p.t === 'K' && p.s === side) return [r, c];
    }
    return null;
  }

  function inCheck(st, side) {
    const k = findKing(st.board, side);
    if (!k) return false;
    return isAttacked(st.board, k[0], k[1], -side);
  }

  // 成れるか（任意成り）
  function canPromote(piece, r, c, nr, nc) {
    if (!PROMOTABLE[piece.t]) return false;
    if (piece.s === SENTE) return r <= 2 || nr <= 2;
    return r >= 6 || nr >= 6;
  }
  // 成らなければならないか（強制成り）
  function mustPromote(piece, nr, nc) {
    const t = piece.t;
    if (t === 'P' || t === 'L') return (piece.s === SENTE && nr === 0) || (piece.s === GOTE && nr === 8);
    if (t === 'N') return (piece.s === SENTE && nr <= 1) || (piece.s === GOTE && nr >= 7);
    return false;
  }

  // 疑似合法手（自玉の安全は未チェック）
  function pseudoMoves(st) {
    const moves = [];
    const side = st.side, board = st.board;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const p = board[r][c];
      if (!p || p.s !== side) continue;
      const atk = attacksFrom(board, r, c, p);
      for (let i = 0; i < atk.length; i++) {
        const nr = atk[i][0], nc = atk[i][1];
        const target = board[nr][nc];
        if (target && target.s === side) continue;
        const prom = canPromote(p, r, c, nr, nc);
        const must = mustPromote(p, nr, nc);
        if (prom) {
          moves.push({ from: [r, c], to: [nr, nc], piece: p.t, promote: true, drop: null });
          if (!must) moves.push({ from: [r, c], to: [nr, nc], piece: p.t, promote: false, drop: null });
        } else if (!must) {
          moves.push({ from: [r, c], to: [nr, nc], piece: p.t, promote: false, drop: null });
        }
      }
    }
    // 持ち駒を打つ
    const hand = st.hands[String(side)];
    const order = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
    for (const t of order) {
      if (!hand[t]) continue;
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
        if (board[r][c]) continue;
        if (t === 'P') {
          if ((side === SENTE && r === 0) || (side === GOTE && r === 8)) continue;
          // 二歩
          let nifu = false;
          for (let rr = 0; rr < 9; rr++) { const q = board[rr][c]; if (q && q.s === side && q.t === 'P') { nifu = true; break; } }
          if (nifu) continue;
        }
        if (t === 'L' && ((side === SENTE && r === 0) || (side === GOTE && r === 8))) continue;
        if (t === 'N' && ((side === SENTE && r <= 1) || (side === GOTE && r >= 7))) continue;
        moves.push({ from: null, to: [r, c], piece: t, promote: false, drop: t });
      }
    }
    return moves;
  }

  // 手を適用した新しい状態を返す
  function applyMove(st, mv) {
    const ns = cloneState(st);
    const side = ns.side;
    const nr = mv.to[0], nc = mv.to[1];
    if (mv.drop) {
      ns.hands[String(side)][mv.drop]--;
      ns.board[nr][nc] = { t: mv.drop, s: side };
    } else {
      const fr = mv.from[0], fc = mv.from[1];
      const p = ns.board[fr][fc];
      ns.board[fr][fc] = null;
      const target = ns.board[nr][nc];
      if (target) {
        const bt = baseType(target.t);
        ns.hands[String(side)][bt]++;
      }
      ns.board[nr][nc] = { t: mv.promote ? '+' + baseType(p.t) : p.t, s: side };
    }
    ns.side = -side;
    ns.moveNum = st.moveNum + 1;
    return ns;
  }

  function sameMove(a, b) {
    if (!a || !b) return false;
    if ((a.drop || null) !== (b.drop || null)) return false;
    if (a.drop) return a.to[0] === b.to[0] && a.to[1] === b.to[1];
    return a.from && b.from && a.from[0] === b.from[0] && a.from[1] === b.from[1] && a.to[0] === b.to[0] && a.to[1] === b.to[1] && !!a.promote === !!b.promote;
  }

  // 合法手一覧
  function legalMoves(st) {
    const side = st.side;
    const ps = pseudoMoves(st);
    const res = [];
    for (let i = 0; i < ps.length; i++) {
      const mv = ps[i];
      const ns = applyMove(st, mv);
      if (!inCheck(ns, side)) res.push(mv);
    }
    return res;
  }

  // 指した後の状態で、相手が王手されているか（王手をかけたか）
  function isCheckAfter(ns) { return inCheck(ns, ns.side); }

  // 詰み判定（手番側が詰んでいるか）
  function isCheckmate(st) { return inCheck(st, st.side) && legalMoves(st).length === 0; }

  // 千日手判定用の簡易キー
  function positionKey(st) {
    return toSfen(st).split(' ').slice(0, 3).join(' ');
  }

  // 指し手の日本語表記（例：▲７六歩、△同角成、▲５二金打）
  const ZEN = ['１', '２', '３', '４', '５', '６', '７', '８', '９'];
  function squareName(r, c) { return ZEN[8 - c] + '一二三四五六七八九'[r]; }

  function moveText(st, mv) {
    const side = st.side;
    const mark = side === SENTE ? '▲' : '△';
    if (mv.drop) return mark + squareName(mv.to[0], mv.to[1]) + pieceName(mv.drop, side) + '打';
    const p = st.board[mv.from[0]][mv.from[1]];
    const same = (mv.to[0] === mv.from[0] && mv.to[1] === mv.from[1]);
    let s = mark + squareName(mv.to[0], mv.to[1]) + pieceName(p.t, side);
    if (mv.promote) s += '成';
    return s;
  }

  // 駒を取った直後の「同〜」用：同じマスに戻る手かどうかは呼び出し側で判断
  function moveTextRelative(st, mv, prevTo) {
    if (prevTo && mv.to[0] === prevTo[0] && mv.to[1] === prevTo[1] && !mv.drop) {
      const side = st.side;
      const mark = side === SENTE ? '▲' : '△';
      const p = st.board[mv.from[0]][mv.from[1]];
      let s = mark + '同　' + pieceName(p.t, side);
      if (mv.promote) s += '成';
      return s;
    }
    return moveText(st, mv);
  }

  global.ShogiEngine = {
    SENTE: SENTE, GOTE: GOTE, BASE_TYPES: BASE_TYPES, PROMOTABLE: PROMOTABLE, VALUES: VALUES,
    KANJI: KANJI, KANJI_PROMOTED: KANJI_PROMOTED, ZEN: ZEN,
    baseType: baseType, isPromoted: isPromoted, pieceName: pieceName,
    emptyHand: emptyHand, newGame: newGame, fromSfen: fromSfen, toSfen: toSfen, cloneState: cloneState,
    attacksFrom: attacksFrom, isAttacked: isAttacked, findKing: findKing, inCheck: inCheck,
    canPromote: canPromote, mustPromote: mustPromote, pseudoMoves: pseudoMoves, applyMove: applyMove,
    legalMoves: legalMoves, isCheckAfter: isCheckAfter, isCheckmate: isCheckmate, positionKey: positionKey,
    squareName: squareName, moveText: moveText, moveTextRelative: moveTextRelative, sameMove: sameMove
  };
})(typeof window !== 'undefined' ? window : globalThis);
