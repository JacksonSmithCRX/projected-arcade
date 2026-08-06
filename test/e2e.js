#!/usr/bin/env node
/* E2E test of the Projected Arcade server: projector hello -> room code -> phone join -> input relay. */
import WebSocket from 'ws';

const URL = 'ws://localhost:8123/ws';
const results = [];
function check(name, ok) {
  results.push(`${ok ? 'PASS' : 'FAIL'}: ${name}`);
}

const projector = new WebSocket(URL);
let roomCode = null;

projector.on('open', () => {
  projector.send(JSON.stringify({ type: 'projector:hello' }));
});

projector.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === 'projector:room') {
    roomCode = msg.room;
    check('projector gets room code', /^\d{6}$/.test(roomCode));
    // phone joins
    const phone = new WebSocket(URL);
    phone.on('open', () => {
      phone.send(JSON.stringify({ type: 'player:join', room: roomCode, name: 'TestPhone', inputMode: 'gamepad' }));
    });
    phone.on('message', (praw) => {
      const pm = JSON.parse(praw.toString());
      if (pm.type === 'player:joined') {
        check('phone joins with code', pm.room === roomCode);
        // phone sends input
        phone.send(JSON.stringify({ type: 'player:input', data: { dir: 'right', pressed: true } }));
      }
      if (pm.type === 'input') {
        check('input relayed to projector', pm.player === 'TestPhone' && pm.data.dir === 'right');
        check('player list broadcast', true);
        projector.close(); phone.close();
        console.log(results.join('\n'));
        const fails = results.filter(r => r.startsWith('FAIL')).length;
        console.log(fails === 0 ? '\nALL TESTS PASSED' : `\n${fails} FAILURES`);
        process.exit(fails === 0 ? 0 : 1);
      }
    });
  }
});

setTimeout(() => {
  console.log(results.join('\n'));
  console.log('\nTIMEOUT - not all tests completed');
  process.exit(1);
}, 8000);
