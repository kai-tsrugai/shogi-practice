/* 将棋れんしゅう アプリ本体（画面切替・対局・詰将棋・駒の動き方） */
(function (global) {
  'use strict';
  const E = global.ShogiEngine;
  const AI = global.ShogiAI;
  const SFX = global.SFX;
  const PROBLEMS = global.TsumeProblems || [];
  const $ = function (id) { return document.getElementById(id); };

  const STORAGE_KEY = 'shogi-practice-v1';

  // ── 保存データ ──
  let save = { sound: true, autoHint: false, solved: [], level: 'easy' };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) save = Object.assign(save, JSON.parse(raw));
  } catch (e) { /* 保存が使えなくても動作は続ける */ }
  function persist() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); } catch (e) {} }
  SFX.enabled = save.sound !== false;

  // ── トースト ──
  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  // ── 画面切替 ──
  let currentScreen = 'menu';
  function showScreen(name) {
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.remove('active'); });
    $('screen-' + name).classList.add('active');
    currentScreen = name;
    global.scrollTo(0, 0);
  }

  // ════════════════════════════════════════════
  //  対局モード
  // ════════════════════════════════════════════
  const G = {
    state: null,
    history: [],        // {state, lastMove} の積み重ね（待った用）
    lastMove: null,
    selected: null,     // {type:'board', r, c} | {type:'hand', piece}
    targets: [],        // 選択中の駒の合法手
    thinking: false,
    over: false,
    aiTimer: null,
    hintMove: null,
    level: save.level || 'easy',
    posCount: {},
    moveCount: 0
  };

  const LEVEL_NAME = { easy: '入門', normal: '初級', hard: '中級' };

  const boardGame = new global.BoardView({
    container: $('board-game'),
    onSelect: function (r, c) { onGameSquare(r, c); }
  });

  function newGame() {
    clearTimeout(G.aiTimer);
    G.state = E.newGame();
    G.history = [];
    G.lastMove = null;
    G.selected = null;
    G.targets = [];
    G.thinking = false;
    G.over = false;
    G.hintMove = null;
    G.moveCount = 0;
    G.posCount = {};
    G.posCount[E.positionKey(G.state)] = 1;
    boardGame.state = G.state;
    boardGame.interactive = true;
    boardGame.lastMove = null;
    boardGame.selected = null;
    boardGame.legalTargets = [];
    boardGame.checkSquare = null;
    boardGame.hintMove = null;
    $('game-result').classList.remove('open');
    $('gote-name').textContent = 'コンピュータ（' + LEVEL_NAME[G.level] + '）';
    refreshGame();
  }

  function refreshGame() {
    boardGame.state = G.state;
    boardGame.lastMove = G.lastMove;
    boardGame.selected = G.selected && G.selected.type === 'board' ? [G.selected.r, G.selected.c] : null;
    boardGame.legalTargets = G.targets.map(function (m) { return { r: m.to[0], c: m.to[1], promote: !!m.promote }; });
    boardGame.hintMove = G.hintMove;
    boardGame.checkSquare = null;
    if (!G.over && E.inCheck(G.state, G.state.side)) {
      const k = E.findKing(G.state.board, G.state.side);
      boardGame.checkSquare = k;
    }
    boardGame.render();
    renderHands();
    updateGameStatus();
  }

  function renderHands() {
    // 先手（あなた）の持ち駒：下側。クリックで選択できる。
    const hs = $('hand-sente'), hg = $('hand-gote');
    hs.innerHTML = ''; hg.innerHTML = '';
    const order = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
    const myHand = G.state.hands[String(E.SENTE)];
    order.forEach(function (t) {
      if (!myHand[t]) return;
      const el = document.createElement('span');
      el.className = 'cap-piece' + (G.selected && G.selected.type === 'hand' && G.selected.piece === t ? ' selected' : '');
      el.innerHTML = E.KANJI[t] + (myHand[t] > 1 ? '<small>×' + myHand[t] + '</small>' : '');
      el.dataset.piece = t;
      if (!G.over && !G.thinking && G.state.side === E.SENTE) {
        el.classList.add('clickable');
        el.addEventListener('click', function () { onHandPiece(t); });
      }
      hs.appendChild(el);
    });
    if (!hs.children.length) hs.innerHTML = '<span style="color:#8f7d65;font-size:12px">持ち駒なし</span>';
    const opHand = G.state.hands[String(E.GOTE)];
    order.forEach(function (t) {
      if (!opHand[t]) return;
      const el = document.createElement('span');
      el.className = 'cap-piece';
      el.innerHTML = E.KANJI[t] + (opHand[t] > 1 ? '<small>×' + opHand[t] + '</small>' : '');
      hg.appendChild(el);
    });
    if (!hg.children.length) hg.innerHTML = '<span style="color:#8f7d65;font-size:12px">持ち駒なし</span>';
  }

  function updateGameStatus() {
    const el = $('game-status');
    el.classList.remove('check-text');
    if (G.over) { el.textContent = '対局おわり'; return; }
    const myTurn = G.state.side === E.SENTE;
    if (G.thinking) { el.textContent = 'コンピュータが考え中…'; return; }
    let text = myTurn ? 'あなたの番です' : 'コンピュータの番です';
    if (E.inCheck(G.state, G.state.side)) {
      text = myTurn ? '王手！ 玉を守ってね' : '王手！';
      el.classList.add('check-text');
    }
    el.textContent = text;
  }

  // 選択した駒の合法手を抽出
  function movesFromSelection() {
    if (!G.selected) return [];
    const all = E.legalMoves(G.state);
    if (G.selected.type === 'hand') {
      return all.filter(function (m) { return m.drop === G.selected.piece; });
    }
    return all.filter(function (m) { return m.from && m.from[0] === G.selected.r && m.from[1] === G.selected.c; });
  }

  function selectBoard(r, c) {
    G.selected = { type: 'board', r: r, c: c };
    G.targets = movesFromSelection();
    G.hintMove = null;
  }
  function selectHand(piece) {
    G.selected = { type: 'hand', piece: piece };
    G.targets = movesFromSelection();
    G.hintMove = null;
  }
  function clearSelection() { G.selected = null; G.targets = []; }

  // 盤上のマスがクリックされた
  function onGameSquare(r, c) {
    if (G.over || G.thinking || G.state.side !== E.SENTE) return;
    const p = G.state.board[r][c];
    // 選択中の駒の移動先候補か？
    if (G.selected) {
      const cands = G.targets.filter(function (m) { return m.to[0] === r && m.to[1] === c; });
      if (cands.length > 0) {
        if (cands.length > 1) {
          // 成る／成らないの選択
          openPromoteModal(cands);
        } else {
          doPlayerMove(cands[0]);
        }
        return;
      }
    }
    // 自分の駒をクリック → 選択
    if (p && p.s === E.SENTE) {
      if (G.selected && G.selected.type === 'board' && G.selected.r === r && G.selected.c === c) {
        clearSelection();
      } else {
        selectBoard(r, c);
        SFX.pop();
      }
      refreshGame();
      return;
    }
    // それ以外 → 選択解除
    if (G.selected) { clearSelection(); refreshGame(); }
  }

  function onHandPiece(t) {
    if (G.over || G.thinking || G.state.side !== E.SENTE) return;
    if (G.selected && G.selected.type === 'hand' && G.selected.piece === t) {
      clearSelection();
    } else {
      selectHand(t);
      SFX.pop();
    }
    refreshGame();
  }

  // 成り選択モーダル
  let pendingCands = null;
  function openPromoteModal(cands) {
    pendingCands = cands;
    const prom = cands.filter(function (m) { return m.promote; })[0];
    const non = cands.filter(function (m) { return !m.promote; })[0];
    const p = G.state.board[prom.from[0]][prom.from[1]];
    const before = E.pieceName(p.t, p.s);
    const after = E.pieceName('+' + E.baseType(p.t), p.s);
    $('promote-desc').textContent = '「' + before + '」を「' + after + '」にパワーアップできます。成りますか？（成ると後ろに戻れなくなります）';
    $('promote-yes').textContent = after + 'に成る！';
    $('promote-no').textContent = before + 'のまま';
    $('modal-promote').classList.add('open');
    SFX.pop();
  }
  $('promote-yes').addEventListener('click', function () {
    $('modal-promote').classList.remove('open');
    if (!pendingCands) return;
    const m = pendingCands.filter(function (x) { return x.promote; })[0];
    pendingCands = null;
    doPlayerMove(m);
  });
  $('promote-no').addEventListener('click', function () {
    $('modal-promote').classList.remove('open');
    if (!pendingCands) return;
    const m = pendingCands.filter(function (x) { return !x.promote; })[0];
    pendingCands = null;
    doPlayerMove(m);
  });
  $('promote-cancel').addEventListener('click', function () {
    $('modal-promote').classList.remove('open');
    pendingCands = null;
  });

  function doPlayerMove(mv) {
    const prev = G.state;
    const wasCapture = !!(mv.from && prev.board[mv.to[0]][mv.to[1]]);
    const next = E.applyMove(prev, mv);
    G.history.push({ state: prev, lastMove: G.lastMove });
    G.state = next;
    G.lastMove = { from: mv.from ? mv.from.slice() : null, to: mv.to.slice() };
    G.moveCount++;
    clearSelection();
    G.hintMove = null;
    // 効果音
    if (E.inCheck(next, E.GOTE)) { SFX.capture(); setTimeout(function () { SFX.check(); }, 90); }
    else if (wasCapture) SFX.capture();
    else SFX.move();
    // 千日手チェック
    const key = E.positionKey(next);
    G.posCount[key] = (G.posCount[key] || 0) + 1;
    refreshGame();
    if (checkGameEnd()) return;
    if (G.posCount[key] >= 4) { endGame('draw', '千日手（同じ局面が4回くり返された）で引き分けです。'); return; }
    // コンピュータの番
    G.thinking = true;
    updateGameStatus();
    G.aiTimer = setTimeout(aiTurn, 420);
  }

  function aiTurn() {
    if (G.over) return;
    if (G.state.side !== E.GOTE) { G.thinking = false; return; }
    let mv = null;
    try { mv = AI.chooseMove(G.state, G.level); } catch (e) { mv = null; }
    G.thinking = false;
    if (!mv) {
      // コンピュータが指せない＝あなたの勝ち
      checkGameEnd();
      return;
    }
    const prev = G.state;
    const wasCapture = !!(mv.from && prev.board[mv.to[0]][mv.to[1]]);
    const next = E.applyMove(prev, mv);
    G.history.push({ state: prev, lastMove: G.lastMove });
    G.state = next;
    G.lastMove = { from: mv.from ? mv.from.slice() : null, to: mv.to.slice() };
    G.moveCount++;
    if (E.inCheck(next, E.SENTE)) { SFX.capture(); setTimeout(function () { SFX.check(); }, 90); }
    else if (wasCapture) SFX.capture();
    else SFX.move();
    const key = E.positionKey(next);
    G.posCount[key] = (G.posCount[key] || 0) + 1;
    refreshGame();
    if (checkGameEnd()) return;
    if (G.posCount[key] >= 4) { endGame('draw', '千日手（同じ局面が4回くり返された）で引き分けです。'); return; }
    // 自動ヒント
    if (save.autoHint && !G.over) showAutoHint();
  }

  // 自動ヒント：動かせる駒をうっすら光らせる
  function showAutoHint() {
    // ヒント用に合法手から1つ選ぶ（AI.suggestは重いので、動かせる駒を光らせるだけ）
    const moves = E.legalMoves(G.state).filter(function (m) { return m.from; });
    if (!moves.length) return;
    const pick = moves[Math.floor(Math.random() * moves.length)];
    G.hintMove = { from: pick.from, to: pick.to };
    boardGame.hintMove = G.hintMove;
    boardGame.render();
  }

  // 対局終了チェック（手番側が詰んでいるか）
  function checkGameEnd() {
    const st = G.state;
    if (E.isCheckmate(st)) {
      if (st.side === E.GOTE) endGame('win', 'あなたの勝ち！ 玉を詰ませたね。お見事！');
      else endGame('lose', 'コンピュータの勝ち… つぎはもっと上手に指せるよ！');
      return true;
    }
    // 詰みではないが指せる手がない（通常は起きないが念のため）
    if (E.legalMoves(st).length === 0) {
      if (st.side === E.GOTE) endGame('win', 'あなたの勝ち！ 相手が指せる手がなくなりました。');
      else endGame('lose', 'あなたは指せる手がありませんでした…');
      return true;
    }
    return false;
  }

  function endGame(kind, desc) {
    G.over = true;
    G.thinking = false;
    clearTimeout(G.aiTimer);
    const emoji = $('result-emoji'), title = $('result-title'), d = $('result-desc');
    if (kind === 'win') { emoji.textContent = '🎉'; title.textContent = 'あなたの勝ち！'; SFX.win(); }
    else if (kind === 'lose') { emoji.textContent = '😢'; title.textContent = 'あなたの負け'; SFX.lose(); }
    else if (kind === 'resign') { emoji.textContent = '🏳️'; title.textContent = '投了しました'; SFX.lose(); }
    else { emoji.textContent = '🤝'; title.textContent = '引き分け'; SFX.pop(); }
    d.textContent = desc || '';
    $('result-again').textContent = 'もう一局';
    $('game-result').classList.add('open');
    refreshGame();
  }

  // ヒント（💡）：コンピュータがおすすめの一手を計算して光らせる
  function gameHint() {
    if (G.over || G.thinking || G.state.side !== E.SENTE) return;
    let mv = null;
    try { mv = AI.suggest(G.state); } catch (e) { mv = null; }
    if (!mv) return;
    G.hintMove = { from: mv.from ? mv.from.slice() : null, to: mv.to.slice() };
    clearSelection();
    boardGame.hintMove = G.hintMove;
    refreshGame();
    toast('青く光っているマスがおすすめの一手だよ');
    SFX.pop();
  }

  // 待った
  function gameUndo() {
    if (G.over) { return; }
    clearTimeout(G.aiTimer);
    if (G.thinking) {
      // コンピュータの思考中に押した場合：AIの手番はまだ指していないので何もしない
      G.thinking = false;
      updateGameStatus();
      return;
    }
    if (!G.history.length) { toast('これ以上もどれないよ'); return; }
    // 自分の番に戻るまで戻す
    while (G.history.length) {
      const h = G.history.pop();
      G.state = h.state;
      G.lastMove = h.lastMove;
      if (G.state.side === E.SENTE) break;
    }
    G.posCount = {};
    G.posCount[E.positionKey(G.state)] = 1;
    clearSelection();
    G.hintMove = null;
    boardGame.hintMove = null;
    $('game-result').classList.remove('open');
    G.over = false;
    SFX.pop();
    refreshGame();
  }

  function gameResign() {
    if (G.over) return;
    endGame('resign', 'ここまで。つぎはもっと上手に指せるよ！');
  }

  $('menu-game').addEventListener('click', function () {
    SFX.pop();
    $('modal-diff').classList.add('open');
  });
  document.querySelectorAll('.diff-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      G.level = btn.dataset.level;
      save.level = G.level; persist();
      $('modal-diff').classList.remove('open');
      showScreen('game');
      SFX.pop();
      newGame();
    });
  });
  $('modal-diff').addEventListener('click', function (ev) { if (ev.target === $('modal-diff')) $('modal-diff').classList.remove('open'); });
  $('game-back').addEventListener('click', function () { clearTimeout(G.aiTimer); G.over = true; showScreen('menu'); });
  $('btn-hint').addEventListener('click', gameHint);
  $('btn-undo').addEventListener('click', gameUndo);
  $('btn-resign').addEventListener('click', gameResign);
  $('btn-newgame').addEventListener('click', function () { newGame(); SFX.pop(); });
  $('result-again').addEventListener('click', function () { newGame(); SFX.pop(); });
  $('result-menu').addEventListener('click', function () { showScreen('menu'); });
  $('game-guide').addEventListener('click', function () { openGuide('game'); });

  // ════════════════════════════════════════════
  //  詰将棋モード
  // ════════════════════════════════════════════
  const T = {
    index: 0,
    state: null,
    selected: null,
    targets: [],
    locked: false,
    hintShown: false,
    solved: Array.isArray(save.solved) ? save.solved.slice() : []
  };

  const boardTsume = new global.BoardView({
    container: $('board-tsume'),
    onSelect: function (r, c) { onTsumeSquare(r, c); }
  });

  function levelName(l) { return l === 1 ? 'レベル1（やさしい）' : l === 2 ? 'レベル2（ふつう）' : 'レベル3（むずかしい）'; }

  function loadPuzzle(idx) {
    T.index = (idx + PROBLEMS.length) % PROBLEMS.length;
    const p = PROBLEMS[T.index];
    T.state = E.fromSfen(p.sfen);
    T.selected = null;
    T.targets = [];
    T.locked = false;
    T.hintShown = false;
    boardTsume.state = T.state;
    boardTsume.interactive = true;
    boardTsume.lastMove = null;
    boardTsume.selected = null;
    boardTsume.legalTargets = [];
    boardTsume.checkSquare = null;
    boardTsume.hintMove = null;
    $('tsume-result').classList.remove('open');
    $('tsume-level').textContent = levelName(p.level);
    $('tsume-count').textContent = 'もんだい ' + (T.index + 1) + ' / ' + PROBLEMS.length;
    $('tsume-title').textContent = p.title;
    $('tsume-hint').textContent = '💡 ' + p.hint;
    $('tsume-feedback').textContent = '王手をかけて、玉を詰まらせよう！';
    $('tsume-feedback').className = 'puzzle-feedback';
    refreshTsume();
    renderDots();
  }

  function refreshTsume() {
    boardTsume.state = T.state;
    boardTsume.selected = T.selected && T.selected.type === 'board' ? [T.selected.r, T.selected.c] : null;
    boardTsume.legalTargets = T.targets.map(function (m) { return { r: m.to[0], c: m.to[1], promote: !!m.promote }; });
    boardTsume.render();
    // 持ち駒表示
    const hs = $('tsume-hand-sente'), hg = $('tsume-hand-gote');
    hs.innerHTML = ''; hg.innerHTML = '';
    const order = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];
    const myHand = T.state.hands[String(E.SENTE)];
    order.forEach(function (t) {
      if (!myHand[t]) return;
      const el = document.createElement('span');
      el.className = 'cap-piece' + (T.selected && T.selected.type === 'hand' && T.selected.piece === t ? ' selected' : '');
      el.innerHTML = E.KANJI[t] + (myHand[t] > 1 ? '<small>×' + myHand[t] + '</small>' : '');
      if (!T.locked) {
        el.classList.add('clickable');
        el.addEventListener('click', function () { onTsumeHand(t); });
      }
      hs.appendChild(el);
    });
    if (!hs.children.length) hs.innerHTML = '<span style="color:#8f7d65;font-size:12px">持ち駒なし</span>';
    if (!hg.children.length) hg.innerHTML = '<span style="color:#8f7d65;font-size:12px">持ち駒なし</span>';
  }

  function renderDots() {
    const d = $('tsume-dots');
    d.innerHTML = '';
    PROBLEMS.forEach(function (p, i) {
      const el = document.createElement('i');
      if (T.solved.indexOf(p.id) >= 0) el.className = 'done';
      if (i === T.index) el.className += ' current';
      d.appendChild(el);
    });
  }

  function tsumeSelect(r, c) {
    T.selected = { type: 'board', r: r, c: c };
    T.targets = E.legalMoves(T.state).filter(function (m) { return m.from && m.from[0] === r && m.from[1] === c; });
    boardTsume.hintMove = null;
  }

  function onTsumeSquare(r, c) {
    if (T.locked) return;
    if (T.state.side !== E.SENTE) return;
    const p = T.state.board[r][c];
    if (T.selected) {
      const cands = T.targets.filter(function (m) { return m.to[0] === r && m.to[1] === c; });
      if (cands.length > 0) {
        // 詰将棋では成れる場合は自動で成る手を優先（成らない手も試せるが、まず成る）
        if (cands.length > 1) {
          const prom = cands.filter(function (m) { return m.promote; })[0];
          const non = cands.filter(function (m) { return !m.promote; })[0];
          // 両方試して詰む方を選ぶ
          const nsP = E.applyMove(T.state, prom), nsN = E.applyMove(T.state, non);
          const mateP = E.inCheck(nsP, E.GOTE) && E.legalMoves(nsP).length === 0;
          const mateN = E.inCheck(nsN, E.GOTE) && E.legalMoves(nsN).length === 0;
          if (mateP && !mateN) { tryTsumeMove(prom); return; }
          if (mateN && !mateP) { tryTsumeMove(non); return; }
          // どちらも詰まない → 成る方を試す
          tryTsumeMove(prom);
          return;
        }
        tryTsumeMove(cands[0]);
        return;
      }
    }
    if (p && p.s === E.SENTE) {
      if (T.selected && T.selected.type === 'board' && T.selected.r === r && T.selected.c === c) T.selected = null;
      else { tsumeSelect(r, c); SFX.pop(); }
      refreshTsume();
      return;
    }
    if (T.selected) { T.selected = null; T.targets = []; refreshTsume(); }
  }

  function onTsumeHand(t) {
    if (T.locked) return;
    if (T.selected && T.selected.type === 'hand' && T.selected.piece === t) {
      T.selected = null; T.targets = [];
    } else {
      T.selected = { type: 'hand', piece: t };
      T.targets = E.legalMoves(T.state).filter(function (m) { return m.drop === t; });
      SFX.pop();
    }
    refreshTsume();
  }

  function tryTsumeMove(mv) {
    const p = PROBLEMS[T.index];
    const prev = T.state;
    const next = E.applyMove(prev, mv);
    const gaveCheck = E.inCheck(next, E.GOTE);
    const isMate = gaveCheck && E.legalMoves(next).length === 0;
    T.selected = null; T.targets = [];
    T.state = next;
    boardTsume.lastMove = { from: mv.from ? mv.from.slice() : null, to: mv.to.slice() };
    refreshTsume();
    const fb = $('tsume-feedback');
    if (isMate) {
      T.locked = true;
      const wasCapture = !!(mv.from && prev.board[mv.to[0]][mv.to[1]]);
      if (wasCapture) SFX.capture(); else SFX.move();
      setTimeout(function () { SFX.check(); }, 80);
      setTimeout(function () { SFX.win(); }, 380);
      fb.textContent = '⭕ せいかい！ ' + p.answer + ' で詰み！';
      fb.className = 'puzzle-feedback ok';
      if (T.solved.indexOf(p.id) < 0) { T.solved.push(p.id); save.solved = T.solved.slice(); persist(); }
      renderDots();
      const allDone = T.solved.length >= PROBLEMS.length;
      $('tsume-result-emoji').textContent = allDone ? '🏆' : '🎉';
      $('tsume-result-title').textContent = 'せいかい！';
      $('tsume-result-desc').textContent = allDone
        ? 'ぜんぶの問題をクリアしたね！ おめでとう！ すごい！'
        : p.answer + ' で玉を詰ませたよ。' + (T.solved.length >= 3 ? ' クリア ' + T.solved.length + ' / ' + PROBLEMS.length : '');
      $('tsume-next').textContent = 'つぎのもんだい →';
      setTimeout(function () { $('tsume-result').classList.add('open'); }, 650);
    } else {
      // まちがい：少し見せてから元に戻す
      T.locked = true;
      if (gaveCheck) {
        fb.textContent = 'おしい！ 王手だけど、玉が逃げられるよ。もういちど考えてみよう。';
        SFX.correct();
      } else {
        fb.textContent = '王手になっていないよ。玉に王手をかける手をさがそう。';
        SFX.wrong();
      }
      fb.className = 'puzzle-feedback ng';
      setTimeout(function () {
        if (T.locked && T.state === next) {
          T.state = prev;
          boardTsume.lastMove = null;
          T.locked = false;
          refreshTsume();
        }
      }, 1300);
    }
  }

  function tsumeHint() {
    if (T.locked) return;
    const p = PROBLEMS[T.index];
    const st = T.state;
    // 正解手を計算して、動かす駒だけ光らせる
    let mates = E.legalMoves(st).filter(function (m) {
      const ns = E.applyMove(st, m);
      return E.inCheck(ns, E.GOTE) && E.legalMoves(ns).length === 0;
    });
    if (mates.length) {
      const m = mates[0];
      if (m.from) boardTsume.hintMove = { from: m.from.slice(), to: null };
      else boardTsume.hintMove = { from: null, to: m.to.slice() };
      boardTsume.render();
    }
    $('tsume-hint').textContent = '💡 ' + p.hint;
    toast('青く光っている駒に注目！');
    SFX.pop();
  }

  $('menu-tsume').addEventListener('click', function () {
    SFX.pop();
    showScreen('tsume');
    // 最初の未クリア問題から
    let start = 0;
    for (let i = 0; i < PROBLEMS.length; i++) { if (T.solved.indexOf(PROBLEMS[i].id) < 0) { start = i; break; } }
    loadPuzzle(start);
  });
  $('tsume-back').addEventListener('click', function () { showScreen('menu'); });
  $('tsume-btn-hint').addEventListener('click', tsumeHint);
  $('tsume-btn-prev').addEventListener('click', function () { SFX.pop(); loadPuzzle(T.index - 1); });
  $('tsume-btn-next').addEventListener('click', function () { SFX.pop(); loadPuzzle(T.index + 1); });
  $('tsume-btn-reset').addEventListener('click', function () { SFX.pop(); loadPuzzle(T.index); });
  $('tsume-next').addEventListener('click', function () { SFX.pop(); loadPuzzle(T.index + 1); });
  $('tsume-retry').addEventListener('click', function () { $('tsume-result').classList.remove('open'); loadPuzzle(T.index); });
  $('tsume-guide').addEventListener('click', function () { openGuide('tsume'); });

  // ════════════════════════════════════════════
  //  駒の動き方（図鑑）
  // ════════════════════════════════════════════
  const GUIDE = [
    { key: 'K', name: '王将・玉将', desc: 'まわりの8マスに1マスだけ動ける。いちばん大切な駒。取られたら負けだよ。', steps: [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]], slide: [] },
    { key: 'R', name: '飛車', desc: 'たて・よこに何マスでも動ける。飛車を成らせた「龍王（龍）」は、さらに斜め1マスにも動ける。', steps: [], slide: [[-1,0],[1,0],[0,-1],[0,1]] },
    { key: 'B', name: '角行', desc: 'ななめに何マスでも動ける。角を成らせた「龍馬（馬）」は、さらにたて・よこ1マスにも動ける。', steps: [], slide: [[-1,-1],[-1,1],[1,-1],[1,1]] },
    { key: 'G', name: '金将', desc: '前・ななめ前・よこ・うしろに1マス動ける。ななめうしろだけ動けない。', steps: [[-1,0],[-1,-1],[-1,1],[0,-1],[0,1],[1,0]], slide: [] },
    { key: 'S', name: '銀将', desc: '前・ななめ前・ななめうしろに1マス動ける。成ると金と同じ動きになる（成銀）。', steps: [[-1,0],[-1,-1],[-1,1],[1,-1],[1,1]], slide: [] },
    { key: 'N', name: '桂馬', desc: '前の2マス先の左右にジャンプする。ほかの駒を飛びこえられる。成ると金と同じ動きになる（成桂）。', steps: [[-2,-1],[-2,1]], slide: [] },
    { key: 'L', name: '香車', desc: '前になら何マスでも動ける。うしろには動けない。成ると金と同じ動きになる（成香）。', steps: [], slide: [[-1,0]] },
    { key: 'P', name: '歩兵', desc: '前に1マスだけ動ける。成ると金と同じ動きになる（と金）。', steps: [[-1,0]], slide: [] }
  ];
  let guideReturn = 'menu';
  let guideIdx = 0;

  function openGuide(from) { guideReturn = from || 'menu'; showScreen('guide'); renderGuide(); }

  function renderGuide() {
    const grid = $('guide-grid');
    grid.innerHTML = '';
    GUIDE.forEach(function (g, i) {
      const el = document.createElement('div');
      el.className = 'guide-item';
      el.innerHTML = '<div class="gp">' + g.name.charAt(0) + '</div><small>' + g.name + '</small>';
      el.addEventListener('click', function () { guideIdx = i; SFX.pop(); renderGuide(); });
      grid.appendChild(el);
    });
    const g = GUIDE[guideIdx];
    // 5x5のミニ盤：自分の駒を(3,2)に置き、動けるマスに印
    const size = 5, pr = 3, pc = 2;
    const reach = {};
    g.steps.forEach(function (d) { const r = pr + d[0], c = pc + d[1]; if (r >= 0 && r < size && c >= 0 && c < size) reach[r + ',' + c] = true; });
    g.slide.forEach(function (d) {
      let r = pr + d[0], c = pc + d[1];
      while (r >= 0 && r < size && c >= 0 && c < size) { reach[r + ',' + c] = true; r += d[0]; c += d[1]; }
    });
    let html = '<div class="mini-board">';
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (r === pr && c === pc) html += '<div class="me">' + g.name.charAt(0) + '</div>';
      else if (reach[r + ',' + c]) html += '<div class="dot"></div>';
      else html += '<div></div>';
    }
    html += '</div>';
    $('guide-detail').innerHTML = '<h4>' + g.name + '</h4>' + html + '<p>' + g.desc + '</p><p style="color:#ffd43b">● のマスに動けるよ（上に進む向き）</p>';
  }

  $('menu-guide').addEventListener('click', function () { SFX.pop(); openGuide('menu'); });
  $('guide-back').addEventListener('click', function () { SFX.pop(); showScreen(guideReturn === 'game' ? 'game' : guideReturn === 'tsume' ? 'tsume' : 'menu'); });

  // ════════════════════════════════════════════
  //  設定
  // ════════════════════════════════════════════
  $('btn-settings').addEventListener('click', function () {
    $('set-sound').checked = save.sound !== false;
    $('set-autohint').checked = !!save.autoHint;
    $('modal-settings').classList.add('open');
  });
  $('set-sound').addEventListener('change', function () { save.sound = this.checked; SFX.enabled = this.checked; persist(); if (this.checked) SFX.pop(); });
  $('set-autohint').addEventListener('change', function () { save.autoHint = this.checked; persist(); if (this.checked) toast('対局中にヒントが自動で出るよ'); });
  $('settings-close').addEventListener('click', function () { $('modal-settings').classList.remove('open'); });
  $('modal-settings').addEventListener('click', function (ev) { if (ev.target === $('modal-settings')) $('modal-settings').classList.remove('open'); });

  // テスト用に公開
  global.__shogiApp = { G: G, T: T, boardGame: boardGame, boardTsume: boardTsume, newGame: newGame, doPlayerMove: doPlayerMove, loadPuzzle: loadPuzzle, tryTsumeMove: tryTsumeMove, showScreen: showScreen, refreshGame: refreshGame, endGame: endGame };
})(typeof window !== 'undefined' ? window : globalThis);
