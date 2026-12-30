/* 将棋れんしゅう サウンドエフェクト（WebAudioで合成。音声ファイル不要） */
(function (global) {
  'use strict';
  const SFX = { ctx: null, enabled: true };

  function ctx() {
    if (!SFX.enabled) return null;
    try {
      if (!SFX.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        SFX.ctx = new AC();
      }
      if (SFX.ctx.state === 'suspended') SFX.ctx.resume();
      return SFX.ctx;
    } catch (e) { return null; }
  }

  // 木の駒を盤に置く音「パチッ」
  SFX.move = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    const len = Math.floor(c.sampleRate * 0.045);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const k = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 5);
    }
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 1.4;
    const g = c.createGain(); g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(bp); bp.connect(g); g.connect(c.destination); src.start(t);

    const o = c.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(820, t); o.frequency.exponentialRampToValueAtTime(320, t + 0.04);
    const g2 = c.createGain(); g2.gain.setValueAtTime(0.35, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g2); g2.connect(c.destination); o.start(t); o.stop(t + 0.07);
  };

  // 駒を取る音「バシッ」
  SFX.capture = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    const len = Math.floor(c.sampleRate * 0.09);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const k = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - k, 3);
    }
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.8;
    const g = c.createGain(); g.gain.setValueAtTime(1.0, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(bp); bp.connect(g); g.connect(c.destination); src.start(t);
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.1);
    const g2 = c.createGain(); g2.gain.setValueAtTime(0.6, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g2); g2.connect(c.destination); o.start(t); o.stop(t + 0.13);
  };

  function tone(freq, start, dur, type, vol) {
    const c = ctx(); if (!c) return;
    const o = c.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(c.destination); o.start(start); o.stop(start + dur + 0.02);
  }

  // 正解・チェック成功「ピロリン♪」
  SFX.correct = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    tone(784, t, 0.16, 'sine', 0.22);        // G5
    tone(1047, t + 0.09, 0.22, 'sine', 0.22); // C6
    tone(1319, t + 0.18, 0.32, 'triangle', 0.18); // E6
  };

  // まちがい「ブッブー」
  SFX.wrong = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    tone(196, t, 0.18, 'square', 0.08);
    tone(165, t + 0.16, 0.26, 'square', 0.08);
  };

  // 王手！「キン！」
  SFX.check = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    tone(1320, t, 0.5, 'triangle', 0.25);
    tone(1980, t, 0.35, 'sine', 0.12);
  };

  // 勝利ファンファーレ
  SFX.win = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    const times = [0, 0.12, 0.24, 0.36, 0.56, 0.68, 0.8];
    const durs = [0.14, 0.14, 0.14, 0.2, 0.12, 0.12, 0.5];
    notes.forEach(function (n, i) { tone(n, t + times[i], durs[i], 'triangle', 0.22); });
  };

  // 敗北…しょんぼり
  SFX.lose = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    [392, 349, 311, 262].forEach(function (n, i) { tone(n, t + i * 0.22, 0.26, 'sine', 0.2); });
  };

  // ぽよん（ボタン）
  SFX.pop = function () {
    const c = ctx(); if (!c) return;
    const t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.07);
    const g = c.createGain(); g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.11);
  };

  global.SFX = SFX;
})(typeof window !== 'undefined' ? window : globalThis);
