/**
 * Projected Arcade - projector-side game runtime.
 * Connects to the server as the display, renders games fullscreen,
 * receives phone-controller input, and supports corner-warp calibration.
 */
import { connectProjector, sendProjector, onMessage } from './net.js';
import { GameBreakout } from './games/breakout.js';
import { GameRacer } from './games/racer.js';
import { GameSnake } from './games/snake.js';

const canvas = document.getElementById('game-canvas');
const calibCanvas = document.getElementById('calib-canvas');
const ctx = canvas.getContext('2d');
const cctx = calibCanvas.getContext('2d');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const GAMES = { breakout: GameBreakout, racer: GameRacer, snake: GameSnake };
let currentGame = null;
let roomCode = '----';
let players = [];
let lastFrame = 0;
let running = false;

// Calibration state: 8 handles (4 corners + 4 edge midpoints) in normalized space
const calib = {
  active: false,
  handles: [
    // 0:TL 1:TM 2:TR  3:MR  4:BR  5:BM  6:BL  7:ML
    { x: 0.03, y: 0.03 }, { x: 0.5, y: 0.03 }, { x: 0.97, y: 0.03 },
    { x: 0.97, y: 0.5 }, { x: 0.97, y: 0.97 }, { x: 0.5, y: 0.97 },
    { x: 0.03, y: 0.97 }, { x: 0.03, y: 0.5 },
  ],
  dragIndex: -1,
};

function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

/**
 * Sample the warped position for normalized (u,v) in [0,1].
 * Uses a bilinear patch defined by the 8 handles:
 *   - vertical edges are quadratic-ish curves through the mid handles
 *   - horizontal interpolation is linear between the two edge curves
 * This gives enough freedom to wrap around pictures/frames on the wall.
 */
function warpPoint(u, v) {
  const h = calib.handles;
  // left edge: BL(6) -> ML(7) -> TL(0)
  // right edge: BR(4) -> MR(3) -> TR(2)
  const left = catmull(h[6], h[7], h[0], v);
  const right = catmull(h[4], h[3], h[2], v);
  return lerp(left, right, u);
}

/** Interpolate a smooth curve through p0 (at t=0), p1 (at t=0.5), p2 (at t=1). */
function catmull(p0, p1, p2, t) {
  const u = t * 2; // t in [0,1] maps to curve in [0,2]
  // quadratic bezier through p0, p1 (apex), p2 with control point derived
  const c = { x: 2 * p1.x - (p0.x + p2.x) / 2, y: 2 * p1.y - (p0.y + p2.y) / 2 };
  const mt = 1 - u;
  return {
    x: mt * mt * p0.x + 2 * mt * u * c.x + u * u * p2.x,
    y: mt * mt * p0.y + 2 * mt * u * c.y + u * u * p2.y,
  };
}

// ---------------------------------------------------------------------------
// Networking
// ---------------------------------------------------------------------------
connectProjector().then((room) => {
  roomCode = room;
  document.getElementById('room-code').textContent = room;
});

onMessage((msg) => {
  if (msg.type === 'input' && currentGame) {
    currentGame.onInput(msg.player, msg.data);
  }
  if (msg.type === 'player:list') {
    players = msg.players;
    renderPlayerChips();
  }
  if (msg.type === 'game:start') {
    startGame(msg.game, msg.settings);
  }
  if (msg.type === 'game:stop') {
    stopGame();
  }
});

// ---------------------------------------------------------------------------
// Menu / game lifecycle
// ---------------------------------------------------------------------------
document.querySelectorAll('.card').forEach((card) => {
  card.addEventListener('click', () => {
    const game = card.dataset.game;
    if (game && GAMES[game]) {
      startGame(game, {});
    }
  });
});

document.getElementById('quit').addEventListener('click', () => {
  stopGame();
});

function startGame(name, settings) {
  if (currentGame) currentGame.destroy?.();
  currentGame = new GAMES[name](canvas, ctx, settings);
  currentGame.obstacles = obstaclesToGame(); // pass wall cutouts to the game
  currentGame.onEnd = () => stopGame();
  running = true;
  document.body.classList.add('playing');
  document.getElementById('menu').style.display = 'none';
  sendProjector({ type: 'game:start', game: name, settings });
  requestAnimationFrame(loop);
}

function stopGame() {
  running = false;
  currentGame?.destroy?.();
  currentGame = null;
  document.body.classList.remove('playing');
  document.getElementById('menu').style.display = 'flex';
  sendProjector({ type: 'game:stop' });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

// ---------------------------------------------------------------------------
// Main loop (with calibration warp applied)
// ---------------------------------------------------------------------------
function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  calibCanvas.width = window.innerWidth * dpr;
  calibCanvas.height = window.innerHeight * dpr;
  cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function loop(t) {
  if (!running) return;
  const dt = Math.min((t - lastFrame) / 1000, 0.05);
  lastFrame = t;
  currentGame.update(dt);
  applyWarp();
  const hudScore = document.getElementById('hud-score');
  const hudStatus = document.getElementById('hud-status');
  if (currentGame.score !== undefined) hudScore.textContent = currentGame.score;
  hudStatus.textContent = `${players.length} player${players.length === 1 ? '' : 's'} connected`;
  requestAnimationFrame(loop);
}

/** Check if the warp is at identity (no calibration needed) */
function isWarpIdentity() {
  const h = calib.handles;
  const def = [
    { x: 0.03, y: 0.03 }, { x: 0.5, y: 0.03 }, { x: 0.97, y: 0.03 },
    { x: 0.97, y: 0.5 }, { x: 0.97, y: 0.97 }, { x: 0.5, y: 0.97 },
    { x: 0.03, y: 0.97 }, { x: 0.03, y: 0.5 },
  ];
  for (let i = 0; i < 8; i++) {
    if (Math.abs(h[i].x - def[i].x) > 0.002 || Math.abs(h[i].y - def[i].y) > 0.002) return false;
  }
  return true;
}

/** Apply the warp: if no calibration, render directly (fast path). Otherwise
 *  render to offscreen and draw through the 8-handle mesh. */
function applyWarp() {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.width / dpr;
  const H = canvas.height / dpr;
  ctx.clearRect(0, 0, W, H);

  if (isWarpIdentity()) {
    // FAST PATH: no calibration needed, render the game straight to the canvas
    currentGame.render(ctx);
    return;
  }

  // Render the game scene into an offscreen buffer at identity transform
  if (!applyWarp._off) applyWarp._off = document.createElement('canvas');
  const off = applyWarp._off;
  off.width = canvas.width;
  off.height = canvas.height;
  const octx = off.getContext('2d');
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  currentGame.render(octx);

  // Draw the buffer through the warp mesh (10x10 segments = 100, smoother + faster than 256)
  const SEG = 10;
  for (let i = 0; i < SEG; i++) {
    for (let j = 0; j < SEG; j++) {
      const u0 = i / SEG, u1 = (i + 1) / SEG;
      const v0 = j / SEG, v1 = (j + 1) / SEG;
      const p00 = warpPoint(u0, v0), p10 = warpPoint(u1, v0);
      const p11 = warpPoint(u1, v1), p01 = warpPoint(u0, v1);
      const sx = u0 * W, sy = v0 * H, sw = (u1 - u0) * W, sh = (v1 - v0) * H;
      const dx = p00.x * W, dy = p00.y * H;
      const dw = Math.hypot((p10.x - p00.x) * W, (p10.y - p00.y) * H);
      const dh = Math.hypot((p01.x - p00.x) * W, (p01.y - p00.y) * H);
      if (dw < 1 || dh < 1) continue;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p00.x * W, p00.y * H);
      ctx.lineTo(p10.x * W, p10.y * H);
      ctx.lineTo(p11.x * W, p11.y * H);
      ctx.lineTo(p01.x * W, p01.y * H);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(off, sx * dpr, sy * dpr, sw * dpr, sh * dpr, dx, dy, dw, dh);
      ctx.restore();
    }
  }

  // Draw obstacle cutouts (black regions where the game must not project)
  drawObstacles(ctx, W, H);
}

/** Obstacles: list of normalized rects {x,y,w,h}. The game blacks these out
 *  so it appears to go around pictures/frames on the wall. */
const obstacles = [];
function drawObstacles(c, W, H) {
  for (const o of obstacles) {
    c.fillStyle = '#000';
    c.fillRect(o.x * W, o.y * H, o.w * W, o.h * H);
  }
}

function obstaclesToGame() {
  return obstacles.map(o => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
}

// ---------------------------------------------------------------------------
// Calibration UI
// ---------------------------------------------------------------------------
const calibBtn = document.getElementById('calibrate-btn');
const calibUI = document.getElementById('calib-ui');
const calibDone = document.getElementById('calib-done');
const calibReset = document.getElementById('calib-reset');
const calibClose = document.getElementById('calib-close');

calibBtn.addEventListener('click', () => {
  calib.active = true;
  document.body.classList.add('calibrating');
  document.getElementById('menu').style.display = 'none';
  calibUI.style.display = 'flex';
  resize();
  drawCalibration();
});

function drawCalibration() {
  if (!calib.active) return;
  const W = calibCanvas.width / (window.devicePixelRatio || 1);
  const H = calibCanvas.height / (window.devicePixelRatio || 1);
  cctx.clearRect(0, 0, W, H);
  // draw obstacles first (below grid)
  for (const o of obstacles) {
    cctx.fillStyle = 'rgba(248,113,113,0.25)';
    cctx.fillRect(o.x * W, o.y * H, o.w * W, o.h * H);
    cctx.strokeStyle = '#f87171';
    cctx.lineWidth = 2;
    cctx.strokeRect(o.x * W, o.y * H, o.w * W, o.h * H);
  }
  // in-progress obstacle rect
  if (calib.drawRect) {
    cctx.fillStyle = 'rgba(248,113,113,0.3)';
    cctx.fillRect(calib.drawRect.x * W, calib.drawRect.y * H, calib.drawRect.w * W, calib.drawRect.h * H);
    cctx.strokeStyle = '#f87171'; cctx.lineWidth = 2;
    cctx.strokeRect(calib.drawRect.x * W, calib.drawRect.y * H, calib.drawRect.w * W, calib.drawRect.h * H);
  }
  // draw a grid inside the warp
  cctx.strokeStyle = 'rgba(34,211,238,0.5)';
  cctx.lineWidth = 1.5;
  for (let i = 1; i < 6; i++) {
    const u = i / 6;
    cctx.beginPath();
    let p0 = warpPoint(u, 0), p1 = warpPoint(u, 1);
    cctx.moveTo(p0.x * W, p0.y * H); cctx.lineTo(p1.x * W, p1.y * H);
    p0 = warpPoint(0, u); p1 = warpPoint(1, u);
    cctx.moveTo(p0.x * W, p0.y * H); cctx.lineTo(p1.x * W, p1.y * H);
    cctx.stroke();
  }
  // 8 handles (corners 1-4, edge midpoints 5-8)
  calib.handles.forEach((c, i) => {
    cctx.beginPath();
    cctx.arc(c.x * W, c.y * H, 18, 0, Math.PI * 2);
    cctx.fillStyle = i < 4 ? '#22d3ee' : '#a78bfa';
    cctx.fill();
    cctx.strokeStyle = '#fff'; cctx.lineWidth = 3; cctx.stroke();
    cctx.fillStyle = '#06202a'; cctx.font = 'bold 13px sans-serif';
    cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    cctx.fillText(i + 1, c.x * W, c.y * H);
  });
}

function calibPosFromEvent(e) {
  const rect = calibCanvas.getBoundingClientRect();
  return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
}

// Outline mode: drag to draw obstacle rects on the wall
calib.outlineMode = false;
let outlineStart = null;

const calibModeBtn = document.getElementById('calib-mode');
calibModeBtn.addEventListener('click', () => {
  calib.outlineMode = !calib.outlineMode;
  calibModeBtn.textContent = calib.outlineMode ? '🔳 Done outlining' : '⬜ Outline obstacle';
  calibModeBtn.style.background = calib.outlineMode ? '#f87171' : '';
  calibModeBtn.style.color = calib.outlineMode ? '#fff' : '';
  calib.dragIndex = -1;
  document.getElementById('calib-hint').textContent = calib.outlineMode
    ? 'Drag on the wall around each picture/frame. Release to finish one. Press Done outlining when finished.'
    : 'Drag handles 1-8 to warp. Click Outline to mark pictures/frames the game should go around.';
});

document.getElementById('calib-clear').addEventListener('click', () => {
  obstacles.length = 0;
  drawCalibration();
});

calibCanvas.addEventListener('pointerdown', (e) => {
  const pos = calibPosFromEvent(e);
  if (calib.outlineMode) {
    outlineStart = pos;
    calib.drawRect = { x: pos.x, y: pos.y, w: 0, h: 0 };
    return;
  }
  let best = -1, bestDist = 1e9;
  calib.handles.forEach((c, i) => {
    const d = (c.x - pos.x) ** 2 + (c.y - pos.y) ** 2;
    if (d < bestDist) { bestDist = d; best = i; }
  });
  // grab radius ~ 5% of screen
  if (bestDist < 0.005) { calib.dragIndex = best; calibCanvas.style.cursor = 'grabbing'; }
});
calibCanvas.addEventListener('pointermove', (e) => {
  const pos = calibPosFromEvent(e);
  if (calib.outlineMode && outlineStart) {
    calib.drawRect = {
      x: Math.min(outlineStart.x, pos.x),
      y: Math.min(outlineStart.y, pos.y),
      w: Math.abs(pos.x - outlineStart.x),
      h: Math.abs(pos.y - outlineStart.y),
    };
    drawCalibration();
    return;
  }
  if (calib.dragIndex >= 0) {
    calib.handles[calib.dragIndex] = pos;
    drawCalibration();
  }
});
calibCanvas.addEventListener('pointerup', (e) => {
  if (calib.outlineMode && outlineStart) {
    const pos = calibPosFromEvent(e);
    const rect = {
      x: Math.min(outlineStart.x, pos.x),
      y: Math.min(outlineStart.y, pos.y),
      w: Math.abs(pos.x - outlineStart.x),
      h: Math.abs(pos.y - outlineStart.y),
    };
    // only keep rects with real size
    if (rect.w > 0.01 && rect.h > 0.01) {
      obstacles.push(rect);
    }
    outlineStart = null;
    calib.drawRect = null;
    drawCalibration();
    return;
  }
  calib.dragIndex = -1;
  calibCanvas.style.cursor = 'grab';
});

calibDone.addEventListener('click', () => {
  localStorage.setItem('pa-calib', JSON.stringify({ handles: calib.handles, obstacles }));
  exitCalibration();
});
calibReset.addEventListener('click', () => {
  calib.handles = [
    { x: 0.03, y: 0.03 }, { x: 0.5, y: 0.03 }, { x: 0.97, y: 0.03 },
    { x: 0.97, y: 0.5 }, { x: 0.97, y: 0.97 }, { x: 0.5, y: 0.97 },
    { x: 0.03, y: 0.97 }, { x: 0.03, y: 0.5 },
  ];
  drawCalibration();
});
calibClose.addEventListener('click', exitCalibration);

function exitCalibration() {
  calib.active = false;
  calib.dragIndex = -1;
  document.body.classList.remove('calibrating');
  document.getElementById('menu').style.display = 'flex';
  calibUI.style.display = 'none';
}

// restore saved calibration
try {
  const saved = JSON.parse(localStorage.getItem('pa-calib'));
  if (saved) {
    if (Array.isArray(saved.handles) && saved.handles.length === 8) calib.handles = saved.handles;
    if (Array.isArray(saved.obstacles)) {
      obstacles.length = 0;
      obstacles.push(...saved.obstacles);
    }
  }
} catch {}

// ---------------------------------------------------------------------------
// Player chips
// ---------------------------------------------------------------------------
function renderPlayerChips() {
  const el = document.getElementById('players');
  el.innerHTML = '';
  players.forEach((p) => {
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.innerHTML = `<span class="dot" style="background:${p.color}"></span>${p.name}`;
    el.appendChild(chip);
  });
}
