/**
 * Shared WebSocket client for the projector display and phone controllers.
 */
const handlers = [];

export function connectProjector() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    window.__paSocket = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'projector:hello' }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'projector:room') resolve(msg.room);
      handlers.forEach((h) => h(msg));
    };
    ws.onerror = () => reject(new Error('ws error'));
  });
}

export function connectPlayer(room, name, inputMode) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'player:join', room, name, inputMode }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'player:joined') resolve(ws);
      handlers.forEach((h) => h(msg));
    };
    ws.onerror = () => reject(new Error('ws error'));
  });
}

export function sendProjector(msg) {
  const ws = window.__paSocket;
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

export function sendPlayerInput(ws, data) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'player:input', data }));
}

export function setPlayerMode(ws, inputMode) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'player:mode', inputMode }));
}

export function onMessage(fn) {
  handlers.push(fn);
}
