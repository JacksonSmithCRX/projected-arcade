/**
 * Projected Arcade - Game Server
 * Serves the projector display (fullscreen web app) and relays phone-controller
 * input over WebSocket. Phones join with a 6-digit code (same-Wi-Fi direct or
 * remote code join), pick an input mode (gamepad / touchpad / gyro), and the
 * server fans their input to the running game.
 *
 * Architecture modeled on the general pattern of projected party-arcade systems:
 *   projector display  <-  browser (this server's /public)
 *   phone controllers  <-  WebSocket (/ws) with join codes
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PORT = process.env.PORT || 8123;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const rooms = new Map(); // roomCode -> { players: Map<ws, player>, game, settings }
const playerSockets = new Map(); // ws -> { room, name, inputMode }

function makeRoomCode() {
  // 6-digit code, avoid confusing digits
  const digits = '23456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += digits[Math.floor(Math.random() * digits.length)];
  } while (rooms.has(code));
  return code;
}

function createRoom() {
  const code = makeRoomCode();
  const room = {
    code,
    players: new Map(), // phone sockets -> player
    projectors: new Set(), // projector sockets (get broadcasts too)
    game: null,
    settings: {},
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function broadcastRoom(room, msg) {
  const payload = JSON.stringify(msg);
  for (const ws of room.players.keys()) {
    if (ws.readyState === 1) ws.send(payload);
  }
  for (const ws of room.projectors) {
    if (ws.readyState === 1) ws.send(payload);
  }
}

// ---------------------------------------------------------------------------
// HTTP: static files
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  if (urlPath === '/') urlPath = '/index.html';
  // Strip traversal
  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ---------------------------------------------------------------------------
// WebSocket: phones + projector both connect here
// ---------------------------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws' });

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

wss.on('connection', (ws) => {
  ws.isProjector = false;
  ws.player = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    switch (msg.type) {
      // --- projector (display) registration -------------------------------
      case 'projector:hello': {
        ws.isProjector = true;
        // Recreate or reuse a room for this display
        const room = createRoom();
        ws.room = room;
        room.projectors.add(ws);
        send(ws, { type: 'projector:room', room: room.code });
        break;
      }

      // --- phone joins a room by code -------------------------------------
      case 'player:join': {
        const room = rooms.get(msg.room);
        if (!room) { send(ws, { type: 'error', message: 'Room not found' }); break; }
        if (room.players.size >= 8) { send(ws, { type: 'error', message: 'Room full' }); break; }
        const name = (msg.name || 'Player').toString().slice(0, 16);
        const player = { name, inputMode: msg.inputMode || 'gamepad', color: msg.color || '#22d3ee' };
        room.players.set(ws, player);
        ws.player = player;
        ws.room = room;
        send(ws, { type: 'player:joined', room: room.code, name: player.name });
        broadcastRoom(room, { type: 'player:list', players: [...room.players.values()].map(p => ({ name: p.name, color: p.color })) });
        break;
      }

      // --- phone input relay ----------------------------------------------
      case 'player:input': {
        const room = ws.room;
        if (!room) break;
        // echo input to the projector so the game loop can consume it
        broadcastRoom(room, { type: 'input', player: ws.player?.name || '?', data: msg.data });
        break;
      }

      // --- controller input-mode change -----------------------------------
      case 'player:mode': {
        if (ws.player) {
          ws.player.inputMode = msg.inputMode || 'gamepad';
          send(ws, { type: 'player:mode', inputMode: ws.player.inputMode });
        }
        break;
      }

      // --- projector controls the game -------------------------------------
      case 'game:start': {
        const room = ws.room;
        if (room && ws.isProjector) {
          room.game = msg.game;
          room.settings = msg.settings || {};
          broadcastRoom(room, { type: 'game:start', game: room.game, settings: room.settings });
        }
        break;
      }
      case 'game:stop': {
        const room = ws.room;
        if (room && ws.isProjector) {
          broadcastRoom(room, { type: 'game:stop' });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (room) {
      if (ws.isProjector) {
        room.projectors.delete(ws);
      }
      room.players.delete(ws);
      if (ws.isProjector) {
        // projector left: clean the room
        rooms.delete(room.code);
        // notify any phones
        for (const pws of room.players.keys()) {
          if (pws.readyState === 1) pws.send(JSON.stringify({ type: 'room:closed' }));
        }
      } else {
        broadcastRoom(room, { type: 'player:list', players: [...room.players.values()].map(p => ({ name: p.name, color: p.color })) });
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Projected Arcade server running on http://0.0.0.0:${PORT}`);
  console.log(`  - Projector display:  http://<this-pc-ip>:${PORT}/`);
  console.log(`  - Phone controller:   http://<this-pc-ip>:${PORT}/controller.html`);
});
