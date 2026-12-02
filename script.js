/* =========================================================
 * 1142959_HW06 — 井字棋 Tic-Tac-Toe
 * ---------------------------------------------------------
 *  §0 常數與工具
 *  §1 經典模式 AI：完整 Minimax + Alpha-Beta + 深度權重 + 陷阱偏好
 *  §2 動態消失模式 AI：限深 Minimax + Alpha-Beta + 啟發式評分
 *  §3 Web Audio 合成音效
 *  §4 戰績與偏好（localStorage）
 *  §5 UI 元件與渲染
 *  §6 遊戲流程控制
 *  §7 事件綁定與初始化
 * ========================================================= */
'use strict';

/* =========================================================
 * §0 常數與工具
 * ========================================================= */
const CONFIG = {
  HUMAN: 'X',                 // 玩家先手
  AI: 'O',                    // 電腦後手
  MAX_PIECES: 3,              // 動態消失模式：每方場上最多 3 顆
  BLITZ_MS: 5000,             // 極速限時：每步 5 秒
  AI_DELAY_MIN: 300,          // 電腦思考延遲（ms）
  AI_DELAY_MAX: 450,
  INF_DEPTH: 8,               // 動態消失模式搜尋深度（ply）
  INF_MAX_MOVES: 60,          // 動態消失模式總手數上限 → 判和
  KEY_STATS: '1142959_HW06.stats',
  KEY_PREFS: '1142959_HW06.prefs',
};

// 8 條連線
const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
// 每一格所屬的連線（加速勝負判定）
const LINES_OF = Array.from({ length: 9 }, (_, i) => LINES.filter(l => l.includes(i)));
// 位置權重：中心 3 > 角落 2 > 邊 1
const POS_WEIGHT = [2, 1, 2, 1, 3, 1, 2, 1, 2];
// 搜尋順序：中心 → 角 → 邊（好的順序能讓 Alpha-Beta 剪更多枝）
const MOVE_ORDER = [4, 0, 2, 6, 8, 1, 3, 5, 7];

const other = p => (p === 'X' ? 'O' : 'X');
const coord = i => 'ABC'[i % 3] + (Math.floor(i / 3) + 1);   // 欄 A–C、列 1–3
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

/** 找出整盤的勝者與連線 */
function findWin(board) {
  for (const line of LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { player: board[a], line };
    }
  }
  return null;
}
/** 只檢查剛落下的格子 i 是否讓 p 連線（搜尋中使用，較快） */
function isWinAt(board, i, p) {
  for (const l of LINES_OF[i]) {
    if (board[l[0]] === p && board[l[1]] === p && board[l[2]] === p) return true;
  }
  return false;
}


/* =========================================================
 * §1 經典模式 AI（3×3 完整搜尋 → 數學上 100% 不敗）
 *   分數（電腦 O 視角）：
 *     O 勝 = WIN − depth（越快贏越高）
 *     X 勝 = depth − WIN（越晚輸越好）
 *     和局 = 0
 *   同分 tie-break：陷阱數（玩家有幾種回應會直接輸）> 雙殺數 > 位置權重
 * ========================================================= */
const ClassicAI = (() => {
  const WIN = 100;
  let nodes = 0;
  let countFilled0 = 0;   // 根節點時棋盤已有的棋子數（用來判斷滿盤）

  function search(b, turn, depth, alpha, beta, last) {
    nodes++;
    if (last >= 0 && isWinAt(b, last, other(turn))) {
      return other(turn) === 'O' ? WIN - depth : depth - WIN;
    }
    if (depth + countFilled0 >= 9) return 0;     // 棋盤已滿

    if (turn === 'O') {                          // MAX：電腦
      let best = -Infinity;
      for (const i of MOVE_ORDER) {
        if (b[i]) continue;
        b[i] = 'O';
        const s = search(b, 'X', depth + 1, alpha, beta, i);
        b[i] = null;
        if (s > best) best = s;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;                // β 剪枝
      }
      return best;
    }
    let best = Infinity;                         // MIN：玩家
    for (const i of MOVE_ORDER) {
      if (b[i]) continue;
      b[i] = 'X';
      const s = search(b, 'O', depth + 1, alpha, beta, i);
      b[i] = null;
      if (s < best) best = s;
      if (best < beta) beta = best;
      if (alpha >= beta) break;                  // α 剪枝
    }
    return best;
  }

  /** 雙殺數：落在 i 後，O 形成「兩子＋一空」的線有幾條 */
  function forkBonus(b, i) {
    b[i] = 'O';
    let n = 0;
    for (const l of LINES) {
      let o = 0, e = 0;
      for (const k of l) { if (b[k] === 'O') o++; else if (!b[k]) e++; }
      if (o === 2 && e === 1) n++;
    }
    b[i] = null;
    return n >= 2 ? 6 : n * 2;
  }

  /** 陷阱數：落在 i 後，玩家有幾種回應會讓電腦形成必勝 */
  function trapCount(b, i) {
    b[i] = 'O';
    let traps = 0;
    if (!isWinAt(b, i, 'O')) {
      for (let r = 0; r < 9; r++) {
        if (b[r]) continue;
        b[r] = 'X';
        if (!isWinAt(b, r, 'X')) {
          const s = search(b, 'O', 2, -Infinity, Infinity, r);
          if (s > 0) traps++;
        }
        b[r] = null;
      }
    }
    b[i] = null;
    return traps;
  }

  /** 分析目前盤面：回傳每個空格的精確 Minimax 分數與最佳落點 */
  function analyze(board) {
    const t0 = performance.now();
    const b = board.slice();
    countFilled0 = b.filter(Boolean).length;
    nodes = 0;
    const scores = {};
    // 每個根節點用完整視窗搜尋 → 分數為精確值（X-Ray 才能正確顯示）
    for (const i of MOVE_ORDER) {
      if (b[i]) continue;
      b[i] = 'O';
      scores[i] = search(b, 'X', 1, -Infinity, Infinity, i);
      b[i] = null;
    }
    const searched = nodes;

    const top = Math.max(...Object.values(scores));
    let best = -1, bestKey = -Infinity;
    for (const k of Object.keys(scores)) {
      const i = Number(k);
      if (scores[i] !== top) continue;
      const key = trapCount(b, i) * 10 + forkBonus(b, i) + POS_WEIGHT[i] + Math.random() * 0.5;
      if (key > bestKey) { bestKey = key; best = i; }
    }
    return {
      move: best, scores, nodes: searched,
      ms: performance.now() - t0, win: WIN, depth: 9 - countFilled0, kind: 'classic',
    };
  }

  return { analyze, WIN };
})();


/* =========================================================
 * §2 動態消失模式 AI（Infinity）
 *   規則：每方最多 3 顆；滿 3 顆時再落子，最早的那顆（FIFO 隊首）先移除。
 *   搜尋：限深 Minimax（預設 8 ply）+ Alpha-Beta + 走法排序
 *   評分：勝 = WIN − ply；非終局用啟發式（連線潛力、即將消失棋子打折、中心、威脅數）
 * ========================================================= */
const InfinityAI = (() => {
  const WIN = 1000;
  let nodes = 0;
  let maxDepth = CONFIG.INF_DEPTH;

  /** 套用一步（可還原），回傳被移除的格子或 -1 */
  function apply(st, i, p) {
    const q = st.q[p];
    let removed = -1;
    if (q.length >= CONFIG.MAX_PIECES) {
      removed = q.shift();
      st.board[removed] = null;
    }
    st.board[i] = p;
    q.push(i);
    return removed;
  }
  function undo(st, i, p, removed) {
    st.q[p].pop();
    st.board[i] = null;
    if (removed >= 0) {
      st.board[removed] = p;
      st.q[p].unshift(removed);
    }
  }

  /** p 下一手能直接獲勝的格子數（已考慮自己最舊棋子會消失） */
  function countThreats(st, p) {
    let n = 0;
    for (let c = 0; c < 9; c++) {
      if (st.board[c]) continue;
      const r = apply(st, c, p);
      if (isWinAt(st.board, c, p)) n++;
      undo(st, c, p, r);
    }
    return n;
  }

  /** 啟發式局面評分（O 視角）；toMove = 下一手輪到誰 */
  function evaluate(st, toMove) {
    const b = st.board;
    const oDoom = st.q.O.length >= CONFIG.MAX_PIECES ? st.q.O[0] : -1;
    const xDoom = st.q.X.length >= CONFIG.MAX_PIECES ? st.q.X[0] : -1;
    let s = 0;

    for (const l of LINES) {
      let o = 0, x = 0, od = false, xd = false;
      for (const k of l) {
        if (b[k] === 'O') { o++; if (k === oDoom) od = true; }
        else if (b[k] === 'X') { x++; if (k === xDoom) xd = true; }
      }
      if (o && x) continue;                       // 被封死的線沒有價值
      if (o === 2) s += od ? 6 : 24;              // 含即將消失的棋子 → 打折
      else if (o === 1) s += od ? 1 : 4;
      if (x === 2) s -= xd ? 6 : 24;
      else if (x === 1) s -= xd ? 1 : 4;
    }
    if (b[4] === 'O') s += 6; else if (b[4] === 'X') s -= 6;

    // 威脅：輪到的一方若有直接勝點 ≈ 勝；對手有 2 個以上勝點 ≈ 擋不住
    const oT = countThreats(st, 'O');
    const xT = countThreats(st, 'X');
    if (toMove === 'O') {
      if (oT > 0) s += 400; else if (xT >= 2) s -= 300; else s -= xT * 30;
    } else {
      if (xT > 0) s -= 400; else if (oT >= 2) s += 300; else s += oT * 30;
    }
    return s;
  }

  /** 走法排序：致勝 > 阻擋 > 位置權重 */
  function orderMoves(st, p) {
    const list = [];
    const opp = other(p);
    for (const i of MOVE_ORDER) {
      if (st.board[i]) continue;
      let pri = POS_WEIGHT[i];
      let r = apply(st, i, p);
      if (isWinAt(st.board, i, p)) pri += 100;
      undo(st, i, p, r);
      r = apply(st, i, opp);
      if (isWinAt(st.board, i, opp)) pri += 50;
      undo(st, i, opp, r);
      list.push([i, pri]);
    }
    list.sort((a, b) => b[1] - a[1]);
    return list.map(e => e[0]);
  }

  function search(st, turn, depth, alpha, beta) {
    nodes++;
    if (depth >= maxDepth) return evaluate(st, turn);
    const moves = orderMoves(st, turn);
    const maximizing = turn === 'O';
    let best = maximizing ? -Infinity : Infinity;

    for (const i of moves) {
      const r = apply(st, i, turn);
      let s;
      if (isWinAt(st.board, i, turn)) {
        s = maximizing ? WIN - (depth + 1) : -(WIN - (depth + 1));
      } else {
        s = search(st, other(turn), depth + 1, alpha, beta);
      }
      undo(st, i, turn, r);

      if (maximizing) {
        if (s > best) best = s;
        if (best > alpha) alpha = best;
      } else {
        if (s < best) best = s;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;                   // Alpha-Beta 剪枝
    }
    return best;
  }

  function analyze(board, queues, depth = CONFIG.INF_DEPTH) {
    const t0 = performance.now();
    maxDepth = depth;
    nodes = 0;
    const st = { board: board.slice(), q: { X: queues.X.slice(), O: queues.O.slice() } };
    const scores = {};

    for (const i of orderMoves(st, 'O')) {
      const r = apply(st, i, 'O');
      scores[i] = isWinAt(st.board, i, 'O')
        ? WIN - 1
        : search(st, 'X', 1, -Infinity, Infinity);   // 完整視窗 → 每格精確分數
      undo(st, i, 'O', r);
    }

    // 同分時：偏好製造更多威脅 + 中心/角落
    const top = Math.max(...Object.values(scores));
    let best = -1, bestKey = -Infinity;
    for (const k of Object.keys(scores)) {
      const i = Number(k);
      if (scores[i] !== top) continue;
      const r = apply(st, i, 'O');
      const key = countThreats(st, 'O') * 5 + POS_WEIGHT[i] + Math.random() * 0.5;
      undo(st, i, 'O', r);
      if (key > bestKey) { bestKey = key; best = i; }
    }
    return {
      move: best, scores, nodes,
      ms: performance.now() - t0, win: WIN, depth: maxDepth, kind: 'infinity',
    };
  }

  return { analyze, WIN };
})();


/* =========================================================
 * §3 Web Audio API 合成音效（無外部音檔）
 * ========================================================= */
const Sound = (() => {
  let ctx = null, master = null, enabled = true;

  function ensure() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      // 輕微低通，讓聲音柔和
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 5200;
      master.connect(lp);
      lp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  /** 單一音：快速起音 + 指數衰減，可選滑音 */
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
    get enabled() { return enabled; },
    setEnabled(v, fromGesture = false) { enabled = v; if (v && fromGesture) ensure(); },
    unlock() { ensure(); },
    // 落子：清脆主音 + 泛音 + 低頻「木頭感」
    place(p) {
      const f = p === 'X' ? 880 : 659.25;
      tone({ freq: f, dur: 0.22, vol: 0.2 });
      tone({ freq: f * 2, type: 'triangle', dur: 0.08, vol: 0.05 });
      tone({ freq: f / 2, dur: 0.12, vol: 0.09, glide: f / 2.4 });
    },
    // 即將消失：高音雙響微光
    warn() {
      tone({ freq: 1318.5, dur: 0.12, vol: 0.05 });
      tone({ freq: 1760, start: 0.09, dur: 0.16, vol: 0.04 });
    },
    // 棋子消失：下滑音
    vanish() { tone({ freq: 740, glide: 220, dur: 0.38, vol: 0.08, type: 'triangle' }); },
    // 倒數滴答
    tick(urgent) {
      tone({ freq: urgent ? 1480 : 1046.5, type: 'triangle', dur: 0.05, vol: urgent ? 0.1 : 0.06, attack: 0.002 });
    },
    // 勝利：大三和弦琶音
    win() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, k) =>
        tone({ freq: f, type: 'triangle', start: k * 0.09, dur: 0.7, vol: 0.12 }));
    },
    // 落敗：小調下行
    lose() {
      [440, 349.23, 293.66].forEach((f, k) =>
        tone({ freq: f, start: k * 0.16, dur: 0.6, vol: 0.11 }));
    },
    // 和局：掛留和弦
    draw() {
      [523.25, 698.46, 783.99].forEach((f, k) =>
        tone({ freq: f, type: 'sine', start: k * 0.07, dur: 0.6, vol: 0.09 }));
    },
  };
})();


/* =========================================================
 * §4 戰績與偏好（localStorage）
 * ========================================================= */
const Store = {
  read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
    } catch { return { ...fallback }; }
  },
  write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 隱私模式等情況忽略 */ }
  },
};

const Stats = {
  data: { win: 0, draw: 0, loss: 0, unbeaten: 0 },
  load() { this.data = Store.read(CONFIG.KEY_STATS, { win: 0, draw: 0, loss: 0, unbeaten: 0 }); },
  record(result) {
    this.data[result]++;
    if (result !== 'win') this.data.unbeaten++;   // 電腦未輸即計入「不敗」
    Store.write(CONFIG.KEY_STATS, this.data);
  },
  reset() {
    this.data = { win: 0, draw: 0, loss: 0, unbeaten: 0 };
    Store.write(CONFIG.KEY_STATS, this.data);
  },
};


/* =========================================================
 * §5 UI 元件與渲染
 * ========================================================= */
const $ = id => document.getElementById(id);
const el = {
  board: $('board'), boardWrap: $('boardWrap'), winOverlay: $('winOverlay'),
  status: $('status'), tagX: $('tagX'), tagO: $('tagO'),
  timer: $('timer'), timerFill: $('timerFill'), timerText: $('timerText'),
  xrayInfo: $('xrayInfo'),
  modeSwitch: $('modeSwitch'), optBlitz: $('optBlitz'), optXray: $('optXray'), btnSound: $('btnSound'),
  chipMode: $('chipMode'), chipBlitz: $('chipBlitz'), chipXray: $('chipXray'),
  stWin: $('stWin'), stDraw: $('stDraw'), stLoss: $('stLoss'), stUnbeaten: $('stUnbeaten'),
  log: $('log'), logMode: $('logMode'),
  btnRestart: $('btnRestart'), btnReset: $('btnReset'),
  overlay: $('overlay'), resultIcon: $('resultIcon'), resultTitle: $('resultTitle'),
  resultDesc: $('resultDesc'), resultStats: $('resultStats'), btnAgain: $('btnAgain'), btnClose: $('btnClose'),
  toast: $('toast'),
};
const cells = [];

const SVG_X = '<svg class="mark x" viewBox="0 0 100 100"><path d="M29 29 L71 71" pathLength="100"/><path class="second" d="M71 29 L29 71" pathLength="100"/></svg>';
const SVG_O = '<svg class="mark o" viewBox="0 0 100 100"><circle cx="50" cy="50" r="23" pathLength="100"/></svg>';
const SVG_GHOST = '<svg viewBox="0 0 100 100"><path d="M29 29 L71 71M71 29 L29 71"/></svg>';

/** 建立 9 個格子 */
function buildBoard() {
  el.board.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'cell empty';
    c.dataset.i = i;
    c.setAttribute('role', 'gridcell');
    c.setAttribute('aria-label', `${coord(i)} 空格`);
    c.innerHTML = `<span class="cell-ghost">${SVG_GHOST}</span><span class="score"></span><span class="fade-tag">即將消失</span>`;
    c.addEventListener('click', () => onCellClick(i));
    el.board.appendChild(c);
    cells.push(c);
  }
}

function addPiece(i, p) {
  const c = cells[i];
  c.querySelector('.piece')?.remove();
  const piece = document.createElement('div');
  piece.className = 'piece';
  piece.innerHTML = p === 'X' ? SVG_X : SVG_O;
  c.appendChild(piece);
  c.classList.remove('empty');
  c.setAttribute('aria-label', `${coord(i)} ${p === 'X' ? '玩家 X' : '電腦 O'}`);
  // 水波紋（兩圈）
  for (const extra of ['', ' r2']) {
    const rp = document.createElement('span');
    rp.className = `ripple ${p.toLowerCase()}${extra}`;
    rp.addEventListener('animationend', () => rp.remove());
    c.appendChild(rp);
  }
}

function removePiece(i, animated = true) {
  const c = cells[i];
  const piece = c.querySelector('.piece');
  c.classList.remove('doomed', 'doomed-x', 'doomed-o');
  c.classList.add('empty');
  c.setAttribute('aria-label', `${coord(i)} 空格`);
  if (!piece) return;
  if (!animated) { piece.remove(); return; }
  piece.classList.add('vanishing');
  piece.addEventListener('animationend', () => piece.remove(), { once: true });
  setTimeout(() => piece.remove(), 600);           // 保險：動畫事件未觸發時仍移除
}

/** 動態消失：標記輪到的一方最早的棋子 */
function markDoomed() {
  cells.forEach(c => c.classList.remove('doomed', 'doomed-x', 'doomed-o'));
  if (G.mode !== 'infinity' || G.over) return -1;
  const q = G.queues[G.turn];
  if (q.length < CONFIG.MAX_PIECES) return -1;
  const i = q[0];
  cells[i].classList.add('doomed', `doomed-${G.turn.toLowerCase()}`);
  Sound.warn();
  return i;
}

function setPlayable() {
  const ok = !G.over && !G.busy && G.turn === CONFIG.HUMAN;
  el.board.classList.toggle('playable', ok);
}

function setStatus(html) { el.status.innerHTML = html; }

function updateTurnUI() {
  el.tagX.classList.toggle('active', !G.over && G.turn === 'X');
  el.tagO.classList.toggle('active', !G.over && G.turn === 'O');
  setPlayable();
  if (G.over) return;
  if (G.turn === CONFIG.HUMAN) {
    const q = G.queues.X;
    if (G.mode === 'infinity' && q.length >= CONFIG.MAX_PIECES) {
      setStatus(`輪到你 · <span class="hint">${coord(q[0])} 將消失</span>`);
    } else {
      setStatus('輪到你落子');
    }
  } else {
    setStatus('電腦思考中<span class="dots"><i></i><i></i><i></i></span>');
  }
}

function modeLabel() {
  return (G.mode === 'classic' ? '經典' : '動態消失') + ' · ' + (G.blitz ? '限時 5s' : '一般');
}

function updateChips() {
  el.chipMode.innerHTML = G.mode === 'classic'
    ? '經典不敗<span class="chip-en"> Classic</span>'
    : '動態消失<span class="chip-en"> Infinity</span>';
  el.chipBlitz.hidden = !G.blitz;
  document.body.classList.toggle('blitz-on', G.blitz);
  document.body.classList.toggle('xray-on', G.xray);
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
}

function renderStats(bump) {
  const d = Stats.data;
  const map = { win: el.stWin, draw: el.stDraw, loss: el.stLoss, unbeaten: el.stUnbeaten };
  for (const k in map) {
    map[k].textContent = d[k];
    if (bump && (k === bump || (k === 'unbeaten' && bump !== 'win'))) {
      map[k].classList.remove('bump');
      void map[k].offsetWidth;                    // 重新觸發動畫
      map[k].classList.add('bump');
    }
  }
}

function renderLog() {
  if (!G.history.length) {
    el.log.innerHTML = '<li class="empty">尚未落子 · 你是先手 X</li>';
    return;
  }
  el.log.innerHTML = G.history.map(h => {
    const rm = h.removed >= 0 ? `<span class="rm">−${coord(h.removed)}</span>` : '';
    const t = h.spent != null ? `<span class="t">${h.spent.toFixed(1)}s</span>` : '';
    return `<li><span class="n">${h.n}.</span><span class="who ${h.p.toLowerCase()}">${h.p}</span>` +
           `<span class="pos">${coord(h.i)}</span>${rm}${t}</li>`;
  }).join('');
  const last = el.log.lastElementChild;
  if (last) {
    el.log.scrollTop = el.log.scrollHeight;
    el.log.scrollLeft = el.log.scrollWidth;
  }
}

/* --- X-Ray：在空格上顯示 Minimax 分數 --- */
function scoreTag(s, win) {
  const plies = win - Math.abs(s);
  if (s >= win - 60) return { cls: 'good', label: `必勝·${plies}手` };
  if (s <= -(win - 60)) return { cls: 'bad', label: `必敗·${plies}手` };
  if (s === 0 && G.mode === 'classic') return { cls: '', label: '和局' };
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
  const bestS = res.scores[res.move];
  el.xrayInfo.hidden = false;
  el.xrayInfo.innerHTML =
    `<b>AI 評估</b> 最佳 ${coord(res.move)}（${bestS > 0 ? '+' : ''}${bestS}）· ` +
    `${res.nodes.toLocaleString()} 節點 · ${res.ms.toFixed(1)} ms · ` +
    (res.kind === 'classic' ? '完整搜尋' : `限深 ${res.depth}`) + ' · α-β' +
    '<span class="xr-note">分數為電腦 O 視角：正分對電腦有利、負分對玩家有利</span>';
}

/** AI 落子後：被選中的格子分數縮到角落，其餘標為舊評估 */
function settleXray(move) {
  cells.forEach((c, i) => {
    const s = c.querySelector('.score');
    if (!s.classList.contains('show')) return;
    if (i === move) s.classList.add('chosen');
    else if (G.board[i]) s.className = 'score';  // 已被占據（例如舊棋子）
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

/* --- 勝利連線 --- */
function drawWinLine(line, p, instant = false) {
  const wrap = el.boardWrap.getBoundingClientRect();
  const a = cells[line[0]].getBoundingClientRect();
  const b = cells[line[2]].getBoundingClientRect();
  const ax = a.left + a.width / 2 - wrap.left, ay = a.top + a.height / 2 - wrap.top;
  const bx = b.left + b.width / 2 - wrap.left, by = b.top + b.height / 2 - wrap.top;
  // 兩端各延伸一點，讓線條超出棋子
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const ext = a.width * 0.3;
  const x1 = ax - dx / len * ext, y1 = ay - dy / len * ext;
  const x2 = bx + dx / len * ext, y2 = by + dy / len * ext;
  const color = p === 'X' ? 'var(--x)' : 'var(--o)';
  const w = Math.max(6, wrap.width * 0.024);

  el.winOverlay.setAttribute('viewBox', `0 0 ${wrap.width} ${wrap.height}`);
  el.winOverlay.classList.toggle('instant', instant);
  const d = `M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}`;
  el.winOverlay.innerHTML =
    `<path class="glow" d="${d}" pathLength="100" stroke="${color}" stroke-width="${w * 2.6}"/>` +
    `<path d="${d}" pathLength="100" stroke="${color}" stroke-width="${w}"/>`;
}

/* --- Toast --- */
let toastTimer = 0;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1800);
}

/* --- 結果浮層 --- */
const ICONS = {
  win: '<svg viewBox="0 0 60 60"><path pathLength="100" d="M30 8l6.5 13.5 14.5 2-10.5 10 2.6 14.5L30 41l-13.1 7 2.6-14.5-10.5-10 14.5-2z"/></svg>',
  loss: '<svg viewBox="0 0 60 60"><circle pathLength="100" cx="30" cy="30" r="17"/></svg>',
  draw: '<svg viewBox="0 0 60 60"><path pathLength="100" d="M14 24h32M14 36h32"/></svg>',
  timeout: '<svg viewBox="0 0 60 60"><circle pathLength="100" cx="30" cy="32" r="19"/><path pathLength="100" d="M30 21v12l7 5M24 8h12"/></svg>',
};

function showResult(result, reason) {
  const card = el.overlay.querySelector('.result-card');
  card.className = `result-card ${result}`;
  let title, desc, icon = ICONS[result];
  if (result === 'win') {
    title = '你贏了！';
    desc = G.mode === 'classic'
      ? '你突破了經典不敗 AI？這理論上不應該發生。'
      : '漂亮！你在動態消失模式中成功讀穿了電腦。';
  } else if (result === 'loss') {
    if (reason === 'timeout') {
      title = '時間到！'; icon = ICONS.timeout;
      desc = '超過 5 秒未落子，依規則判定電腦獲勝。';
    } else {
      title = '電腦獲勝';
      desc = G.mode === 'classic'
        ? '一步失誤就被 Minimax 抓住了，再試一次？'
        : '棋子消失的節奏被電腦算準了，再來一局！';
    }
  } else {
    title = '平手';
    desc = reason === 'cap'
      ? `雙方纏鬥達 ${CONFIG.INF_MAX_MOVES} 手上限，判定和局。`
      : '完美防守！這是對上不敗 AI 的最佳結果。';
  }
  el.resultIcon.innerHTML = icon;
  el.resultTitle.textContent = title;
  el.resultDesc.textContent = desc;
  const d = Stats.data;
  el.resultStats.innerHTML =
    `<div><b>${d.win}</b>勝</div><div><b>${d.draw}</b>平</div>` +
    `<div><b>${d.loss}</b>負</div><div><b>${d.unbeaten}</b>電腦不敗</div>`;
  el.overlay.classList.remove('closing');
  el.overlay.hidden = false;
  el.btnAgain.focus({ preventScroll: true });
}

function hideOverlay(instant = false) {
  if (el.overlay.hidden) return;
  if (instant) { el.overlay.hidden = true; return; }
  el.overlay.classList.add('closing');
  setTimeout(() => { el.overlay.hidden = true; el.overlay.classList.remove('closing'); }, 220);
}


/* =========================================================
 * §6 遊戲流程控制
 * ========================================================= */
const prefs = Store.read(CONFIG.KEY_PREFS, { mode: 'classic', blitz: false, xray: false, sound: true });

const G = {
  mode: prefs.mode === 'infinity' ? 'infinity' : 'classic',
  blitz: !!prefs.blitz,
  xray: !!prefs.xray,
  sound: prefs.sound !== false,
  board: Array(9).fill(null),
  queues: { X: [], O: [] },       // 動態消失模式的 FIFO 佇列
  turn: CONFIG.HUMAN,
  over: false,
  busy: false,                    // 電腦思考中
  history: [],
  winLine: null,
  id: 0,                          // 局號：用來作廢舊局的 setTimeout
  turnStart: 0,
};

function savePrefs() {
  Store.write(CONFIG.KEY_PREFS, { mode: G.mode, blitz: G.blitz, xray: G.xray, sound: G.sound });
}

function newGame() {
  G.id++;
  stopTimer();
  hideOverlay(true);
  G.board.fill(null);
  G.queues = { X: [], O: [] };
  G.turn = CONFIG.HUMAN;
  G.over = false;
  G.busy = false;
  G.history = [];
  G.winLine = null;

  cells.forEach((c, i) => {
    c.querySelectorAll('.piece, .ripple').forEach(n => n.remove());
    c.className = 'cell empty';
    c.setAttribute('aria-label', `${coord(i)} 空格`);
  });
  clearXray();
  el.xrayInfo.hidden = !G.xray;
  if (G.xray) el.xrayInfo.innerHTML = '<b>X-Ray 已開啟</b> 電腦評估時於空格標示 Minimax 分數';
  el.board.classList.remove('finished', 'thinking');
  el.winOverlay.innerHTML = '';
  updateChips();
  renderLog();
  beginTurn();
}

function beginTurn() {
  markDoomed();
  updateTurnUI();
  if (G.turn === CONFIG.AI) aiMove();
  else startTimer();
}

/** 執行一步（玩家或電腦共用） */
function commitMove(i, p) {
  let removed = -1;
  // 動態消失：已滿 3 顆 → 先移除最早那顆
  if (G.mode === 'infinity' && G.queues[p].length >= CONFIG.MAX_PIECES) {
    removed = G.queues[p].shift();
    G.board[removed] = null;
    removePiece(removed, true);
    Sound.vanish();
  }
  G.board[i] = p;
  G.queues[p].push(i);
  addPiece(i, p);
  Sound.place(p);

  const spent = (p === CONFIG.HUMAN && G.blitz) ? (performance.now() - G.turnStart) / 1000 : null;
  G.history.push({ n: G.history.length + 1, p, i, removed, spent });
  renderLog();

  const w = findWin(G.board);
  if (w) return endGame(w.player === CONFIG.HUMAN ? 'win' : 'loss', w);
  if (G.mode === 'classic' && G.board.every(Boolean)) return endGame('draw', null);
  if (G.mode === 'infinity' && G.history.length >= CONFIG.INF_MAX_MOVES) return endGame('draw', null, 'cap');

  G.turn = other(p);
  beginTurn();
}

function onCellClick(i) {
  Sound.unlock();
  if (G.over || G.busy || G.turn !== CONFIG.HUMAN) return;
  if (G.board[i]) {
    cells[i].classList.remove('shake');
    void cells[i].offsetWidth;
    cells[i].classList.add('shake');
    return;
  }
  stopTimer();
  if (G.xray) { clearXray(); }
  commitMove(i, CONFIG.HUMAN);
}

/** 電腦回合：先顯示思考，再計算，湊滿 300–450ms 自然延遲後落子 */
function aiMove() {
  G.busy = true;
  setPlayable();
  el.board.classList.add('thinking');
  setTimerIdle();
  const id = G.id;
  const delay = randInt(CONFIG.AI_DELAY_MIN, CONFIG.AI_DELAY_MAX);
  const t0 = performance.now();

  setTimeout(() => {                             // 讓「思考中」先渲染出來
    if (id !== G.id) return;
    const res = G.mode === 'classic'
      ? ClassicAI.analyze(G.board)
      : InfinityAI.analyze(G.board, G.queues);
    G.lastAnalysis = res;
    if (G.xray) showXray(res);

    const wait = Math.max(0, delay - (performance.now() - t0));
    setTimeout(() => {
      if (id !== G.id) return;
      G.busy = false;
      el.board.classList.remove('thinking');
      commitMove(res.move, CONFIG.AI);
      if (G.xray) settleXray(res.move);
    }, wait);
  }, 24);
}

function endGame(result, win, reason) {
  G.over = true;
  G.busy = false;
  stopTimer();
  setTimerIdle();
  markDoomed();                                  // 清除預警
  el.board.classList.remove('thinking');
  el.board.classList.add('finished');
  Stats.record(result);
  renderStats(result);
  updateTurnUI();

  if (win) {
    G.winLine = win;
    win.line.forEach(k => cells[k].querySelector('.piece')?.classList.add('win-piece'));
    drawWinLine(win.line, win.player);
  }
  if (result === 'win') { Sound.win(); setStatus('你贏了！'); }
  else if (result === 'loss') {
    Sound.lose();
    setStatus(reason === 'timeout' ? '時間到 · 電腦獲勝' : '電腦獲勝');
  } else { Sound.draw(); setStatus('平手'); }

  const id = G.id;
  setTimeout(() => { if (id === G.id && G.over) showResult(result, reason); }, win ? 950 : 500);
}

/* --- 極速限時：每步 5 秒，requestAnimationFrame 平滑倒數 --- */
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
    if (id !== G.id || G.over || G.busy || G.turn !== CONFIG.HUMAN || !G.blitz) return;
    const left = CONFIG.BLITZ_MS - (performance.now() - G.turnStart);
    const ratio = Math.max(0, left / CONFIG.BLITZ_MS);
    el.timerFill.style.transform = `scaleX(${ratio})`;
    el.timerText.textContent = `${Math.max(0, left / 1000).toFixed(1)}s`;
    el.timer.classList.toggle('urgent', left < 2000);

    const sec = Math.ceil(left / 1000);
    if (sec < lastSec && sec > 0) {               // 每過一秒滴答一次
      lastSec = sec;
      if (sec <= 3) Sound.tick(sec <= 2);
    }
    if (left <= 0) { onTimeout(); return; }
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


/* =========================================================
 * §7 事件綁定與初始化
 * ========================================================= */
function setMode(mode) {
  if (mode === G.mode) return;
  G.mode = mode;
  savePrefs();
  newGame();
  toast(mode === 'classic' ? '已切換：經典不敗模式' : '已切換：動態消失模式（每方最多 3 顆）');
}

function bindEvents() {
  el.modeSwitch.querySelectorAll('.seg').forEach(b =>
    b.addEventListener('click', () => { Sound.unlock(); setMode(b.dataset.mode); }));

  // 限時開關：不重開局，直接套用到目前回合
  el.optBlitz.addEventListener('change', () => {
    G.blitz = el.optBlitz.checked;
    savePrefs();
    updateChips();
    if (G.blitz) {
      if (!G.over && !G.busy && G.turn === CONFIG.HUMAN) startTimer();
      else setTimerIdle();
      toast('極速限時開啟：每步 5 秒');
    } else {
      stopTimer();
      el.timer.classList.remove('show');
      toast('極速限時關閉');
    }
    el.logMode.textContent = modeLabel();
  });

  el.optXray.addEventListener('change', () => {
    G.xray = el.optXray.checked;
    savePrefs();
    updateChips();
    if (G.xray) {
      el.xrayInfo.hidden = false;
      el.xrayInfo.innerHTML = '<b>X-Ray 已開啟</b> 電腦評估時於空格標示 Minimax 分數';
    } else {
      clearXray();
      el.xrayInfo.hidden = true;
    }
  });

  el.btnSound.addEventListener('click', () => {
    G.sound = !G.sound;
    Sound.setEnabled(G.sound, true);
    savePrefs();
    updateChips();
    toast(G.sound ? '音效已開啟' : '已靜音');
  });

  el.btnRestart.addEventListener('click', () => { Sound.unlock(); newGame(); });

  // 重置戰績：兩段式確認（不使用原生 confirm）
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
    toast('戰績已重置');
  });

  el.btnAgain.addEventListener('click', () => newGame());
  el.btnClose.addEventListener('click', () => hideOverlay());
  el.overlay.addEventListener('click', e => { if (e.target === el.overlay) hideOverlay(); });

  // 鍵盤：1–9 落子（由左上到右下）、R 重開、Esc 關閉浮層
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!el.overlay.hidden) {
      if (e.key === 'Escape') hideOverlay();
      return;
    }
    if (/^[1-9]$/.test(e.key)) onCellClick(Number(e.key) - 1);
    else if (e.key === 'r' || e.key === 'R') newGame();
  });

  // 視窗縮放時重畫勝利連線
  let rz = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => { if (G.over && G.winLine) drawWinLine(G.winLine.line, G.winLine.player, true); }, 80);
  });
}

function init() {
  buildBoard();
  Stats.load();
  renderStats();
  Sound.setEnabled(G.sound);
  bindEvents();
  newGame();
}

init();
