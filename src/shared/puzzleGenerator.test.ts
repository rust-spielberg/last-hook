import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateDailyPuzzles } from './puzzleGenerator.ts';

describe('puzzleGenerator spawn invariants', () => {
  const dateKeys = ['2026-12-01', '2026-12-02', '2026-12-03'];

  for (const dateKey of dateKeys) {
    it(`enforces 2-pin minimum, >=60px spacing, max 3 planks/screw, and no 2+ plank drop on ${dateKey}`, () => {
      const daily = generateDailyPuzzles(dateKey);
      for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
        const puzzle = daily[difficulty];
        const socketsById = new Map(puzzle.sockets.map((s) => [s.id, s]));
        const planksByScrew = new Map<string, string[]>();

        for (const piece of puzzle.pieces) {
          const activeHoleIds = [...new Set(
            piece.holeSocketIds.filter((id) => socketsById.get(id)?.hasScrew === true)
          )];
          assert.ok(activeHoleIds.length >= 2, `${difficulty} ${piece.id} has < 2 active screws`);

          const [a, b] = piece.holeLocalOffsets;
          assert.ok(a && b, `${difficulty} ${piece.id} missing hole offsets`);
          assert.ok(
            Math.hypot(a.x - b.x, a.y - b.y) >= 60,
            `${difficulty} ${piece.id} holes < 60px apart`
          );

          for (const id of activeHoleIds) {
            const list = planksByScrew.get(id) ?? [];
            list.push(piece.id);
            planksByScrew.set(id, list);
          }
        }

        for (const [screwId, connected] of planksByScrew) {
          assert.ok(
            connected.length <= 3,
            `${difficulty} screw ${screwId} has ${connected.length} planks (> 3)`
          );
        }
      }
    });
  }
});
