'use strict';

const CONFIG = {
  HUMAN: 'X',
  AI: 'O',
  MAX_PIECES: 3,
  BLITZ_MS: 5000,
  AI_DELAY_MIN: 300,
  AI_DELAY_MAX: 450,
  INF_DEPTH: 8,
  INF_MAX_MOVES: 60,
  SPIN_DELAY: 380,
  SPIN_MS: 560,
  KEY_STATS: '1142959_HW06.stats',
  KEY_PREFS: '1142959_HW06.prefs',
};

const MODES = {
  classic: { name: '經典不敗', en: 'Classic', win: 100, depth: Infinity, exact: true },
  infinity: { name: '動態消失', en: 'Infinity', win: 1000, depth: CONFIG.INF_DEPTH, exact: false },
  vortex: { name: '漩渦旋轉', en: 'Vortex', win: 100, depth: Infinity, exact: true },
};

const BADGES = [
  { id: 'keeper', need: 3, name: '極限守門員', desc: '經典模式連續逼平電腦 3 場' },
  { id: 'wall', need: 10, name: '鐵壁宗師', desc: '經典模式連續逼平電腦 10 場' },
];

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
const LINES_OF = Array.from({ length: 9 }, (_, i) => LINES.filter(l => l.includes(i)));
const POS_WEIGHT = [2, 1, 2, 1, 3, 1, 2, 1, 2];
const MOVE_ORDER = [4, 0, 2, 6, 8, 1, 3, 5, 7];
const RING = [0, 1, 2, 5, 8, 7, 6, 3];
const KEYMAP = { q: 0, w: 1, e: 2, a: 3, s: 4, d: 5, z: 6, c: 8 };

const other = p => (p === 'X' ? 'O' : 'X');
const coord = i => 'ABC'[i % 3] + (Math.floor(i / 3) + 1);
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function isWinAt(b, i, p) {
  for (const l of LINES_OF[i]) {
    if (b[l[0]] === p && b[l[1]] === p && b[l[2]] === p) return true;
  }
  return false;
}

function linesOf(b) {
  const out = [];
  for (const line of LINES) {
    const v = b[line[0]];
    if (v && v === b[line[1]] && v === b[line[2]]) out.push({ player: v, line });
  }
  return out;
}

function rotateRing(b) {
  const nb = b.slice();
  for (let k = 0; k < 8; k++) nb[RING[(k + 1) % 8]] = b[RING[k]];
  return nb;
}

function ringNext(i) {
  const k = RING.indexOf(i);
  return k < 0 ? i : RING[(k + 1) % 8];
}

function isFull(b) {
  for (let i = 0; i < 9; i++) if (!b[i]) return false;
  return true;
}

const Engine = (() => {
  let stats = { nodes: 0, prunes: 0 };

  function initial() {
    return { b: Array(9).fill(null), q: { X: [], O: [] }, turn: 'X' };
  }

  function step(mode, st, i, p) {
    const placed = st.b.slice();
    const q = { X: st.q.X.slice(), O: st.q.O.slice() };
    let removed = -1;
    let rotated = false;
    let result = null;
    let lines = [];

    if (mode === 'infinity' && q[p].length >= CONFIG.MAX_PIECES) {
      removed = q[p].shift();
      placed[removed] = null;
    }
    placed[i] = p;
    q[p].push(i);

    let b = placed;
    if (isWinAt(placed, i, p)) {
      result = p;
      lines = linesOf(placed).filter(w => w.player === p);
    } else if (mode === 'vortex' && p === 'O') {
      b = rotateRing(placed);
      rotated = true;
      lines = linesOf(b);
      const xs = lines.some(w => w.player === 'X');
      const os = lines.some(w => w.player === 'O');
      if (xs && os) result = 'draw';
      else if (os) result = 'O';
      else if (xs) result = 'X';
    }
    if (!result && mode !== 'infinity' && isFull(b)) result = 'draw';

    return { st: { b, q, turn: other(p) }, result, removed, rotated, lines, placed };
  }

  function terminalScore(result, depth, W) {
    if (result === 'O') return W - depth;
    if (result === 'X') return depth - W;
    return 0;
  }

  function order(mode, st) {
    const p = st.turn;
    const opp = other(p);
    const list = [];
    for (const i of MOVE_ORDER) {
      if (st.b[i]) continue;
      let pri = POS_WEIGHT[i];
      if (step(mode, st, i, p).result === p) pri += 100;
      if (step(mode, st, i, opp).result === opp) pri += 50;
      list.push([i, pri]);
    }
    list.sort((a, b) => b[1] - a[1]);
    return list.map(e => e[0]);
  }

  function countThreats(mode, st, p) {
    let n = 0;
    for (let c = 0; c < 9; c++) {
      if (st.b[c]) continue;
      if (step(mode, st, c, p).result === p) n++;
    }
    return n;
  }

  function heuristic(mode, st) {
    const b = st.b;
    const oDoom = st.q.O.length >= CONFIG.MAX_PIECES ? st.q.O[0] : -1;
    const xDoom = st.q.X.length >= CONFIG.MAX_PIECES ? st.q.X[0] : -1;
    let s = 0;
    for (const l of LINES) {
      let o = 0, x = 0, od = false, xd = false;
      for (const k of l) {
        if (b[k] === 'O') { o++; if (k === oDoom) od = true; }
        else if (b[k] === 'X') { x++; if (k === xDoom) xd = true; }
      }
      if (o && x) continue;
      if (o === 2) s += od ? 6 : 24;
      else if (o === 1) s += od ? 1 : 4;
      if (x === 2) s -= xd ? 6 : 24;
      else if (x === 1) s -= xd ? 1 : 4;
    }
    if (b[4] === 'O') s += 6;
    else if (b[4] === 'X') s -= 6;

    const oT = countThreats(mode, st, 'O');
    const xT = countThreats(mode, st, 'X');
    if (st.turn === 'O') {
      if (oT > 0) s += 400;
      else if (xT >= 2) s -= 300;
      else s -= xT * 30;
    } else {
      if (xT > 0) s -= 400;
      else if (oT >= 2) s += 300;
      else s += oT * 30;
    }
    return s;
  }

  function search(mode, st, depth, alpha, beta, limit) {
    stats.nodes++;
    if (depth >= limit) return heuristic(mode, st);
    const W = MODES[mode].win;
    const max = st.turn === 'O';
    let best = max ? -Infinity : Infinity;
    for (const i of order(mode, st)) {
      const r = step(mode, st, i, st.turn);
      const s = r.result
        ? terminalScore(r.result, depth + 1, W)
        : search(mode, r.st, depth + 1, alpha, beta, limit);
      if (max) {
        if (s > best) best = s;
        if (best > alpha) alpha = best;
      } else {
        if (s < best) best = s;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) {
        stats.prunes++;
        break;
      }
    }
    return Number.isFinite(best) ? best : 0;
  }

  function forkBonus(b) {
    let n = 0;
    for (const l of LINES) {
      let o = 0, e = 0;
      for (const k of l) {
        if (b[k] === 'O') o++;
        else if (!b[k]) e++;
      }
      if (o === 2 && e === 1) n++;
    }
    return n >= 2 ? 6 : n * 2;
  }

  function tieBreak(mode, r) {
    if (r.result) return 0;
    if (mode === 'infinity') return countThreats(mode, r.st, 'O') * 5;
    let traps = 0;
    for (let j = 0; j < 9; j++) {
      if (r.st.b[j]) continue;
      const r2 = step(mode, r.st, j, 'X');
      if (r2.result) continue;
      if (search(mode, r2.st, 2, -Infinity, Infinity, Infinity) > 0) traps++;
    }
    return traps * 10 + (mode === 'classic' ? forkBonus(r.st.b) : 0);
  }

  function analyze(mode, st) {
    const t0 = performance.now();
    stats = { nodes: 0, prunes: 0 };
    const W = MODES[mode].win;
    const limit = MODES[mode].depth;
    const scores = {};
    const children = {};

    for (const i of order(mode, st)) {
      const r = step(mode, st, i, 'O');
      children[i] = r;
      scores[i] = r.result
        ? terminalScore(r.result, 1, W)
        : search(mode, r.st, 1, -Infinity, Infinity, limit);
    }
    const counted = { ...stats };

    const top = Math.max(...Object.values(scores));
    let best = -1;
    let bestKey = -Infinity;
    for (const k of Object.keys(scores)) {
      const i = Number(k);
      if (scores[i] !== top) continue;
      const key = tieBreak(mode, children[i]) + POS_WEIGHT[i] + Math.random() * 0.5;
      if (key > bestKey) {
        bestKey = key;
        best = i;
      }
    }
    return {
      move: best,
      scores,
      value: top,
      nodes: counted.nodes,
      prunes: counted.prunes,
      ms: performance.now() - t0,
      win: W,
      depth: limit,
    };
  }

  function evaluate(mode, st) {
    stats = { nodes: 0, prunes: 0 };
    return search(mode, st, 0, -Infinity, Infinity, MODES[mode].depth);
  }

  return { initial, step, analyze, evaluate };
})();

const Sound = (() => {
  let ctx = null;
  let master = null;
  let enabled = true;

  function ensure() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 5200;
      master.connect(lp);
      lp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone({ freq, type = 'sine', start = 0, dur = 0.2, vol = 0.2, attack = 0.006, glide = null }) {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glide) osc.frequency.exponentialRampToValueAtTime(glide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  return {
    setEnabled(v, fromGesture = false) {
      enabled = v;
      if (v && fromGesture) ensure();
    },
    unlock() { ensure(); },
    audio() { return ensure() ? { ctx, master } : null; },
    place(p) {
      const f = p === 'X' ? 880 : 659.25;
      tone({ freq: f, dur: 0.22, vol: 0.2 });
      tone({ freq: f * 2, type: 'triangle', dur: 0.08, vol: 0.05 });
      tone({ freq: f / 2, dur: 0.12, vol: 0.09, glide: f / 2.4 });
    },
    warn() {
      tone({ freq: 1318.5, dur: 0.12, vol: 0.05 });
      tone({ freq: 1760, start: 0.09, dur: 0.16, vol: 0.04 });
    },
    vanish() { tone({ freq: 740, glide: 220, dur: 0.38, vol: 0.08, type: 'triangle' }); },
    spin() {
      tone({ freq: 260, glide: 620, dur: 0.5, vol: 0.07, type: 'triangle', attack: 0.08 });
      tone({ freq: 390, glide: 930, dur: 0.5, vol: 0.035, type: 'sine', attack: 0.1, start: 0.03 });
    },
    tick(urgent) {
      tone({ freq: urgent ? 1480 : 1046.5, type: 'triangle', dur: 0.05, vol: urgent ? 0.1 : 0.06, attack: 0.002 });
    },
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, k) =>
        tone({ freq: f, type: 'triangle', start: k * 0.09, dur: 0.7, vol: 0.12 }));
    },
    lose() {
      [440, 349.23, 293.66].forEach((f, k) =>
        tone({ freq: f, start: k * 0.16, dur: 0.6, vol: 0.11 }));
    },
    draw() {
      [523.25, 698.46, 783.99].forEach((f, k) =>
        tone({ freq: f, start: k * 0.07, dur: 0.6, vol: 0.09 }));
    },
    badge() {
      [1046.5, 1318.5, 1568, 2093].forEach((f, k) =>
        tone({ freq: f, type: 'triangle', start: 0.5 + k * 0.08, dur: 0.5, vol: 0.07 }));
    },
  };
})();

const Music = (() => {
  const VOL = 0.32;
  const THEMES = {
    classic: {
      bpm: 66,
      chords: [[48, 55, 64, 71], [45, 52, 60, 67], [41, 48, 57, 64], [43, 50, 59, 62]],
      scale: [60, 62, 64, 67, 69, 72, 74, 76, 79],
      density: 0.3,
      arp: false,
    },
    infinity: {
      bpm: 74,
      chords: [[45, 52, 60, 64], [41, 48, 57, 60], [48, 55, 64, 67], [43, 50, 59, 62]],
      scale: [57, 60, 62, 64, 67, 69, 72, 74, 76],
      density: 0.4,
      arp: false,
    },
    vortex: {
      bpm: 82,
      chords: [[50, 57, 62, 65], [48, 55, 60, 64], [46, 53, 58, 62], [48, 55, 60, 67]],
      scale: [62, 65, 67, 69, 72, 74, 77, 79, 81],
      density: 0.55,
      arp: true,
    },
  };

  let wanted = false;
  let playing = false;
  let theme = 'classic';
  let timer = 0;
  let stopTimer = 0;
  let nextTime = 0;
  let step = 0;
  let nodes = null;

  const midi = m => 440 * Math.pow(2, (m - 69) / 12);

  function build(a) {
    const { ctx } = a;
    const bus = ctx.createGain();
    bus.gain.value = 0.0001;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    tone.Q.value = 0.4;
    const verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    verb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    const echo = ctx.createDelay(1);
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    echo.connect(fb);
    fb.connect(echo);
    const echoOut = ctx.createGain();
    echoOut.gain.value = 0.22;
    echo.connect(echoOut);

    bus.connect(tone);
    tone.connect(a.master);
    tone.connect(verb);
    verb.connect(wet);
    wet.connect(a.master);
    echoOut.connect(tone);
    return { bus, echo };
  }

  function voice(ctx, dest, freq, t, dur, { type = 'sine', vol = 0.1, attack = 0.01, detune = 0 } = {}) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.detune.setValueAtTime(detune, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.1);
  }

  function schedule(ctx, t) {
    const th = THEMES[theme];
    const eighth = 60 / th.bpm / 2;
    const bar = Math.floor(step / 8);
    const chord = th.chords[Math.floor(bar / 2) % th.chords.length];
    const inBar = step % 8;
    const { bus, echo } = nodes;

    if (step % 16 === 0) {
      const len = eighth * 16 + 1.2;
      chord.forEach(n => {
        voice(ctx, bus, midi(n), t, len, { type: 'sine', vol: 0.05, attack: 1.4, detune: -5 });
        voice(ctx, bus, midi(n), t, len, { type: 'triangle', vol: 0.025, attack: 1.8, detune: 6 });
      });
    }
    if (inBar === 0 || inBar === 5) {
      voice(ctx, bus, midi(chord[0] - 12), t, eighth * 3.5, { type: 'sine', vol: inBar === 0 ? 0.11 : 0.07, attack: 0.03 });
    }

    let note = null;
    if (th.arp) {
      const pattern = [0, 1, 2, 3, 2, 1, 3, 2];
      if (inBar !== 7 || Math.random() < 0.5) note = chord[pattern[inBar]] + 12;
    } else if (Math.random() < th.density) {
      note = th.scale[Math.floor(Math.random() * th.scale.length)];
    }
    if (note != null) {
      const v = 0.035 + Math.random() * 0.025;
      voice(ctx, bus, midi(note), t, 0.9, { type: 'triangle', vol: v, attack: 0.008 });
      voice(ctx, echo, midi(note), t, 0.6, { type: 'sine', vol: v * 0.6, attack: 0.008 });
    }
    if (inBar === 4 && Math.random() < 0.5) {
      voice(ctx, bus, midi(th.scale[th.scale.length - 1] + 12), t, 1.6, { type: 'sine', vol: 0.012, attack: 0.02 });
    }
    echo.delayTime.setValueAtTime(eighth * 1.5, t);
  }

  function tick() {
    const a = Sound.audio();
    if (!a || !nodes) return;
    const { ctx } = a;
    if (nextTime < ctx.currentTime - 0.1) nextTime = ctx.currentTime + 0.05;
    while (nextTime < ctx.currentTime + 0.25) {
      schedule(ctx, nextTime);
      nextTime += 60 / THEMES[theme].bpm / 2;
      step++;
    }
  }

  function fadeTo(value, sec) {
    const a = Sound.audio();
    if (!a || !nodes) return;
    const g = nodes.bus.gain;
    const now = a.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(g.value, 0.0001), now);
    g.exponentialRampToValueAtTime(Math.max(value, 0.0001), now + sec);
  }

  function play() {
    if (playing) return;
    const a = Sound.audio();
    if (!a) return;
    if (!nodes) nodes = build(a);
    clearTimeout(stopTimer);
    playing = true;
    step = 0;
    nextTime = a.ctx.currentTime + 0.1;
    fadeTo(VOL, 2);
    clearInterval(timer);
    timer = setInterval(tick, 60);
    tick();
  }

  function halt(sec = 0.8) {
    if (!playing) return;
    playing = false;
    fadeTo(0.0001, sec);
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      if (!playing) clearInterval(timer);
    }, sec * 1000 + 100);
  }

  return {
    get on() { return wanted; },
    set(on, canStart) {
      wanted = on;
      if (on && canStart) play();
      else if (!on) halt();
    },
    resume() { if (wanted) play(); },
    pause() { halt(0.4); },
    setTheme(mode) {
      if (THEMES[mode]) theme = mode;
    },
    duck() {
      if (!playing) return;
      fadeTo(VOL * 0.35, 0.4);
      setTimeout(() => { if (playing) fadeTo(VOL, 2.5); }, 2600);
    },
  };
})();

const Store = {
  read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
    } catch {
      return { ...fallback };
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      return;
    }
  },
};

const EMPTY_STATS = { win: 0, draw: 0, loss: 0, unbeaten: 0, streak: 0, best: 0, badges: [] };

const Stats = {
  data: { ...EMPTY_STATS, badges: [] },
  load() {
    this.data = Store.read(CONFIG.KEY_STATS, { ...EMPTY_STATS, badges: [] });
    if (!Array.isArray(this.data.badges)) this.data.badges = [];
  },
  record(result, mode) {
    const d = this.data;
    d[result]++;
    if (result !== 'win') d.unbeaten++;
    let unlocked = null;
    if (mode === 'classic') {
      if (result === 'draw') {
        d.streak++;
        d.best = Math.max(d.best, d.streak);
        for (const b of BADGES) {
          if (d.streak >= b.need && !d.badges.includes(b.id)) {
            d.badges.push(b.id);
            unlocked = b;
          }
        }
      } else {
        d.streak = 0;
      }
    }
    Store.write(CONFIG.KEY_STATS, d);
    return unlocked;
  },
  reset() {
    this.data = { ...EMPTY_STATS, badges: [] };
    Store.write(CONFIG.KEY_STATS, this.data);
  },
  topBadge() {
    let top = null;
    for (const b of BADGES) if (this.data.badges.includes(b.id)) top = b;
    return top;
  },
};

const $ = id => document.getElementById(id);
const el = {
  board: $('board'), boardWrap: $('boardWrap'), winOverlay: $('winOverlay'), vortexRing: $('vortexRing'),
  status: $('status'), tagX: $('tagX'), tagO: $('tagO'),
  evalbar: $('evalbar'), evFill: $('evFill'),
  dash: $('dash'), dEval: $('dEval'), dNodes: $('dNodes'), dPrunes: $('dPrunes'), dTime: $('dTime'), dTimeLabel: $('dTimeLabel'),
  timer: $('timer'), timerFill: $('timerFill'), timerText: $('timerText'),
  modeSwitch: $('modeSwitch'), optBlitz: $('optBlitz'), optXray: $('optXray'),
  btnSound: $('btnSound'), btnMusic: $('btnMusic'), btnTheme: $('btnTheme'), btnRules: $('btnRules'),
  chipMode: $('chipMode'), chipBlitz: $('chipBlitz'), chipXray: $('chipXray'),
  badgePill: $('badgePill'), badgeName: $('badgeName'),
  stWin: $('stWin'), stDraw: $('stDraw'), stDrawLbl: $('stDrawLbl'), stLoss: $('stLoss'), stUnbeaten: $('stUnbeaten'),
  log: $('log'), logMode: $('logMode'), logHint: $('logHint'),
  btnPrev: $('btnPrev'), btnNext: $('btnNext'), btnRestart: $('btnRestart'), btnReset: $('btnReset'),
  overlay: $('overlay'), resultIcon: $('resultIcon'), resultTitle: $('resultTitle'), resultDesc: $('resultDesc'),
  resultNote: $('resultNote'), resultBadge: $('resultBadge'), unlockName: $('unlockName'), unlockDesc: $('unlockDesc'),
  resultStats: $('resultStats'), btnAgain: $('btnAgain'), btnReview: $('btnReview'),
  rules: $('rules'), btnRulesClose: $('btnRulesClose'),
  toast: $('toast'),
  metaTheme: document.querySelector('meta[name="theme-color"]'),
};
const cells = [];

const SVG_X = '<svg class="mark x" viewBox="0 0 100 100"><path d="M29 29 L71 71" pathLength="100"/><path class="second" d="M71 29 L29 71" pathLength="100"/></svg>';
const SVG_O = '<svg class="mark o" viewBox="0 0 100 100"><circle cx="50" cy="50" r="23" pathLength="100"/></svg>';
const SVG_GHOST = '<svg viewBox="0 0 100 100"><path d="M29 29 L71 71M71 29 L29 71"/></svg>';

function buildBoard() {
  el.board.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'cell empty';
    c.dataset.i = i;
    c.setAttribute('role', 'gridcell');
    c.innerHTML = `<span class="cell-ghost">${SVG_GHOST}</span><span class="score"></span><span class="cell-tag"></span>`;
    c.addEventListener('click', () => onCellClick(i));
    el.board.appendChild(c);
    cells.push(c);
  }
  syncCellStates();
}

function buildVortexRing() {
  const a = 17.67, z = 82.33, g1 = 33.83, g2 = 66.17;
  const arrows = [
    [g1, a, 0], [g2, a, 0],
    [z, g1, 90], [z, g2, 90],
    [g2, z, 180], [g1, z, 180],
    [a, g2, 270], [a, g1, 270],
  ];
  el.vortexRing.innerHTML = arrows.map(([x, y, r]) =>
    `<g transform="translate(${x} ${y}) rotate(${r})"><path class="chev" d="M-1.1 -2.1 L1.1 0 L-1.1 2.1"/></g>`).join('');
}

function syncCellStates() {
  cells.forEach((c, i) => {
    const v = G.st.b[i];
    c.classList.toggle('empty', !v);
    c.setAttribute('aria-label', `${coord(i)} ${v ? (v === 'X' ? '玩家 X' : '電腦 O') : '空格'}`);
  });
}

function addPiece(i, p, animate = true) {
  const c = cells[i];
  c.querySelector('.piece')?.remove();
  const piece = document.createElement('div');
  piece.className = animate ? 'piece' : 'piece settled';
  piece.innerHTML = p === 'X' ? SVG_X : SVG_O;
  c.appendChild(piece);
  if (!animate) return;
  for (const extra of ['', ' r2']) {
    const rp = document.createElement('span');
    rp.className = `ripple ${p.toLowerCase()}${extra}`;
    rp.addEventListener('animationend', () => rp.remove());
    c.appendChild(rp);
  }
}

function removePieceAnimated(i) {
  const piece = cells[i].querySelector('.piece');
  cells[i].classList.remove('doomed', 'doomed-x', 'doomed-o');
  if (!piece) return;
  piece.classList.add('vanishing');
  piece.addEventListener('animationend', () => piece.remove(), { once: true });
  setTimeout(() => piece.remove(), 600);
}

function clearCellMarks() {
  cells.forEach(c => {
    c.classList.remove('doomed', 'doomed-x', 'doomed-o', 'last-move', 'blunder-cell');
    c.querySelector('.cell-tag').textContent = '';
  });
}

function markDoomed() {
  cells.forEach(c => c.classList.remove('doomed', 'doomed-x', 'doomed-o'));
  if (G.mode !== 'infinity' || G.over) return;
  const q = G.st.q[G.st.turn];
  if (q.length < CONFIG.MAX_PIECES) return;
  const c = cells[q[0]];
  c.classList.add('doomed', `doomed-${G.st.turn.toLowerCase()}`);
  c.querySelector('.cell-tag').textContent = '即將消失';
  Sound.warn();
}

function spinRing(done) {
  const pieces = RING.map(i => cells[i].querySelector('.piece'));
  const rects = RING.map(i => cells[i].getBoundingClientRect());
  clearXray();
  cells.forEach(c => c.querySelectorAll('.ripple').forEach(r => r.remove()));
  Sound.spin();
  el.boardWrap.classList.add('spinning');

  pieces.forEach((pc, k) => {
    if (!pc) return;
    const to = (k + 1) % 8;
    pc.classList.add('settled');
    cells[RING[to]].appendChild(pc);
    pc.style.transition = 'none';
    pc.style.transform = `translate(${rects[k].left - rects[to].left}px, ${rects[k].top - rects[to].top}px)`;
  });
  void el.board.offsetWidth;
  pieces.forEach(pc => {
    if (!pc) return;
    pc.style.transition = `transform ${CONFIG.SPIN_MS}ms cubic-bezier(.45, 0, .2, 1)`;
    pc.style.transform = '';
  });
  syncCellStates();

  setTimeout(() => {
    pieces.forEach(pc => { if (pc) pc.style.transition = ''; });
    el.boardWrap.classList.remove('spinning');
    done();
  }, CONFIG.SPIN_MS + 40);
}

function setPlayable() {
  const ok = !G.over && !G.busy && G.st.turn === CONFIG.HUMAN;
  el.board.classList.toggle('playable', ok);
}

function setStatus(html) { el.status.innerHTML = html; }

function updateTurnUI() {
  el.tagX.classList.toggle('active', !G.over && G.st.turn === 'X');
  el.tagO.classList.toggle('active', !G.over && G.st.turn === 'O');
  setPlayable();
  if (G.over) return;
  if (G.st.turn === CONFIG.HUMAN) {
    const q = G.st.q.X;
    if (G.mode === 'infinity' && q.length >= CONFIG.MAX_PIECES) {
      setStatus(`輪到你 · <span class="hint">${coord(q[0])} 將消失</span>`);
    } else if (G.mode === 'vortex') {
      setStatus('輪到你 · <span class="hint spin">本回合後外圈旋轉</span>');
    } else {
      setStatus('輪到你落子');
    }
  } else {
    setStatus('電腦思考中<span class="dots"><i></i><i></i><i></i></span>');
  }
}

function modeLabel() {
  return MODES[G.mode].name + ' · ' + (G.blitz ? '限時 5s' : '一般');
}

function updateChips() {
  el.chipMode.textContent = MODES[G.mode].name;
  el.chipBlitz.hidden = !G.blitz;
  el.chipXray.hidden = !G.xray;
  el.modeSwitch.dataset.active = G.mode;
  el.modeSwitch.querySelectorAll('.seg').forEach(b => {
    b.setAttribute('aria-checked', String(b.dataset.mode === G.mode));
  });
  el.logMode.textContent = modeLabel();
  el.optBlitz.checked = G.blitz;
  el.optXray.checked = G.xray;
  el.btnSound.classList.toggle('muted', !G.sound);
  el.btnSound.setAttribute('aria-pressed', String(!G.sound));
  el.btnMusic.classList.toggle('muted', !G.music);
  el.btnMusic.setAttribute('aria-pressed', String(G.music));
  el.boardWrap.classList.toggle('vortex', G.mode === 'vortex');
  document.body.classList.toggle('blitz-on', G.blitz);
  el.dTimeLabel.innerHTML = '耗時<span class="dk-extra"> · ' +
    (MODES[G.mode].exact ? '完整搜尋' : `深度 ${MODES[G.mode].depth}`) + '</span>';
}

function applyTheme() {
  document.documentElement.dataset.theme = G.theme;
  el.metaTheme.setAttribute('content', G.theme === 'dark' ? '#141B26' : '#EAF5FC');
}

function renderStats(bump) {
  const d = Stats.data;
  const map = { win: el.stWin, draw: el.stDraw, loss: el.stLoss, unbeaten: el.stUnbeaten };
  for (const k in map) {
    map[k].textContent = d[k];
    if (bump && (k === bump || (k === 'unbeaten' && bump !== 'win'))) {
      map[k].classList.remove('bump');
      void map[k].offsetWidth;
      map[k].classList.add('bump');
    }
  }
  el.stDrawLbl.textContent = d.streak > 0 ? `平 · 連平 ${d.streak}` : '平';
  el.stDrawLbl.classList.toggle('streak', d.streak > 0);
  renderBadge();
}

function renderBadge() {
  const b = Stats.topBadge();
  el.badgePill.hidden = !b;
  if (b) {
    el.badgeName.textContent = b.name;
    el.badgePill.title = `${b.name}：${b.desc}`;
  }
}

function renderLog() {
  const reviewable = G.over && G.history.length > 0;
  el.log.classList.toggle('reviewable', reviewable);
  el.logHint.textContent = reviewable ? '點選任一手覆盤' : '結束後可點選覆盤';
  if (!G.history.length) {
    el.log.innerHTML = '<li class="empty">尚未落子 · 你是先手 X</li>';
    return;
  }
  const cur = G.replay;
  el.log.innerHTML = G.history.map((h, idx) => {
    const k = idx + 1;
    const parts = [];
    if (h.removed >= 0) parts.push(`<span class="rm">−${coord(h.removed)}</span>`);
    if (h.rotated) parts.push('<span class="rm spin">旋轉</span>');
    if (h.tag === 'blunder') parts.push('<span class="tag blunder">致命失誤</span>');
    if (h.tag === 'missed') parts.push('<span class="tag missed">錯失勝機</span>');
    const t = h.spent != null ? `<span class="t">${h.spent.toFixed(1)}s</span>` : '';
    const cls = [cur === k ? 'current' : '', h.tag === 'blunder' ? 'blunder-row' : ''].join(' ').trim();
    return `<li data-k="${k}" class="${cls}"><span class="n">${k}.</span>` +
      `<span class="who ${h.p.toLowerCase()}">${h.p}</span><span class="pos">${coord(h.i)}</span>${parts.join('')}${t}</li>`;
  }).join('');
  const target = cur != null ? el.log.querySelector(`li[data-k="${cur}"]`) : el.log.lastElementChild;
  if (target) {
    const lr = el.log.getBoundingClientRect();
    const tr = target.getBoundingClientRect();
    el.log.scrollTop += tr.top - lr.top - lr.height / 2 + tr.height / 2;
    el.log.scrollLeft += tr.left - lr.left - lr.width / 2 + tr.width / 2;
  }
}

function scoreTag(s, win) {
  const plies = win - Math.abs(s);
  if (s >= win - 60) return { cls: 'good', label: `必勝·${plies}手` };
  if (s <= -(win - 60)) return { cls: 'bad', label: `必敗·${plies}手` };
  if (s === 0 && MODES[G.mode].exact) return { cls: '', label: '和局' };
  if (s > 0) return { cls: 'good', label: '優勢' };
  if (s < 0) return { cls: 'bad', label: '劣勢' };
  return { cls: '', label: '均勢' };
}

function showXray(res) {
  clearXray();
  for (const k of Object.keys(res.scores)) {
    const i = Number(k);
    const s = res.scores[i];
    const tag = scoreTag(s, res.win);
    const span = cells[i].querySelector('.score');
    span.className = 'score show ' + tag.cls + (i === res.move ? ' best' : '');
    span.innerHTML = `${s > 0 ? '+' : ''}${s}<small>${tag.label}</small>`;
  }
}

function settleXray(move) {
  cells.forEach((c, i) => {
    const s = c.querySelector('.score');
    if (!s.classList.contains('show')) return;
    if (i === move) s.classList.add('chosen');
    else if (G.st.b[i]) s.className = 'score';
    else s.classList.add('stale');
  });
}

function clearXray() {
  cells.forEach(c => {
    const s = c.querySelector('.score');
    s.className = 'score';
    s.innerHTML = '';
  });
}

function evalInfo(snap) {
  const W = MODES[G.mode].win;
  if (snap.result === 'X') return { share: 1, label: '你獲勝', cls: 'you' };
  if (snap.result === 'O') return { share: 0, label: '電腦獲勝', cls: 'ai' };
  if (snap.result === 'draw') return { share: 0.5, label: '和局', cls: '' };
  const v = snap.value;
  if (v >= W - 60) return { share: 0.04, label: `電腦必勝 · ${W - v} 手內`, cls: 'ai' };
  if (v <= -(W - 60)) return { share: 0.96, label: `你有必勝 · ${W + v} 手內`, cls: 'you' };
  const share = 0.5 - 0.44 * Math.tanh(v / 260);
  if (v === 0 && MODES[G.mode].exact) return { share, label: '均勢 · 可和', cls: '' };
  if (Math.abs(v) < 15) return { share, label: '均勢', cls: '' };
  const adv = (Math.abs(v) / 100).toFixed(1);
  return v > 0
    ? { share, label: `電腦優勢 +${adv}`, cls: 'ai' }
    : { share, label: `你較優 +${adv}`, cls: 'you' };
}

let lastShare = 0.5;
function setEval(snap) {
  if (!snap || (snap.value == null && !snap.result)) return;
  const info = evalInfo(snap);
  el.evFill.style.width = `${(info.share * 100).toFixed(1)}%`;
  el.dEval.textContent = info.label;
  el.dEval.className = info.cls;
  if (Math.abs(info.share - lastShare) > 0.3) {
    el.evalbar.classList.remove('shift');
    void el.evalbar.offsetWidth;
    el.evalbar.classList.add('shift');
  }
  lastShare = info.share;
}

function setEvalText(share, label, cls) {
  el.evFill.style.width = `${share * 100}%`;
  el.dEval.textContent = label;
  el.dEval.className = cls;
  lastShare = share;
}

function setDash(ai) {
  if (!ai) {
    el.dNodes.textContent = '—';
    el.dPrunes.textContent = '—';
    el.dTime.textContent = '—';
    return;
  }
  el.dNodes.textContent = ai.nodes.toLocaleString();
  el.dPrunes.textContent = ai.prunes.toLocaleString();
  el.dTime.innerHTML = `${ai.ms.toFixed(1)}<small>ms</small>`;
  el.dash.classList.remove('tick');
  void el.dash.offsetWidth;
  el.dash.classList.add('tick');
}

function drawWinLines(lines, instant = false) {
  const wrap = el.boardWrap.getBoundingClientRect();
  const w = Math.max(6, wrap.width * 0.024);
  el.winOverlay.setAttribute('viewBox', `0 0 ${wrap.width} ${wrap.height}`);
  el.winOverlay.classList.toggle('instant', instant);
  el.winOverlay.innerHTML = lines.map(({ player, line }) => {
    const a = cells[line[0]].getBoundingClientRect();
    const b = cells[line[2]].getBoundingClientRect();
    const ax = a.left + a.width / 2 - wrap.left, ay = a.top + a.height / 2 - wrap.top;
    const bx = b.left + b.width / 2 - wrap.left, by = b.top + b.height / 2 - wrap.top;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    const ext = a.width * 0.3;
    const d = `M${(ax - dx / len * ext).toFixed(1)} ${(ay - dy / len * ext).toFixed(1)} ` +
              `L${(bx + dx / len * ext).toFixed(1)} ${(by + dy / len * ext).toFixed(1)}`;
    const color = player === 'X' ? 'var(--x)' : 'var(--o)';
    return `<path class="glow" d="${d}" pathLength="100" stroke="${color}" stroke-width="${w * 2.6}"/>` +
           `<path d="${d}" pathLength="100" stroke="${color}" stroke-width="${w}"/>`;
  }).join('');
}

function markWinPieces(lines) {
  for (const { line } of lines) {
    line.forEach(k => cells[k].querySelector('.piece')?.classList.add('win-piece'));
  }
}

let toastTimer = 0;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1800);
}

const ICONS = {
  win: '<svg viewBox="0 0 60 60"><path pathLength="100" d="M30 8l6.5 13.5 14.5 2-10.5 10 2.6 14.5L30 41l-13.1 7 2.6-14.5-10.5-10 14.5-2z"/></svg>',
  loss: '<svg viewBox="0 0 60 60"><circle pathLength="100" cx="30" cy="30" r="17"/></svg>',
  draw: '<svg viewBox="0 0 60 60"><path pathLength="100" d="M14 24h32M14 36h32"/></svg>',
  timeout: '<svg viewBox="0 0 60 60"><circle pathLength="100" cx="30" cy="32" r="19"/><path pathLength="100" d="M30 21v12l7 5M24 8h12"/></svg>',
};

function showResult(result, reason, unlocked) {
  const card = el.overlay.querySelector('.result-card');
  card.className = `result-card ${result}`;
  let title;
  let desc;
  let icon = ICONS[result];

  if (result === 'win') {
    title = '你贏了！';
    desc = reason === 'spin'
      ? '漩渦把你的棋子轉成一線，精彩的逆轉！'
      : G.mode === 'infinity'
        ? '漂亮！你在動態消失模式中讀穿了電腦。'
        : '你突破了完整搜尋的 AI？這理論上不應該發生。';
  } else if (result === 'loss') {
    if (reason === 'timeout') {
      title = '時間到！';
      icon = ICONS.timeout;
      desc = '超過 5 秒未落子，依規則判定電腦獲勝。';
    } else {
      title = '電腦獲勝';
      desc = reason === 'spin'
        ? '旋轉之後，電腦的棋子剛好連成一線。'
        : '一步失誤就被 Minimax 抓住了，看看是哪一手吧。';
    }
  } else {
    title = '平手';
    desc = reason === 'cap'
      ? `雙方纏鬥達 ${CONFIG.INF_MAX_MOVES} 手上限，判定和局。`
      : reason === 'double'
        ? '旋轉後雙方同時連線，判定和局！'
        : '完美防守！這是對上 Minimax 的最佳結果。';
  }

  el.resultIcon.innerHTML = icon;
  el.resultTitle.textContent = title;
  el.resultDesc.textContent = desc;

  const note = mistakeNote(result, reason);
  el.resultNote.hidden = !note;
  if (note) {
    el.resultNote.className = `result-note ${note.cls}`;
    el.resultNote.innerHTML = note.html;
  }

  el.resultBadge.hidden = !unlocked;
  if (unlocked) {
    el.unlockName.textContent = `解鎖徽章：${unlocked.name}`;
    el.unlockDesc.textContent = unlocked.desc;
    Sound.badge();
  }

  const d = Stats.data;
  el.resultStats.innerHTML =
    `<div><b>${d.win}</b>勝</div><div><b>${d.draw}</b>平</div>` +
    `<div><b>${d.loss}</b>負</div><div><b>${d.unbeaten}</b>電腦不敗</div>`;
  el.btnReview.textContent = G.blunderPly > 0 ? '查看致命失誤' : '覆盤檢討';
  openOverlay(el.overlay);
  el.btnAgain.focus({ preventScroll: true });
}

function mistakeNote(result, reason) {
  const blunders = G.history.filter(h => h.tag === 'blunder');
  const missed = G.history.filter(h => h.tag === 'missed');
  if (G.blunderPly > 0) {
    const h = G.history[G.blunderPly - 1];
    const tail = MODES[G.mode].exact
      ? '這之前你還能守和，這一步之後電腦已鎖定勝局。'
      : '這一步之後，電腦在搜尋深度內找到了必勝路線。';
    const extra = blunders.length > 1 ? `（全場共 ${blunders.length} 次致命失誤）` : '';
    return { cls: 'bad', html: `<b>致命失誤：第 ${G.blunderPly} 手 ${coord(h.i)}</b><br>${tail}${extra}` };
  }
  if (missed.length) {
    const h = missed[0];
    return { cls: '', html: `<b>錯失勝機：第 ${G.history.indexOf(h) + 1} 手 ${coord(h.i)}</b><br>當時你其實握有必勝路線。` };
  }
  if (reason === 'timeout') return { cls: '', html: '<b>沒有棋步失誤</b><br>這局是輸在時間，不是輸在棋力。' };
  if (result === 'draw' && G.mode === 'classic') {
    const s = Stats.data.streak;
    const next = BADGES.find(b => !Stats.data.badges.includes(b.id));
    const goal = next ? `　距離「${next.name}」：${Math.min(s, next.need)} / ${next.need}` : '';
    return { cls: 'good', html: `<b>全場零失誤</b><br>經典模式連續逼平 ${s} 場。${goal}` };
  }
  if (result === 'draw') return { cls: 'good', html: '<b>全場零失誤</b><br>每一步都守住了，電腦找不到破口。' };
  if (result === 'loss') return { cls: '', html: '<b>未偵測到單一致命失誤</b><br>電腦是在你的搜尋視野外慢慢布局的。' };
  return null;
}

function openOverlay(node) {
  node.classList.remove('closing');
  node.hidden = false;
}

function closeOverlay(node, instant = false) {
  if (node.hidden) return;
  if (instant) {
    node.hidden = true;
    return;
  }
  node.classList.add('closing');
  setTimeout(() => {
    node.hidden = true;
    node.classList.remove('closing');
  }, 220);
}

const prefs = Store.read(CONFIG.KEY_PREFS, { mode: 'classic', blitz: false, xray: false, sound: true, music: true, theme: 'light' });

const G = {
  mode: MODES[prefs.mode] ? prefs.mode : 'classic',
  blitz: !!prefs.blitz,
  xray: !!prefs.xray,
  sound: prefs.sound !== false,
  music: prefs.music !== false,
  audioReady: false,
  theme: prefs.theme === 'dark' ? 'dark' : 'light',
  st: Engine.initial(),
  over: false,
  busy: false,
  history: [],
  snaps: [],
  winLines: [],
  replay: null,
  blunderPly: -1,
  id: 0,
  turnStart: 0,
};

const initialValues = {};

function savePrefs() {
  Store.write(CONFIG.KEY_PREFS, { mode: G.mode, blitz: G.blitz, xray: G.xray, sound: G.sound, music: G.music, theme: G.theme });
}

function newGame() {
  G.id++;
  stopTimer();
  closeOverlay(el.overlay, true);
  G.st = Engine.initial();
  G.over = false;
  G.busy = false;
  G.history = [];
  G.snaps = [{ st: G.st, result: null, value: initialValues[G.mode] ?? null, movePos: -1 }];
  G.winLines = [];
  G.replay = null;
  G.blunderPly = -1;

  cells.forEach(c => {
    c.querySelectorAll('.piece, .ripple').forEach(n => n.remove());
  });
  clearCellMarks();
  syncCellStates();
  clearXray();
  el.board.classList.remove('finished', 'thinking');
  el.winOverlay.innerHTML = '';
  setDash(null);
  setEvalText(0.5, '均勢', '');
  updateChips();
  updateReplayButtons();
  renderLog();
  scheduleEval(0);
  beginTurn();
}

function beginTurn() {
  markDoomed();
  updateTurnUI();
  if (G.st.turn === CONFIG.AI) aiMove();
  else startTimer();
}

function ensureValue(k) {
  const snap = G.snaps[k];
  if (!snap || snap.value != null) return;
  const W = MODES[G.mode].win;
  if (snap.result === 'O') snap.value = W;
  else if (snap.result === 'X') snap.value = -W;
  else if (snap.result === 'draw') snap.value = 0;
  else snap.value = Engine.evaluate(G.mode, snap.st);
  if (k === 0) initialValues[G.mode] = snap.value;
}

function scheduleEval(k) {
  const id = G.id;
  requestAnimationFrame(() => setTimeout(() => {
    if (id !== G.id || !G.snaps[k]) return;
    ensureValue(k);
    if (G.replay == null && k === G.snaps.length - 1) setEval(G.snaps[k]);
  }, 0));
}

function commitMove(i, p, ai = null) {
  const r = Engine.step(G.mode, G.st, i, p);
  const spent = (p === CONFIG.HUMAN && G.blitz) ? (performance.now() - G.turnStart) / 1000 : null;

  if (r.removed >= 0) {
    removePieceAnimated(r.removed);
    Sound.vanish();
  }
  addPiece(i, p, true);
  Sound.place(p);
  if (p === CONFIG.HUMAN) clearXray();

  G.st = r.st;
  if (!r.rotated) syncCellStates();
  else cells[i].classList.remove('empty');

  const capDraw = !r.result && G.mode === 'infinity' && G.history.length + 1 >= CONFIG.INF_MAX_MOVES;
  const result = r.result || (capDraw ? 'draw' : null);
  let reason = capDraw ? 'cap' : null;
  if (r.rotated && r.result) reason = r.result === 'draw' ? 'double' : 'spin';

  G.history.push({ p, i, removed: r.removed, rotated: r.rotated, spent, tag: null, ai });
  G.snaps.push({
    st: r.st,
    result,
    value: null,
    movePos: r.rotated ? ringNext(i) : i,
  });
  renderLog();

  const id = G.id;
  const finish = () => {
    if (id !== G.id) return;
    if (result) {
      endGame(result === 'draw' ? 'draw' : result === CONFIG.HUMAN ? 'win' : 'loss', r.lines, reason);
      return;
    }
    scheduleEval(G.snaps.length - 1);
    beginTurn();
  };

  if (r.rotated) {
    G.busy = true;
    setPlayable();
    setStatus('<span class="hint spin">漩渦旋轉中…</span>');
    setTimeout(() => {
      if (id !== G.id) return;
      spinRing(() => {
        if (id !== G.id) return;
        G.busy = false;
        finish();
      });
    }, CONFIG.SPIN_DELAY);
  } else {
    finish();
  }
}

function onCellClick(i) {
  Sound.unlock();
  if (G.over || G.busy || G.st.turn !== CONFIG.HUMAN) return;
  if (G.st.b[i]) {
    cells[i].classList.remove('shake');
    void cells[i].offsetWidth;
    cells[i].classList.add('shake');
    return;
  }
  stopTimer();
  commitMove(i, CONFIG.HUMAN);
}

function aiMove() {
  G.busy = true;
  setPlayable();
  el.board.classList.add('thinking');
  setTimerIdle();
  const id = G.id;
  const delay = randInt(CONFIG.AI_DELAY_MIN, CONFIG.AI_DELAY_MAX);
  const t0 = performance.now();

  setTimeout(() => {
    if (id !== G.id) return;
    const res = Engine.analyze(G.mode, G.st);
    if (G.xray) showXray(res);
    setDash(res);

    setTimeout(() => {
      if (id !== G.id) return;
      G.busy = false;
      el.board.classList.remove('thinking');
      commitMove(res.move, CONFIG.AI, { nodes: res.nodes, prunes: res.prunes, ms: res.ms });
      if (G.xray && G.mode !== 'vortex') settleXray(res.move);
    }, Math.max(0, delay - (performance.now() - t0)));
  }, 24);
}

function analyzeMistakes() {
  G.snaps.forEach((_, k) => ensureValue(k));
  const W = MODES[G.mode].win;
  const exact = MODES[G.mode].exact;
  const lossX = v => (exact ? v > 0 : v >= W - 60);
  const winX = v => (exact ? v < 0 : v <= -(W - 60));
  G.blunderPly = -1;
  G.history.forEach((h, idx) => {
    h.tag = null;
    if (h.p !== CONFIG.HUMAN) return;
    const before = G.snaps[idx].value;
    const after = G.snaps[idx + 1].value;
    if (!lossX(before) && lossX(after)) {
      h.tag = 'blunder';
      if (G.blunderPly < 0) G.blunderPly = idx + 1;
    } else if (winX(before) && !winX(after)) {
      h.tag = 'missed';
    }
  });
}

function endGame(result, lines, reason) {
  G.over = true;
  G.busy = false;
  stopTimer();
  setTimerIdle();
  markDoomed();
  el.board.classList.remove('thinking');
  el.board.classList.add('finished');

  const unlocked = Stats.record(result, G.mode);
  Music.duck();
  renderStats(result);
  updateTurnUI();

  G.winLines = lines || [];
  if (G.winLines.length) {
    markWinPieces(G.winLines);
    drawWinLines(G.winLines);
  }

  if (result === 'win') {
    Sound.win();
    setStatus('你贏了！');
  } else if (result === 'loss') {
    Sound.lose();
    setStatus(reason === 'timeout' ? '時間到 · 電腦獲勝' : '電腦獲勝');
  } else {
    Sound.draw();
    setStatus(reason === 'double' ? '雙方同時連線 · 平手' : '平手');
  }

  analyzeMistakes();
  if (reason === 'timeout') setEvalText(0, '超時判負', 'ai');
  else setEval(G.snaps[G.snaps.length - 1]);
  renderLog();
  updateReplayButtons();

  const id = G.id;
  setTimeout(() => {
    if (id === G.id && G.over) showResult(result, reason, unlocked);
  }, G.winLines.length ? 950 : 500);
}

function updateReplayButtons() {
  const N = G.snaps.length - 1;
  const cur = G.replay ?? N;
  el.btnPrev.disabled = !G.over || cur <= 0;
  el.btnNext.disabled = !G.over || cur >= N;
}

function renderSnapshot(k) {
  const N = G.snaps.length - 1;
  const snap = G.snaps[k];
  clearXray();
  clearCellMarks();
  el.winOverlay.innerHTML = '';
  cells.forEach((c, i) => {
    c.querySelectorAll('.piece, .ripple').forEach(n => n.remove());
    const v = snap.st.b[i];
    if (v) addPiece(i, v, false);
    c.classList.toggle('empty', !v);
  });
  el.board.classList.toggle('finished', k === N);
  if (k === N && G.winLines.length) {
    markWinPieces(G.winLines);
    drawWinLines(G.winLines, true);
  }
  if (k > 0 && snap.movePos >= 0) {
    const h = G.history[k - 1];
    const c = cells[snap.movePos];
    if (h.tag === 'blunder') {
      c.classList.add('blunder-cell');
      c.querySelector('.cell-tag').textContent = '致命失誤';
    } else {
      c.classList.add('last-move');
    }
  }
}

function enterReplay(k) {
  if (!G.over || !G.history.length) return;
  const N = G.snaps.length - 1;
  k = clamp(k, 0, N);
  G.replay = k;
  renderSnapshot(k);
  renderLog();
  updateReplayButtons();
  const snap = G.snaps[k];
  ensureValue(k);
  setEval(snap);
  const h = G.history[k - 1];
  setDash(h && h.ai);
  if (k === N) {
    setStatus(`終局 · 共 ${N} 手 · <span class="hint spin">← → 覆盤</span>`);
  } else if (k === 0) {
    setStatus(`覆盤 · 開局 · 0 / ${N}`);
  } else {
    const tag = h.tag === 'blunder'
      ? ' · <span class="hint bad">致命失誤</span>'
      : h.tag === 'missed' ? ' · <span class="hint">錯失勝機</span>' : '';
    setStatus(`覆盤 · 第 ${k} / ${N} 手${tag}`);
  }
}

function stepReplay(d) {
  if (!G.over) return;
  const N = G.snaps.length - 1;
  enterReplay((G.replay ?? N) + d);
}

let timerRAF = 0;
function startTimer() {
  G.turnStart = performance.now();
  el.timer.classList.toggle('show', G.blitz);
  if (!G.blitz || G.over) return;
  stopTimer();
  el.timer.classList.remove('idle', 'urgent');
  const id = G.id;
  let lastSec = Math.ceil(CONFIG.BLITZ_MS / 1000) + 1;

  const loop = () => {
    if (id !== G.id || G.over || G.busy || G.st.turn !== CONFIG.HUMAN || !G.blitz) return;
    const left = CONFIG.BLITZ_MS - (performance.now() - G.turnStart);
    el.timerFill.style.transform = `scaleX(${Math.max(0, left / CONFIG.BLITZ_MS)})`;
    el.timerText.textContent = `${Math.max(0, left / 1000).toFixed(1)}s`;
    el.timer.classList.toggle('urgent', left < 2000);
    const sec = Math.ceil(left / 1000);
    if (sec < lastSec && sec > 0) {
      lastSec = sec;
      if (sec <= 3) Sound.tick(sec <= 2);
    }
    if (left <= 0) {
      onTimeout();
      return;
    }
    timerRAF = requestAnimationFrame(loop);
  };
  timerRAF = requestAnimationFrame(loop);
}

function stopTimer() {
  if (timerRAF) cancelAnimationFrame(timerRAF);
  timerRAF = 0;
}

function setTimerIdle() {
  el.timer.classList.toggle('show', G.blitz);
  el.timer.classList.add('idle');
  el.timer.classList.remove('urgent');
  el.timerFill.style.transform = 'scaleX(1)';
  el.timerText.textContent = `${(CONFIG.BLITZ_MS / 1000).toFixed(1)}s`;
}

function onTimeout() {
  stopTimer();
  el.timerFill.style.transform = 'scaleX(0)';
  el.timerText.textContent = '0.0s';
  endGame('loss', null, 'timeout');
}

function setMode(mode) {
  if (mode === G.mode || !MODES[mode]) return;
  G.mode = mode;
  Music.setTheme(mode);
  savePrefs();
  newGame();
  const msg = {
    classic: '已切換：經典不敗模式',
    infinity: '已切換：動態消失模式（每方最多 3 顆）',
    vortex: '已切換：漩渦旋轉模式（每回合外圈旋轉）',
  };
  toast(msg[mode]);
}

function setBlitz(on) {
  G.blitz = on;
  savePrefs();
  updateChips();
  if (on) {
    if (!G.over && !G.busy && G.st.turn === CONFIG.HUMAN) startTimer();
    else setTimerIdle();
  } else {
    stopTimer();
    el.timer.classList.remove('show');
  }
  toast(on ? '極速限時開啟：每步 5 秒' : '極速限時關閉');
}

function setXray(on) {
  G.xray = on;
  savePrefs();
  updateChips();
  if (!on) clearXray();
  toast(on ? 'AI 透視開啟：電腦思考時顯示各格分數' : 'AI 透視關閉');
}

function toggleSound() {
  G.sound = !G.sound;
  G.audioReady = true;
  if (G.sound) {
    Sound.setEnabled(true, true);
    Music.resume();
  } else {
    Music.pause();
    Sound.setEnabled(false);
  }
  savePrefs();
  updateChips();
  toast(G.sound ? '音效已開啟' : '已靜音（含背景音樂）');
}

function toggleMusic() {
  G.music = !G.music;
  G.audioReady = true;
  Music.set(G.music, G.sound);
  savePrefs();
  updateChips();
  if (!G.music) toast('背景音樂關閉');
  else toast(G.sound ? '背景音樂開啟' : '背景音樂已開啟，目前為靜音狀態（按 M 取消）');
}

function unlockAudio() {
  if (G.audioReady) return;
  G.audioReady = true;
  if (!G.sound) return;
  Sound.unlock();
  if (G.music) Music.resume();
}

function toggleTheme() {
  G.theme = G.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  savePrefs();
  toast(G.theme === 'dark' ? '深霧藍夜間模式' : '寶寶藍日間模式');
}

function openRules() {
  openOverlay(el.rules);
  el.btnRulesClose.focus({ preventScroll: true });
}

function bindEvents() {
  el.modeSwitch.querySelectorAll('.seg').forEach(b =>
    b.addEventListener('click', () => {
      Sound.unlock();
      setMode(b.dataset.mode);
    }));
  el.optBlitz.addEventListener('change', () => setBlitz(el.optBlitz.checked));
  el.optXray.addEventListener('change', () => setXray(el.optXray.checked));
  el.btnSound.addEventListener('click', toggleSound);
  el.btnMusic.addEventListener('click', toggleMusic);
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);
  document.addEventListener('visibilitychange', () => {
    if (!G.audioReady || !G.sound) return;
    if (document.hidden) Music.pause();
    else Music.resume();
  });
  el.btnTheme.addEventListener('click', toggleTheme);
  el.btnRules.addEventListener('click', openRules);
  el.btnRulesClose.addEventListener('click', () => closeOverlay(el.rules));
  el.rules.addEventListener('click', e => { if (e.target === el.rules) closeOverlay(el.rules); });
  el.badgePill.addEventListener('click', () => {
    const b = Stats.topBadge();
    if (b) toast(`${b.name}｜${b.desc}`);
  });

  el.btnRestart.addEventListener('click', () => {
    Sound.unlock();
    newGame();
  });
  el.btnPrev.addEventListener('click', () => stepReplay(-1));
  el.btnNext.addEventListener('click', () => stepReplay(1));
  el.log.addEventListener('click', e => {
    const li = e.target.closest('li[data-k]');
    if (!li) return;
    if (!G.over) {
      toast('對局結束後即可點選覆盤');
      return;
    }
    enterReplay(Number(li.dataset.k));
  });

  let resetArmed = 0;
  el.btnReset.addEventListener('click', () => {
    if (!resetArmed) {
      el.btnReset.classList.add('confirm');
      el.btnReset.textContent = '再按一次確認';
      resetArmed = setTimeout(() => {
        resetArmed = 0;
        el.btnReset.classList.remove('confirm');
        el.btnReset.textContent = '重置戰績';
      }, 2600);
      return;
    }
    clearTimeout(resetArmed);
    resetArmed = 0;
    el.btnReset.classList.remove('confirm');
    el.btnReset.textContent = '重置戰績';
    Stats.reset();
    renderStats();
    toast('戰績、連平與徽章已重置');
  });

  el.btnAgain.addEventListener('click', () => newGame());
  el.btnReview.addEventListener('click', () => {
    closeOverlay(el.overlay);
    enterReplay(G.blunderPly > 0 ? G.blunderPly : G.snaps.length - 1);
  });
  el.overlay.addEventListener('click', e => { if (e.target === el.overlay) closeOverlay(el.overlay); });

  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (!el.rules.hidden) {
      if (k === 'escape' || k === 'h' || k === '?') closeOverlay(el.rules);
      return;
    }
    if (!el.overlay.hidden) {
      if (k === 'escape') closeOverlay(el.overlay);
      else if (k === 'r') newGame();
      return;
    }
    if (/^[1-9]$/.test(k)) {
      onCellClick(Number(k) - 1);
      return;
    }
    if (k in KEYMAP) {
      onCellClick(KEYMAP[k]);
      return;
    }
    switch (k) {
      case 'r': Sound.unlock(); newGame(); break;
      case 'x': setXray(!G.xray); break;
      case 'm': toggleSound(); break;
      case 'b': toggleMusic(); break;
      case 't': toggleTheme(); break;
      case 'h':
      case '?': openRules(); break;
      case 'arrowleft':
        if (G.over) { e.preventDefault(); stepReplay(-1); }
        break;
      case 'arrowright':
        if (G.over) { e.preventDefault(); stepReplay(1); }
        break;
      case 'home':
        if (G.over) { e.preventDefault(); enterReplay(0); }
        break;
      case 'end':
        if (G.over) { e.preventDefault(); enterReplay(G.snaps.length - 1); }
        break;
      default: break;
    }
  });

  let rz = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      const N = G.snaps.length - 1;
      if (G.over && G.winLines.length && (G.replay ?? N) === N) drawWinLines(G.winLines, true);
    }, 80);
  });
}

function init() {
  applyTheme();
  buildBoard();
  buildVortexRing();
  Stats.load();
  renderStats();
  Sound.setEnabled(G.sound);
  Music.setTheme(G.mode);
  Music.set(G.music, false);
  bindEvents();
  newGame();
}

init();
