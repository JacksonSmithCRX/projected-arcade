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

// Calibration state: corners of the projected quad in normalized space
const calib = {
  active: false,
  corners: [
    { x: 0.02, y: 0.02 }, { x: 0.98, y: 0.02 },
    { x: 0.98, y: 0.98 }, { x: 0.02, y: 0.98 },
  ],
  dragIndex: -1,
};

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
  ctx.save();
  applyWarp();
  currentGame.update(dt);
  currentGame.render(ctx);
  ctx.restore();
  const hudScore = document.getElementById('hud-score');
  const hudStatus = document.getElementById('hud-status');
  if (currentGame.score !== undefined) hudScore.textContent = currentGame.score;
  hudStatus.textContent = `${players.length} player${players.length === 1 ? '' : 's'} connected`;
  requestAnimationFrame(loop);
}

/** Apply the corner-warp via a 2D projective transform (billinear quad map). */
function applyWarp() {
  const W = canvas.width / (window.devicePixelRatio || 1);
  const H = canvas.height / (window.devicePixelRatio || 1);
  const c = calib.corners;
  ctx.clearRect(0, 0, W, H);
  // Draw the game into an offscreen buffer at identity, then draw the buffer
  // through the quad using a mesh of small quads for a smooth warp.
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const octx = off.getContext('2d');
  // Snapshot current game scene into the offscreen
  if (currentGame) {
    // render game into offscreen instead of main ctx: temporarily swap
    currentGame.render(octx);
  }
  // Draw warped
  const SEG = 16;
  for (let i = 0; i < SEG; i++) {
    for (let j = 0; j < SEG; j++) {
      const u0 = i / SEG, u1 = (i + 1) / SEG;
      const v0 = j / SEG, v1 = (j + 1) / SEG;
      const p00 = quadPoint(c, u0, v0), p10 = quadPoint(c, u1, v0);
      const p11 = quadPoint(c, u1, v1), p01 = quadPoint(c, u0, v1);
      ctx.beginPath();
      ctx.moveTo(p00.x * W, p00.y * H);
      ctx.lineTo(p10.x * W, p10.y * H);
      ctx.lineTo(p11.x * W, p11.y * H);
      ctx.lineTo(p01.x * W, p01.y * H);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      ctx.drawImage(off, u0 * W, v0 * H, (u1 - u0) * W, (v1 - v0) * H,
                    p00.x * W, p00.y * H, (p10.x - p00.x) * W, (p11.y - p00.y) * H);
      ctx.restore();
    }
  }
}

function quadPoint(c, u, v) {
  const top = lerp(c[0], c[1], u);
  const bottom = lerp(c[3], c[2], u);
  return lerp(top, bottom, v);
}
function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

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
  // draw a grid inside the warp
  cctx.strokeStyle = 'rgba(34,211,238,0.5)';
  cctx.lineWidth = 1.5;
  for (let i = 1; i < 6; i++) {
    const u = i / 6;
    cctx.beginPath();
    let p0 = quadPoint(calib.corners, u, 0), p1 = quadPoint(calib.corners, u, 1);
    cctx.moveTo(p0.x * W, p0.y * H); cctx.lineTo(p1.x * W, p1.y * H);
    p0 = quadPoint(calib.corners, 0, u); p1 = quadPoint(calib.corners, 1, u);
    cctx.moveTo(p0.x * W, p0.y * H); cctx.lineTo(p1.x * W, p1.y * H);
    cctx.stroke();
  }
  // corners
  calib.corners.forEach((c, i) => {
    cctx.beginPath();
    cctx.arc(c.x * W, c.y * H, 16, 0, Math.PI * 2);
    cctx.fillStyle = '#22d3ee'; cctx.fill();
    cctx.strokeStyle = '#fff'; cctx.lineWidth = 3; cctx.stroke();
    cctx.fillStyle = '#06202a'; cctx.font = 'bold 14px sans-serif';
    cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    cctx.fillText(i + 1, c.x * W, c.y * H);
  });
}

function calibPosFromEvent(e) {
  const rect = calibCanvas.getBoundingClientRect();
  return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
}

calibCanvas.addEventListener('pointerdown', (e) => {
  const pos = calibPosFromEvent(e);
  let best = -1, bestDist = 1e9;
  calib.corners.forEach((c, i) => {
    const d = (c.x - pos.x) ** 2 + (c.y - pos.y) ** 2;
    if (d < bestDist) { bestDist = d; best = i; }
  });
  if (bestDist < 0.01) { calib.dragIndex = best; calibCanvas.style.cursor = 'grabbing'; }
});
calibCanvas.addEventListener('pointermove', (e) => {
  if (calib.dragIndex >= 0) {
    calib.corners[calib.dragIndex] = calibPosFromEvent(e);
    drawCalibration();
  }
});
calibCanvas.addEventListener('pointerup', () => {
  calib.dragIndex = -1;
  calibCanvas.style.cursor = 'grab';
});

calibDone.addEventListener('click', () => {
  localStorage.setItem('pa-calib', JSON.stringify(calib.corners));
  exitCalibration();
});
calibReset.addEventListener('click', () => {
  calib.corners = [
    { x: 0.02, y: 0.02 }, { x: 0.98, y: 0.02 },
    { x: 0.98, y: 0.98 }, { x: 0.02, y: 0.98 },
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
  if (saved && saved.length === 4) calib.corners = saved;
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
