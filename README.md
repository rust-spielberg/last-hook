# 🪵 Last Hook

**Last Hook** is a daily joinery and physics puzzle built natively for Reddit with **Devvit Web**, **Three.js**, **Matter.js**, **React**, and **Redis**. Every UTC day generates three fresh, deterministic boards—**Easy**, **Medium**, and **Hard**—where players lift brass pins and relocate them into unobstructed open sockets so overlapping wooden plates swing under gravity and drop free from the board.

![Last Hook Banner](images/poster.png)

---

## 📸 Screenshots

| Inline Post Entry | Active Joinery Board |
| :---: | :---: |
| ![Inline Splash Screen](images/splash.png) | ![Gameplay Board](images/gameplay.png) |

| Daily Leaderboard | Daily Scorecard |
| :---: | :---: |
| ![Daily Leaderboard](images/leaderboard.png) | ![Daily Scorecard](images/scorecard.png) |

---

## 🎮 Gameplay & Mechanics

- **Move Brass Hooks to Clear Plates:** Tap an occupied brass pin to lift it, then tap an empty, unobstructed socket to seat it. Sockets covered by solid plate geometry remain blocked until overlapping plates shift out of the way.
- **Rigid-Body & Pendulum Physics:**
  - **2+ Pins (`LOCKED`):** Plates stay firmly secured in place.
  - **1 Pin (`LAST HOOK`):** Removing a plate's second-to-last pin turns the remaining brass screw into a live pivot, letting the plate swing naturally under gravity.
  - **0 Pins (`FREEFALL`):** Once all pins are removed from a plate, it detaches and falls clear of the board.
- **Full Tactile Controls & Audio:** Includes full **Undo**, **Redo**, and **Restart** history controls alongside procedural Web Audio sound effects and toggleable background music (`♪`).

---

## 📅 Daily Modes, Streaks & Scoring

Each UTC day (`YYYY-MM-DD`) deterministically seeds three distinct difficulty tiers via `${YYYY-MM-DD}:${difficulty}`:

| Tier | Style | Description |
| :--- | :--- | :--- |
| **EASY** | Light Frame | Clean geometric frames and foundational crossweaves. |
| **MEDIUM** | Layered Weave | Multi-layered interlocking trusses requiring planned pin staging. |
| **HARD** | Dense Interlock | Complex multi-plate joinery and radial patterns demanding tight move sequencing. |

- **Live Daily Leaderboard:** Accessible directly from the HUD trophy button (`🏆`), displaying **Overall • Avg time**, **Easy**, **Medium**, and **Hard** rankings. Fastest completion time ranks first, with fewer moves breaking ties, refreshing every 15 seconds.
- **Daily Streaks (`🔥`):** Completing any single difficulty advances your daily streak at most once per UTC day. Clearing all three tiers earns a **Trifecta** marker.
- **Daily Scorecard:** Players can open **View My Scorecard** from the leaderboard or victory screen to inspect and share their daily completion times and move counts across Easy, Medium, and Hard.

---

## 🏗️ Project Architecture

- **Inline & Expanded Entrypoints:**
  - `src/client/splash.html` — Lightweight inline Reddit post card featuring a live board preview and **ENTER THE GAME →** launcher.
  - `src/client/game.html` — Full interactive 3D joinery puzzle experience powered by Three.js and Matter.js.
- **Deterministic Generator & Solvability Verification:**
  - `src/shared/puzzleGenerator.ts` & `src/shared/screwCollision.ts` — Generates symmetric daily layouts and runs a headless solvability check before serving any board.
- **Backend, Redis Persistence & Daily Automation:**
  - `src/server/routes/game.ts` — Serves Redis-backed completion times, move counts, streaks, percentile/point calculations, and scorecard data.
  - `devvit.json` — Configures the daily automated post cron schedule and Devvit Web permissions.

---

🎮 **[Play Last Hook Live on Reddit →](https://www.reddit.com/r/last_hook_dev/)**

---

## 🛠️ Local Development

```sh
npm install
npm run dev
npm run test:types
npm run lint
npm run build