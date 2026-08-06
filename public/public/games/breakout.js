/**
 * Cosmic Breakout - multiplayer brick breaker for 1-4 players.
 * Paddles at the four edges. Phones steer with tilt (gyro) or arrow buttons.
 */
export class GameBreakout {
  constructor(canvas, ctx, settings = {}) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.w = canvas.clientWidth || canvas.width;
    this.h = canvas.clientHeight || canvas.height;
    this.score = 0;
    this.lives = 3;
    this.running = true;
    this.onEnd = null;
    this.balls = [];
    this.bricks = [];
    this.paddles = {};
    this.playerColors = ['#22d3ee', '#a78bfa', '#f472b6', '#4ade80'];
    this.lastTime = 0;

    // build brick wall
    const cols = 10, rows = 6, bw = this.w / cols * 0.92, bh = 22;
    const x0 = this.w * 0.04;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.bricks.push({
          x: x0 + c * bw * 1.06, y: 60 + r * (bh + 8),
          w: bw, h: bh, hp: 1 + (r < 2 ? 1 : 0),
          color: `hsl(${200 - r * 30}, 80%, ${55 + r * 4}%)`,
        });
      }
    }

    // one ball to start
    this.balls.push({
      x: this.w / 2, y: this.h * 0.6,
      vx: 220 * (Math.random() > 0.5 ? 1 : -1), vy: -220,
      r: 8,
    });

    this.playerCount = 1;
    this.resetPaddles();
  }

  resetPaddles() {
    // 1-4 players, one per edge; name -> paddle index map for phone input
    this.playerSlots = {}; // phone name -> paddle index
    const count = Math.max(1, Math.min(4, this.playerCount || 1));
    this.paddleLen = Math.min(this.w, this.h) * 0.16;
    this.paddles = {};
    const defs = {
      0: { pos: this.w / 2, min: 0, max: this.w - this.paddleLen, axis: 'h', y: this.h - 26 },
      1: { pos: this.w / 2, min: 0, max: this.w - this.paddleLen, axis: 'h', y: 14 },
      2: { pos: this.h / 2, min: 0, max: this.h - this.paddleLen, axis: 'v', x: this.w - 14 },
      3: { pos: this.h / 2, min: 0, max: this.h - this.paddleLen, axis: 'v', x: 14 },
    };
    for (let i = 0; i < count; i++) {
      this.paddles[i] = { ...defs[i], color: this.playerColors[i], name: `P${i + 1}` };
    }
  }

  onInput(playerName, data) {
    // map any phone name to a free paddle slot (max 4)
    if (!(playerName in this.playerSlots)) {
      const taken = Object.values(this.playerSlots);
      let slot = 0;
      while (taken.includes(slot) && slot < 4) slot++;
      if (slot < 4) {
        this.playerSlots[playerName] = slot;
        this.playerCount = Math.max(this.playerCount, slot + 1);
        // expand paddles if needed
        if (!this.paddles[slot]) {
          const defs = {
            0: { pos: this.w / 2, min: 0, max: this.w - this.paddleLen, axis: 'h', y: this.h - 26 },
            1: { pos: this.w / 2, min: 0, max: this.w - this.paddleLen, axis: 'h', y: 14 },
            2: { pos: this.h / 2, min: 0, max: this.h - this.paddleLen, axis: 'v', x: this.w - 14 },
            3: { pos: this.h / 2, min: 0, max: this.h - this.paddleLen, axis: 'v', x: 14 },
          };
          this.paddles[slot] = { ...defs[slot], color: this.playerColors[slot], name: `P${slot + 1}` };
        }
      }
    }
    const slot = this.playerSlots[playerName];
    if (slot === undefined) return;
    const p = this.paddles[slot];
    const speed = 560;
    // support: { move }, { dir: left/right }, { steer }, and press/release events
    let move = 0;
    if (typeof data.move === 'number') move = data.move;
    if (data.dir === 'left') move = -1;
    if (data.dir === 'right') move = 1;
    if (typeof data.steer === 'number') move = data.steer;
    // held-state for press/release events
    if (data.dir && typeof data.pressed === 'boolean') {
      if (!this.held) this.held = {};
      this.held[slot] = this.held[slot] || { left: false, right: false };
      if (data.dir === 'left') this.held[slot].left = data.pressed;
      if (data.dir === 'right') this.held[slot].right = data.pressed;
      return;
    }
    if (p.axis === 'v') move = -move; // vertical paddles mirror
    p.pos += move * speed * (this.lastDt || 0.016);
    p.pos = Math.max(p.min, Math.min(p.max, p.pos));
  }

  update(dt) {
    this.lastDt = dt;
    // held-state movement from press/release inputs
    if (this.held) {
      const speed = 560;
      for (const [slot, h] of Object.entries(this.held)) {
        const p = this.paddles[slot];
        if (!p) continue;
        let move = 0;
        if (h.left) move -= 1;
        if (h.right) move += 1;
        if (p.axis === 'v') move = -move;
        p.pos += move * speed * dt;
        p.pos = Math.max(p.min, Math.min(p.max, p.pos));
      }
    }
    // paddle idle follow (single player: AI-less, but slow drift is fine)
    const count = Object.keys(this.paddles).length;
    if (count === 1) {
      // solo: auto-play so it demos well; still accepts phone input
      const p = this.paddles[0];
      const target = this.balls[0]?.x || this.w / 2;
      const diff = target - (p.pos + this.paddleLen / 2);
      p.pos += Math.max(-260, Math.min(260, diff * 3)) * dt;
      p.pos = Math.max(p.min, Math.min(p.max, p.pos));
    }

    // balls
    for (const b of this.balls) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // wall bounce (not paddle edges)
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx); }
      if (b.x > this.w - b.r) { b.x = this.w - b.r; b.vx = -Math.abs(b.vx); }
      if (b.y < b.r && !this.paddles[1]) { b.y = b.r; b.vy = Math.abs(b.vy); }
      if (b.y > this.h - b.r && !this.paddles[0]) { /* fall out bottom in solo */ }

      // paddle collisions
      for (const [i, p] of Object.entries(this.paddles)) {
        let hit = false;
        if (p.axis === 'h') {
          if (b.y > p.y - b.r && b.y < p.y + 16 + b.r && Math.abs(b.x - (p.pos + this.paddleLen / 2)) < this.paddleLen / 2 + b.r) {
            hit = true;
            b.vy = -Math.abs(b.vy);
            b.vx += ((b.x - (p.pos + this.paddleLen / 2)) / this.paddleLen) * 160;
          }
        } else {
          if (b.x > p.x - b.r && b.x < p.x + 16 + b.r && Math.abs(b.y - (p.pos + this.paddleLen / 2)) < this.paddleLen / 2 + b.r) {
            hit = true;
            b.vx = -Math.abs(b.vx);
            b.vy += ((b.y - (p.pos + this.paddleLen / 2)) / this.paddleLen) * 160;
          }
        }
        if (hit) { this.score += 5; }
      }

      // bricks
      for (let i = this.bricks.length - 1; i >= 0; i--) {
        const br = this.bricks[i];
        if (b.x > br.x && b.x < br.x + br.w && b.y > br.y && b.y < br.y + br.h) {
          br.hp--;
          b.vy = -b.vy;
          this.score += 10;
          if (br.hp <= 0) this.bricks.splice(i, 1);
          break;
        }
      }

      // obstacles (pictures/frames on the wall) - bounce off them
      if (this.obstacles && this.obstacles.length) {
        for (const o of this.obstacles) {
          const ox = o.x * this.w, oy = o.y * this.h, ow = o.w * this.w, oh = o.h * this.h;
          if (b.x > ox - b.r && b.x < ox + ow + b.r && b.y > oy - b.r && b.y < oy + oh + b.r) {
            // determine which side to bounce
            const left = Math.abs(b.x - ox), right = Math.abs(b.x - (ox + ow));
            const top = Math.abs(b.y - oy), bottom = Math.abs(b.y - (oy + oh));
            const min = Math.min(left, right, top, bottom);
            if (min === left || min === right) b.vx = (min === left ? -1 : 1) * Math.abs(b.vx);
            else b.vy = (min === top ? -1 : 1) * Math.abs(b.vy);
            this.score += 2;
            break;
          }
        }
      }

      // lost ball
      if (b.y > this.h + 30 || b.x < -30 || b.x > this.w + 30) {
        this.lives--;
        if (this.lives <= 0) { this.running = false; this.onEnd?.(); return; }
        b.x = this.w / 2; b.y = this.h * 0.5; b.vx = 200 * (Math.random() > 0.5 ? 1 : -1); b.vy = -200;
      }
    }

    // win check
    if (this.bricks.length === 0 && this.running) {
      this.score += 500;
      this.onEnd?.();
    }
  }

  render(ctx) {
    const W = this.w, H = this.h;
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, W, H);

    // stars
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 60; i++) {
      const sx = (i * 137.5) % W, sy = (i * 89.3) % H;
      ctx.fillRect(sx, sy, 2, 2);
    }

    // bricks
    for (const br of this.bricks) {
      ctx.fillStyle = br.color;
      ctx.fillRect(br.x, br.y, br.w, br.h);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(br.x, br.y, br.w, 5);
    }

    // paddles
    for (const p of Object.values(this.paddles)) {
      ctx.fillStyle = p.color;
      if (p.axis === 'h') ctx.fillRect(p.pos, p.y, this.paddleLen, 12);
      else ctx.fillRect(p.x, p.pos, 12, this.paddleLen);
    }

    // balls
    for (const b of this.balls) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#22d3ee';
      ctx.fill();
    }
  }

  destroy() {}
}
