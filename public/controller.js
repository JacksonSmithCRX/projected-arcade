/**
 * Projected Arcade - phone controller runtime.
 * Join screen -> WebSocket -> input modes (gamepad / touchpad / gyro).
 */
import { connectPlayer, sendPlayerInput, setPlayerMode, onMessage } from './net.js';

let ws = null;
let name = '';
let room = '';
let mode = 'gamepad';

// ---------------------------------------------------------------------------
// Join
// ---------------------------------------------------------------------------
const joinBtn = document.getElementById('join-btn');
const joinError = document.getElementById('join-error');

async function join() {
  name = document.getElementById('name').value.trim() || 'Player';
  room = document.getElementById('room').value.trim();
  if (room.length < 4) { joinError.textContent = 'Enter the 6-digit room code from the big screen.'; return; }
  joinError.textContent = '';
  joinBtn.disabled = true;
  joinBtn.textContent = 'Connecting...';
  try {
    ws = await connectPlayer(room, name, 'gamepad');
    document.getElementById('join-screen').classList.add('hidden');
    document.getElementById('controller-screen').classList.remove('hidden');
    document.getElementById('c-name').textContent = name;
    document.getElementById('c-room').textContent = room;
    setupModes();
    setupInputs();
  } catch {
    joinError.textContent = 'Could not connect. Check the code and that you are on the same Wi-Fi.';
    joinBtn.disabled = false;
    joinBtn.textContent = 'Join Game';
  }
}
joinBtn.addEventListener('click', join);
document.getElementById('room').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

onMessage((msg) => {
  if (msg.type === 'room:closed') {
    alert('The game room closed.');
    location.reload();
  }
});

// ---------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------
function setupModes() {
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode;
      document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('gamepad').classList.toggle('active-mode', mode === 'gamepad');
      document.getElementById('touchpad').classList.toggle('active-mode', mode === 'touchpad');
      document.getElementById('gyro').classList.toggle('active-mode', mode === 'gyro');
      setPlayerMode(ws, mode);
      if (mode === 'gyro') startGyro();
      if (mode === 'touchpad') resetTouchCursor();
    });
  });
}

// ---------------------------------------------------------------------------
// Gamepad input
// ---------------------------------------------------------------------------
function setupInputs() {
  // dpad: press + release
  document.querySelectorAll('.dpad button').forEach((btn) => {
    const dir = btn.dataset.dir;
    const send = (pressed) => sendPlayerInput(ws, { dir, pressed });
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); send(true); });
    btn.addEventListener('touchend', (e) => { e.preventDefault(); send(false); });
    btn.addEventListener('mousedown', () => send(true));
    btn.addEventListener('mouseup', () => send(false));
    btn.addEventListener('mouseleave', () => send(false));
  });
  document.querySelectorAll('.action-btn').forEach((btn) => {
    const action = btn.dataset.action;
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); sendPlayerInput(ws, { action, pressed: true }); });
    btn.addEventListener('touchend', (e) => { e.preventDefault(); sendPlayerInput(ws, { action, pressed: false }); });
    btn.addEventListener('mousedown', () => sendPlayerInput(ws, { action, pressed: true }));
    btn.addEventListener('mouseup', () => sendPlayerInput(ws, { action, pressed: false }));
  });
}

// ---------------------------------------------------------------------------
// Touchpad
// ---------------------------------------------------------------------------
const touchpad = document.getElementById('touchpad');
const cursor = document.getElementById('touch-cursor');
let touchActive = false;

function resetTouchCursor() {
  cursor.style.left = '50%';
  cursor.style.top = '50%';
}

touchpad.addEventListener('touchstart', (e) => {
  e.preventDefault();
  touchActive = true;
  moveTouchCursor(e);
});
touchpad.addEventListener('touchmove', (e) => {
  e.preventDefault();
  if (touchActive) moveTouchCursor(e);
});
touchpad.addEventListener('touchend', () => {
  touchActive = false;
  sendPlayerInput(ws, { touch: { x: 0, y: 0, active: false } });
});

function moveTouchCursor(e) {
  const t = e.touches[0];
  const rect = touchpad.getBoundingClientRect();
  const x = (t.clientX - rect.left) / rect.width;
  const y = (t.clientY - rect.top) / rect.height;
  cursor.style.left = `${x * 100}%`;
  cursor.style.top = `${y * 100}%`;
  sendPlayerInput(ws, { touch: { x, y, active: true } });
}

// ---------------------------------------------------------------------------
// Gyro steering
// ---------------------------------------------------------------------------
let gyroRunning = false;
let gyroBaseline = 0;
let gyroMapped = 0;

function startGyro() {
  if (gyroRunning) return;
  gyroRunning = true;
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then((state) => {
      if (state === 'granted') window.addEventListener('deviceorientation', handleGyro);
    }).catch(() => {});
  } else {
    window.addEventListener('deviceorientation', handleGyro);
  }
  // tap to recalibrate center
  document.getElementById('gyro').addEventListener('click', () => { gyroBaseline = gyroMapped; });
}

function handleGyro(e) {
  if (!gyroRunning) return;
  const beta = e.beta; // front-back tilt
  const gamma = e.gamma; // left-right tilt
  if (gamma === null || beta === null) return;
  // steering: use gamma (left-right), smoothed
  const raw = Math.max(-45, Math.min(45, gamma)) / 45;
  gyroMapped = raw;
  const steer = Math.max(-1, Math.min(1, raw - gyroBaseline));
  sendPlayerInput(ws, { steer });
  // visual
  const fill = document.getElementById('gyro-fill');
  const pct = ((steer + 1) / 2) * 100;
  fill.style.width = `${pct}%`;
}
