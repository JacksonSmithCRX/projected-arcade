/**
 * Turbo Table - projected tabletop racing with phone-gyro steering.
 * Players tilt their phone like a wheel; the car steers on a projected track.
 * Auto-generates a track layout (oval-ish path with obstacles).
 */
export class GameRacer {
  constructor(canvas, ctx, settings = {}) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.w = canvas.clientWidth || canvas.width;
    this.h = canvas.clientHeight || canvas.height;
    this.score = 0;
    this.running = true;
    this.onEnd = null;
    this.laps = 0;
    this.cars = {};
    this.players = {};
    this.pendingName = 0;
    this.lastDt = 0.016;

    // generate a track: center circle path (table-friendly)
    this.track = this.makeTrack();

    // spawn default player for demo (phone joins override)
    this.addPlayer('Player 1', '#22d3ee');
  }

  makeTrack() {
    const cx = this.w / 2, cy = this.h / 2;
    const rOuter = Math.min(this.w, this.h) * 0.36;
    const rInner = rOuter * 0.72;
    return { cx, cy, rOuter, rInner };
  }

  addPlayer(name, color) {
    const id = Object.keys(this.players).length;
    this.players[name] = { color, angle: (id * 0.5 * Math.PI) % (Math.PI * 2), speed: 0, maxSpeed: 260 };
    this.cars[name] = { steer: 0, throttle: 1 };
    return name;
  }

  onInput(playerName, data) {
    // auto-add any phone name as a new car (max 4)
    if (!this.players[playerName] && Object.keys(this.players).length < 4) {
      const colors = ['#22d3ee', '#a78bfa', '#f472b6', '#4ade80'];
      const id = Object.keys(this.players).length;
      this.players[playerName] = { color: colors[id % 4], angle: (id * 0.5 * Math.PI) % (Math.PI * 2), speed: 0, maxSpeed: 260 };
      this.cars[playerName] = { steer: 0, throttle: 1 };
    }
    if (!this.cars[playerName]) return;
    if (typeof data.steer === 'number') {
      this.cars[playerName].steer = Math.max(-1, Math.min(1, data.steer));
    } else if (data.dir === 'left' || data.dir === 'right') {
      // press/release steering
      if (!this.held) this.held = {};
      this.held[playerName] = this.held[playerName] || { left: false, right: false };
      if (data.dir === 'left') this.held[playerName].left = !!data.pressed;
      if (data.dir === 'right') this.held[playerName].right = !!data.pressed;
    } else if (data.dir === 'none') {
      this.cars[playerName].steer = 0;
    }
    if (typeof data.throttle === 'number') {
      this.cars[playerName].throttle = Math.max(0, Math.min(1, data.throttle));
    }
  }

  update(dt) {
    this.lastDt = dt;
    // held-state steering
    if (this.held) {
      for (const [name, h] of Object.entries(this.held)) {
        if (!this.cars[name]) continue;
        let s = 0;
        if (h.left) s -= 1;
        if (h.right) s += 1;
        if (s !== 0) this.cars[name].steer = s;
      }
    }
    this.lastDt = dt;
    const t = this.track;
    const names = Object.keys(this.players);
    let finished = 0;
    for (const name of names) {
      const p = this.players[name];
      const c = this.cars[name];
      // steering changes angle; throttle changes speed
      p.angle += c.steer * 2.2 * dt;
      p.speed += (c.throttle * p.maxSpeed - p.speed) * 2 * dt;

      // position on the ring
      const r = (t.rInner + t.rOuter) / 2;
      const x = t.cx + Math.cos(p.angle) * r;
      const y = t.cy + Math.sin(p.angle) * r;

      // lap counting: crossing angle 0
      const prevAngle = p.angle - c.steer * 2.2 * dt;
      if (prevAngle < 0 && p.angle >= 0) { this.laps++; this.score += 100; }

      // store for render
      p.x = x; p.y = y; p.heading = p.angle + Math.PI / 2;
      finished++;
    }
    if (this.laps >= 3 && this.running) {
      this.running = false;
      this.onEnd?.();
    }
  }

  render(ctx) {
    const W = this.w, H = this.h;
    const t = this.track;
    ctx.fillStyle = '#101418';
    ctx.fillRect(0, 0, W, H);

    // track band
    ctx.beginPath();
    ctx.arc(t.cx, t.cy, t.rOuter, 0, Math.PI * 2);
    ctx.arc(t.cx, t.cy, t.rInner, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fillStyle = '#1a232e';
    ctx.fill();
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(t.cx, t.cy, (t.rOuter + t.rInner) / 2, 0, Math.PI * 2);
    ctx.stroke();

    // start line
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(t.cx + t.rInner, t.cy);
    ctx.lineTo(t.cx + t.rOuter, t.cy);
    ctx.stroke();

    // dashed center guide
    ctx.setLineDash([10, 14]);
    ctx.strokeStyle = 'rgba(148,163,184,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(t.cx, t.cy, (t.rInner + t.rOuter) / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // cars
    for (const [name, p] of Object.entries(this.players)) {
      if (p.x === undefined) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = p.color;
      ctx.fillRect(-14, -8, 28, 16);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(-14, -8, 28, 5);
      ctx.restore();
      // name label
      ctx.fillStyle = p.color;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(name, p.x, p.y - 22);
    }

    // lap counter
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Laps: ${this.laps} / 3`, 24, 40);
  }

  destroy() {}
}
