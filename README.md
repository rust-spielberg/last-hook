# Last Hook

Last Hook is a daily Reddit puzzle about releasing lacquered mosaic plates from brass pins. Each UTC day produces deterministic Easy, Medium, and Hard boards; players can move pins between clear sockets, undo moves, and compare time-based scores.

## Development

```sh
npm install
npm run dev
npm run test:types
npm run lint
npm run build
```

The expanded game is wired through `src/client/game.html`; the default inline post entrypoint is `src/client/splash.html`. Daily puzzle generation and the headless solvability check are in `src/shared/puzzleGenerator.ts`. Redis-backed scores, streaks, and scorecard sharing are served from `src/server/routes/game.ts`. The daily post cron is configured in `devvit.json`.

## Gameplay and scoring

- The puzzle seed is `${YYYY-MM-DD}:${difficulty}` in UTC.
- Lifting a pin and placing it in an empty, unobstructed socket detaches it from its plate. A plate with one remaining pin swings; an unpinned plate falls.
- Each player’s best completion time is stored per difficulty for the current UTC day. Percentiles and point totals recalculate when the leaderboard is requested.
- Completing any difficulty advances the daily streak at most once per UTC day. Completing all three earns a Trifecta marker.
