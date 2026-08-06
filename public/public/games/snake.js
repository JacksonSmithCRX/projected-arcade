/**
 * Neon Snake - multiplayer neon snake. Each phone steers a snake (dpad or gyro).
 * Eat fruit to grow; running into another snake kills you. Last snake wins.
 */
export class GameSnake {
  constructor(canvas, ctx, settings = {}) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.w = canvas.clientWidth || canvas.width;
    this.h = canvas.clientHeight || canvas.height;
    this.score = 0;
    this.running = true;
    this.onEnd = null;
    this.grid = 28; // px per cell
    this.snakes = {};
    this.foods = [];
    this.lastDt = 0;
    this.tick = 0;

    this.addSnake('Player 1', '#22d3ee');
    this.spawnFood(3);
  }

  addSnake(name, color) {
    const count = Object.keys(this.snakes).length;
    const cols = Math.floor(this.w / this.grid);
    const rows = Math.floor(this.h / this.grid);
    const start = {
      x: Math.floor(cols * (0.25 + 0.5 * (count % 2))) * this.grid,
      y: Math.floor(rows * (0.25 + 0.5 * Math.floor(count / 2))) * this.grid,
    };
    this.snakes[name] = {
      color,
      cells: [start],
      dir: { x: this.grid, y: 0 },
      nextDir: { x: this.grid, y: 0 },
      dead: false,
      grow: 0,
    };
  }

  spawnFood(n) {
    const cols = Math.floor(this.w / this.grid);
    const rows = Math.floor(this.h / this.grid);
    for (let i = 0; i < n; i++) {
      this.foods.push({
        x: Math.floor(Math.random() * cols) * this.grid,
        y: Math.floor(Math.random() * rows) * this.grid,
        value: 10 + Math.floor(Math.random() * 3) * 5,
      });
    }
  }

  onInput(playerName, data) {
    // auto-add any phone name as a new snake (max 4)
    if (!this.snakes[playerName] && Object.keys(this.snakes).length < 4) {
      const colors = ['#22d3ee', '#a78bfa', '#f472b6', '#4ade80'];
      const count = Object.keys(this.snakes).length;
      const cols = Math.floor(this.w / this.grid);
      const rows = Math.floor(this.h / this.grid);
      const start = {
        x: Math.floor(cols * (0.25 + 0.5 * (count % 2))) * this.grid,
        y: Math.floor(rows * (0.25 + 0.5 * Math.floor(count / 2))) * this.grid,
      };
      this.snakes[playerName] = {
        color: colors[count % 4],
        cells: [start],
        dir: { x: this.grid, y: 0 },
        nextDir: { x: this.grid, y: 0 },
        dead: false,
        grow: 0,
      };
    }
    const s = this.snakes[playerName];
    if (!s || s.dead) return;
    // data: { dir: 'up'|'down'|'left'|'right' } or { steer: -1..1 }
    if (data.dir) {
      const map = { up: { x: 0, y: -this.grid }, down: { x: 0, y: this.grid },
                    left: { x: -this.grid, y: 0 }, right: { x: this.grid, y: 0 } };
      const nd = map[data.dir];
      // no reversing
      if (nd && !(nd.x === -s.dir.x && nd.y === -s.dir.y)) s.nextDir = nd;
    }
  }

  update(dt) {
    this.lastDt = dt;
    this.tick += dt;
    const tickRate = 0.12;
    if (this.tick < tickRate) return;
    this.tick = 0;

    const alive = Object.values(this.snakes).filter((s) => !s.dead);
    const cols = Math.floor(this.w / this.grid);
    const rows = Math.floor(this.h / this.grid);

    // move all snakes
    for (const [name, s] of Object.entries(this.snakes)) {
      if (s.dead) continue;
      s.dir = { ...s.nextDir };
      const head = { x: s.cells[0].x + s.dir.x, y: s.cells[0].y + s.dir.y };
      // wall wrap
      if (head.x < 0) head.x = (cols - 1) * this.grid;
      if (head.x >= this.w) head.x = 0;
      if (head.y < 0) head.y = (rows - 1) * this.grid;
      if (head.y >= this.h) head.y = 0;
      s.cells.unshift(head);
      if (s.grow > 0) s.grow--;
      else s.cells.pop();
    }

    // eat food
    for (const [name, s] of Object.entries(this.snakes)) {
      if (s.dead) continue;
      for (let i = this.foods.length - 1; i >= 0; i--) {
        if (s.cells[0].x === this.foods[i].x && s.cells[0].y === this.foods[i].y) {
          this.score += this.foods[i].value;
          s.grow += 2;
          this.foods.splice(i, 1);
        }
      }
    }
    if (this.foods.length < 2) this.spawnFood(2 - this.foods.length);

    // collision with any snake body
    const allCells = [];
    for (const s of Object.values(this.snakes)) {
      for (const c of s.cells) allCells.push({ ...c, snake: s });
    }
    for (const s of Object.values(this.snakes)) {
      if (s.dead) continue;
      for (const c of allCells) {
        if (c.snake === s) continue;
        if (s.cells[0].x === c.x && s.cells[0].y === c.y) {
          s.dead = true;
          break;
        }
      }
    }

    // end condition: one snake left
    const remaining = Object.values(this.snakes).filter((s) => !s.dead);
    if (remaining.length <= 1 && Object.keys(this.snakes).length > 1 && this.running) {
      this.running = false;
      this.onEnd?.();
    }
  }

  render(ctx) {
    const W = this.w, H = this.h;
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, W, H);

    // faint grid
    ctx.strokeStyle = 'rgba(34,211,238,0.06)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += this.grid) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += this.grid) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // foods
    for (const f of this.foods) {
      ctx.beginPath();
      ctx.arc(f.x + this.grid / 2, f.y + this.grid / 2, this.grid * 0.32, 0, Math.PI * 2);
      ctx.fillStyle = '#f472b6';
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.value, f.x + this.grid / 2, f.y + this.grid / 2);
    }

    // snakes
    for (const [name, s] of Object.entries(this.snakes)) {
      for (let i = s.cells.length - 1; i >= 0; i--) {
        const c = s.cells[i];
        const glow = s.dead ? 0.15 : 0.35 + 0.4 * (1 - i / Math.max(s.cells.length, 1));
        ctx.fillStyle = s.color;
        ctx.globalAlpha = s.dead ? 0.2 : glow;
        ctx.fillRect(c.x + 2, c.y + 2, this.grid - 4, this.grid - 4);
      }
      ctx.globalAlpha = 1;
      // head
      if (!s.dead) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(s.cells[0].x + 4, s.cells[0].y + 4, this.grid - 8, this.grid - 8);
      }
    }
  }

  destroy() {}
}
