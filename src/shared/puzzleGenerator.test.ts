import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_CENTER_X,
  BOARD_CENTER_Y,
  generateDailyPuzzles,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  verifyPuzzleSolvable,
} from './puzzleGenerator.ts';
import { isSocketObstructed } from './screwCollision.ts';

describe('puzzleGenerator spawn invariants', () => {
  const dateKeys = ['2026-12-01', '2026-12-02', '2026-12-03'];

  for (const dateKey of dateKeys) {
    it(`enforces 2-pin minimum, >=60px spacing, max 3 planks/screw, and no 2+ plank drop on ${dateKey}`, () => {
      const daily = generateDailyPuzzles(dateKey);
      for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
        const puzzle = daily[difficulty];
        assert.ok(puzzle.solution.length > 0, `${difficulty} ${dateKey} has no solution`);
        assert.ok(puzzle.pieces.length >= (difficulty === 'EASY' ? 10 : difficulty === 'MEDIUM' ? 24 : 30));
        assert.equal(puzzle.sockets.filter((socket) => socket.open && !socket.hasScrew).length, difficulty === 'EASY' ? 2 : 3);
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

describe('daily pattern determinism and tier progression', () => {
  it('returns the same layout for the same UTC date and difficulty', () => {
    const first = generateDailyPuzzles('2026-12-04');
    const second = generateDailyPuzzles('2026-12-04');
    for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
      assert.deepEqual(first[difficulty], second[difficulty]);
    }
  });

  it('increases piece counts from Easy through nightmare-level Hard', () => {
    const puzzles = generateDailyPuzzles('2026-12-04');
    assert.ok(puzzles.EASY.pieces.length < puzzles.MEDIUM.pieces.length);
    assert.ok(puzzles.MEDIUM.pieces.length < puzzles.HARD.pieces.length);
  });
});

describe('Hard mode woven joinery design and daily variation', () => {
  const representativeDates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];

  it('uses a distinct non-radial woven pattern family from Medium across all Hard silhouettes', () => {
    for (const dateKey of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      const daily = generateDailyPuzzles(dateKey);
      const mediumKeys = new Set(
        daily.MEDIUM.pieces.map((p) => `${p.shape}:${Math.round(p.x)}:${Math.round(p.y)}:${Math.round(p.length)}`)
      );
      const hardKeys = new Set(
        daily.HARD.pieces.map((p) => `${p.shape}:${Math.round(p.x)}:${Math.round(p.y)}:${Math.round(p.length)}`)
      );
      const overlapCount = [...mediumKeys].filter((key) => hardKeys.has(key)).length;
      assert.equal(overlapCount, 0, `${dateKey} Hard reused Medium radial planks`);

      const mediumRadii = new Set(
        daily.MEDIUM.pieces.map((p) => Math.round(Math.hypot(p.x - BOARD_CENTER_X, p.y - BOARD_CENTER_Y)))
      );
      const hardRadii = new Set(
        daily.HARD.pieces.map((p) => Math.round(Math.hypot(p.x - BOARD_CENTER_X, p.y - BOARD_CENTER_Y)))
      );
      if (daily.MEDIUM.patternFamily === 'Sixfold Mandala') {
        assert.equal(mediumRadii.size, 4, `${dateKey} Medium mandala should keep its 4-ring structure`);
      }
      if (daily.HARD.patternFamily === 'Eightfold Mandala') {
        assert.ok(hardRadii.size >= 4, `${dateKey} Hard mandala should have distinct radial bands`);
      } else {
        assert.ok(hardRadii.size > 6, `${dateKey} Hard should use a non-concentric woven layout`);
      }

      const hardShapes = new Set(daily.HARD.pieces.map((p) => p.shape));
      assert.deepEqual([...hardShapes].sort(), ['CURVED_ARC', 'PETAL', 'STRAIGHT']);

      for (const piece of daily.HARD.pieces) {
        assert.ok(piece.layer >= 0 && piece.layer <= 3, `${dateKey} Hard ${piece.id} layer ${piece.layer} hides screws`);
      }

      const hardJoints = daily.HARD.sockets.filter((s) => !s.open);
      let minJointDist = Infinity;
      for (let i = 0; i < hardJoints.length; i += 1) {
        const a = hardJoints[i];
        if (!a) continue;
        for (let j = i + 1; j < hardJoints.length; j += 1) {
          const b = hardJoints[j];
          if (b) minJointDist = Math.min(minJointDist, Math.hypot(a.x - b.x, a.y - b.y));
        }
      }
      const jointSpacingMin = daily.HARD.patternFamily === 'Eightfold Mandala' ? 20 : 26;
      assert.ok(minJointDist >= jointSpacingMin, `${dateKey} Hard joints too close (${minJointDist.toFixed(1)}px)`);

      const obstructedAtSpawn = hardJoints.filter((joint) =>
        isSocketObstructed(
          joint,
          daily.HARD.pieces.filter((piece) => !piece.holeSocketIds.includes(joint.id))
        )
      );
      assert.ok(obstructedAtSpawn.length >= 15, `${dateKey} Hard lacks interlocking release-order depth`);
    }
  });

  it('varies Hard patterns deterministically across representative UTC dates', () => {
    const signatures = new Set<string>();
    const titles = new Set<string>();

    for (const dateKey of representativeDates) {
      const hardA = generateDailyPuzzles(dateKey).HARD;
      const hardB = generateDailyPuzzles(dateKey).HARD;
      assert.deepEqual(hardA, hardB, `${dateKey} Hard is not deterministic`);
      titles.add(hardA.title);
      signatures.add(
        hardA.pieces.map((p) => `${p.shape}:${p.layer}:${Math.round(p.x)},${Math.round(p.y)}`).join('|')
      );
      const verified = verifyPuzzleSolvable(hardA);
      assert.ok(verified && verified.length > 0, `${dateKey} Hard failed legal-move solvability`);
    }

    assert.equal(titles.size, 4, 'Expected four Hard pattern families across representative dates');
    assert.ok(signatures.size >= 4, 'Expected Hard layout orientation/weave variation across dates');
  });
});

describe('four-day structural pattern rotation', () => {
  it('uses four different structural families in every rolling four-day window', () => {
    const start = Date.parse('2026-01-01T00:00:00Z');
    for (let offset = 0; offset < 20; offset += 1) {
      const familySets: Record<'EASY' | 'MEDIUM' | 'HARD', Set<string>> = {
        EASY: new Set(), MEDIUM: new Set(), HARD: new Set(),
      };
      for (let day = offset; day < offset + 4; day += 1) {
        const dateKey = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
        const puzzles = generateDailyPuzzles(dateKey);
        for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
          familySets[difficulty].add(puzzles[difficulty].patternFamily);
        }
      }
      for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
        assert.equal(familySets[difficulty].size, 4, `${difficulty} repeats a family in window starting ${offset}`);
      }
    }
  });
});

describe('parking socket counts and placement', () => {
  const representativeDates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
  const expectedCounts = { EASY: 2, MEDIUM: 3, HARD: 3 } as const;

  for (const dateKey of representativeDates) {
    it(`spawns Easy: 2, Medium: 3, Hard: 3 unobstructed parking sockets inside board bounds on ${dateKey}`, () => {
      const daily = generateDailyPuzzles(dateKey);
      for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
        const puzzle = daily[difficulty];
        const emptyParking = puzzle.sockets.filter((socket) => socket.open && !socket.hasScrew);
        assert.equal(emptyParking.length, expectedCounts[difficulty]);
        assert.ok(puzzle.solution.length > 0, `${difficulty} ${dateKey} should remain solvable`);

        const colliders = puzzle.pieces.map((piece) => ({
          id: piece.id,
          shape: piece.shape,
          x: piece.x,
          y: piece.y,
          angle: piece.angle,
          length: piece.length,
          width: piece.width,
          layer: piece.layer,
          holeLocalOffsets: piece.holeLocalOffsets,
        }));

        for (const socket of emptyParking) {
          assert.ok(
            socket.x >= 16 && socket.x <= LOGICAL_WIDTH - 16 && socket.y >= 16 && socket.y <= LOGICAL_HEIGHT - 16,
            `${difficulty} ${dateKey} ${socket.id} (${socket.x}, ${socket.y}) too close to board edge`
          );
          assert.equal(
            isSocketObstructed(socket, colliders),
            false,
            `${difficulty} ${dateKey} ${socket.id} (${socket.x}, ${socket.y}) overlaps plank geometry`
          );
        }
      }
    });
  }
});
