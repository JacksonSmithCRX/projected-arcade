# Projected Arcade 🕹️

Projected augmented reality arcade games. Plug a projector into your PC, hand out your phones, and play. The projector turns any wall, table, or floor into a game screen; phones act as controllers over WebSocket.

Inspired by the general pattern of projected party-arcade systems. All game names and code are original.

## What it does

- **Projector display**: a fullscreen web app that runs on the PC connected to the projector
- **Phone controllers**: friends join with a 6-digit room code and control games with their phones
- **Three input modes** per phone: virtual gamepad, touchpad, gyro (tilt to steer)
- **Corner-warp calibration**: drag screen corners to fit the projection onto any surface

## Games

| Game | What it is | Controls |
|------|-----------|----------|
| **Cosmic Breakout** | Brick-breaker for 1-4 players (paddles on all four edges) | D-pad / touchpad |
| **Turbo Table** | Tabletop racing on a projected oval track | Gyro tilt = steering |
| **Neon Snake** | Multiplayer snake battle. Eat, grow, cut off rivals | D-pad |

## Quick start

Requirements: Node.js 18+, any PC with a browser. The projector is just a second monitor.

```bash
npm install
npm start
```

Then:

1. Open `http://<your-pc-ip>:8123/` on the PC connected to the projector (fullscreen it, F11)
2. The big screen shows a 6-digit room code
3. Friends open `http://<your-pc-ip>:8123/controller.html` on their phones (same Wi-Fi), enter the code, and join
4. Pick a game on the big screen and play

## Calibration

If the projection is misaligned with your surface, click **Calibrate Projector** on the menu. Drag the four numbered corner handles to warp the image onto the surface, then Done. The calibration is saved in the browser.

## Architecture

```
PC (projector display)              Phones (controllers)
┌──────────────────────┐            ┌──────────────────────┐
│  index.html          │            │  controller.html      │
│  game.js (canvas)    │            │  controller.js        │
│  games/*.js          │            │  net.js               │
└──────────┬───────────┘            └──────────┬────────────┘
           │        WebSocket (room codes)     │
           └────────────────┬──────────────────┘
                            ▼
                  server/index.js (Node)
                  - rooms + 6-digit codes
                  - input relay (phone -> game)
                  - static file server
```

- `server/index.js` — Node HTTP + WebSocket server (rooms, join codes, input relay)
- `public/net.js` — shared WebSocket client
- `public/game.js` — projector-side runtime (menu, loop, calibration warp)
- `public/games/*.js` — the games (canvas-based, no dependencies)
- `public/controller.html` + `controller.js` — phone controller

## Roadmap

- [ ] Object detection for auto-building game scenarios (camera-based)
- [ ] Sound effects
- [ ] More games (space shooter, capture the flag)
- [ ] Join-code over network (remote play, not just same Wi-Fi)
- [ ] Game rule presets per game

## License

MIT
