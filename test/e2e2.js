#!/usr/bin/env node
/* E2E test v2: projector hello -> room -> phone join -> player:list REACHES PROJECTOR -> input relay. */
import WebSocket from 'ws';

const URL = 'ws://localhost:8123/ws';
const results = [];
function check(name, ok) { results.push(`${ok ? 'PASS' : 'FAIL'}: ${name}`); }

const projector = new WebSocket(URL);
let roomCode = null;
let gotPlayerListOnProjector = false;
let gotInputOnProjector = false;

projector.on('open', () => projector.send(JSON.stringify({ type: 'projector:hello' })));

projector.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === 'projector:room') {
    roomCode = msg.room;
    check('projector gets room code', /^\d{6}$/.test(roomCode));
    const phone = new WebSocket(URL);
    phone.on('open', () => phone.send(JSON.stringify({ type: 'player:join', room: roomCode, name: 'StuPhone', inputMode: 'gamepad' })));
    phone.on('message', (praw) => {
      const pm = JSON.parse(praw.toString());
      if (pm.type === 'player:joined') {
        check('phone joins', pm.room === roomCode);
        phone.send(JSON.stringify({ type: 'player:input', data: { dir: 'left', pressed: true } }));
      }
    });
  }
  if (msg.type === 'player:list') {
    gotPlayerListOnProjector = true;
    check('projector receives player list', msg.players.some(p => p.name === 'StuPhone'));
  }
  if (msg.type === 'input') {
    gotInputOnProjector = true;
    check('projector receives phone input', msg.player === 'StuPhone' && msg.data.dir === 'left');
    projector.close();
    console.log(results.join('\n'));
    const fails = results.filter(r => r.startsWith('FAIL')).length;
    console.log(fails === 0 ? '\nALL TESTS PASSED' : `\n${fails} FAILURES`);
    process.exit(fails === 0 ? 0 : 1);
  }
});

setTimeout(() => {
  console.log(results.join('\n'));
  console.log(gotPlayerListOnProjector ? '' : '\nTIMEOUT: projector never got player list');
  console.log(gotInputOnProjector ? '' : 'TIMEOUT: projector never got input');
  process.exit(1);
}, 8000);
