/* 将棋れんしゅう コンピュータの思考ルーチン */
(function (global) {
  'use strict';
  const E = global.ShogiEngine;
  const MATE = 100000;

  function pieceValue(t) { return E.VALUES[t] || 0; }

  // side から見た局面評価（駒の価値＋少しの位置ボーナス）
  function evaluate(st, side) {
    let score = 0;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const p = st.board[r][c];
      if (!p) continue;
      let v = pieceValue(p.t);
      // 前に進んでいる駒を少し高く評価
      const advance = p.s === E.SENTE ? (6 - r) : (r - 2);
      v += advance * 2;
      score += (p.s === side ? v : -v);
    }
    const myHand = st.hands[String(side)], opHand = st.hands[String(-side)];
    for (const k in myHand) if (k !== 'K') score += myHand[k] * pieceValue(k);
    for (const k in opHand) if (k !== 'K') score -= opHand[k] * pieceValue(k);
    return score;
  }

  function orderMoves(st, moves) {
    const scored = moves.map(function (m) {
      let s = 0;
      if (m.drop) { s = pieceValue(m.drop) * 0.1; }
      else {
        const target = st.board[m.to[0]][m.to[1]];
        if (target) s = pieceValue(target.t) * 10 - pieceValue(m.piece);
        if (m.promote) s += 300;
      }
      return { m: m, s: s };
    });
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.map(function (x) { return x.m; });
  }

  let deadline = 0;

  function negamax(st, depth, alpha, beta, ply) {
    if (Date.now() > deadline) return evaluate(st, st.side);
    const moves = E.legalMoves(st);
    if (moves.length === 0) {
      // 手番側が指せない＝負け（詰み）
      return -MATE + ply;
    }
    if (depth <= 0) return evaluate(st, st.side);
    const ordered = orderMoves(st, moves);
    let best = -Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const ns = E.applyMove(st, ordered[i]);
      const v = -negamax(ns, depth - 1, -beta, -alpha, ply + 1);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  // 入門：ランダム寄り。ときどき駒を取る。
  function chooseEasy(st) {
    const moves = E.legalMoves(st);
    if (!moves.length) return null;
    // 相手の駒を取る手を探す
    const captures = moves.filter(function (m) { return m.from && st.board[m.to[0]][m.to[1]]; });
    if (captures.length && Math.random() < 0.45) {
      captures.sort(function (a, b) { return pieceValue(st.board[b.to[0]][b.to[1]].t) - pieceValue(st.board[a.to[0]][a.to[1]].t); });
      return captures[0];
    }
    // たまに王手をかける
    if (Math.random() < 0.15) {
      for (const m of moves) {
        const ns = E.applyMove(st, m);
        if (E.inCheck(ns, ns.side)) return m;
      }
    }
    return pickRandom(moves);
  }

  // 初級：2手読み（相手の一番良い応手を考える）
  function chooseNormal(st) {
    const moves = E.legalMoves(st);
    if (!moves.length) return null;
    const ordered = orderMoves(st, moves);
    let best = -Infinity, bestMoves = [];
    for (const m of ordered) {
      const ns = E.applyMove(st, m);
      let v;
      if (E.legalMoves(ns).length === 0) v = MATE - 1;
      else v = -negamax(ns, 1, -Infinity, Infinity, 1) + (Math.random() * 16 - 8);
      if (v > best + 0.01) { best = v; bestMoves = [m]; }
      else if (Math.abs(v - best) <= 0.01) bestMoves.push(m);
    }
    return pickRandom(bestMoves);
  }

  // 中級：3手読み（時間制限つき）
  function chooseHard(st) {
    const moves = E.legalMoves(st);
    if (!moves.length) return null;
    const ordered = orderMoves(st, moves);
    deadline = Date.now() + 2200;
    let best = -Infinity, bestMoves = [];
    for (const m of ordered) {
      const ns = E.applyMove(st, m);
      let v;
      if (E.legalMoves(ns).length === 0) v = MATE - 1;
      else v = -negamax(ns, 2, -Infinity, Infinity, 1) + (Math.random() * 6 - 3);
      if (v > best + 0.01) { best = v; bestMoves = [m]; }
      else if (Math.abs(v - best) <= 0.01) bestMoves.push(m);
      if (Date.now() > deadline) break;
    }
    return pickRandom(bestMoves);
  }

  function chooseMove(st, level) {
    if (level === 'easy') return chooseEasy(st);
    if (level === 'normal') return chooseNormal(st);
    return chooseHard(st);
  }

  // ヒント用：プレイヤー（st.side）にとっての良い手を1つ返す
  function suggest(st) {
    const moves = E.legalMoves(st);
    if (!moves.length) return null;
    const ordered = orderMoves(st, moves);
    let best = -Infinity, bestMove = ordered[0];
    for (const m of ordered) {
      const ns = E.applyMove(st, m);
      let v;
      if (E.legalMoves(ns).length === 0) v = MATE - 1;
      else v = -negamax(ns, 1, -Infinity, Infinity, 1);
      if (v > best) { best = v; bestMove = m; }
    }
    return bestMove;
  }

  global.ShogiAI = { chooseMove: chooseMove, suggest: suggest, evaluate: evaluate };
})(typeof window !== 'undefined' ? window : globalThis);
