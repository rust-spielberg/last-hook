import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_CENTER_X,
  BOARD_CENTER_Y,
  DAILY_PATTERN_COUNT,
  DAILY_PATTERN_RECIPES,
  LAUNCH_BOMB_DATE,
  SYMMETRIC_PATTERN_COUNT,
  generateDailyPuzzles,
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  verifyPuzzleSolvable,
} from './puzzleGenerator.ts';
import type { Puzzle } from './types.ts';
import { isSocketObstructed } from './screwCollision.ts';

const canonicalEdgeSets = (puzzle: Puzzle): Set<string>[] => {
  const sockets = new Map(puzzle.sockets.map((socket) => [socket.id, socket]));
  const transforms = [
    (x: number, y: number): [number, number] => [x, y],
    (x: number, y: number): [number, number] => [-x, y],
    (x: number, y: number): [number, number] => [x, -y],
    (x: number, y: number): [number, number] => [-x, -y],
    (x: number, y: number): [number, number] => [y, x],
    (x: number, y: number): [number, number] => [-y, x],
    (x: number, y: number): [number, number] => [y, -x],
    (x: number, y: number): [number, number] => [-y, -x],
  ];
  return transforms.map((transform) => {
    const edges = new Set<string>();
    for (const piece of puzzle.pieces) {
      const endpoints = piece.holeSocketIds
        .map((id) => sockets.get(id))
        .filter((socket) => socket !== undefined)
        .map((socket) => {
          const [x, y] = transform(socket.x - BOARD_CENTER_X, socket.y - BOARD_CENTER_Y);
          return `${Math.round(x * 10)}:${Math.round(y * 10)}`;
        })
        .sort();
      const first = endpoints[0];
      const second = endpoints[1];
      if (first && second) edges.add(`${first}|${second}`);
    }
    return edges;
  });
};

const layoutSimilarity = (a: Puzzle, b: Puzzle): number => {
  let best = 0;
  for (const aEdges of canonicalEdgeSets(a)) {
    for (const bEdges of canonicalEdgeSets(b)) {
      let intersection = 0;
      for (const edge of aEdges) if (bEdges.has(edge)) intersection += 1;
      const union = aEdges.size + bEdges.size - intersection;
      best = Math.max(best, union === 0 ? 1 : intersection / union);
    }
  }
  return best;
};

const isMirrorSymmetric = (puzzle: Puzzle, axis: 'vertical' | 'horizontal'): boolean => {
  const sockets = new Map(puzzle.sockets.map((socket) => [socket.id, socket]));
  const edgeKey = (first: string, second: string): string => [first, second].sort().join('|');
  const pointKey = (x: number, y: number): string => `${Math.round(x * 10)}:${Math.round(y * 10)}`;
  const edges = new Set<string>();
  const mirrorEdges: string[] = [];
  for (const piece of puzzle.pieces) {
    const [firstId, secondId] = piece.holeSocketIds;
    const first = firstId ? sockets.get(firstId) : undefined;
    const second = secondId ? sockets.get(secondId) : undefined;
    if (!first || !second) continue;
    const firstKey = pointKey(first.x, first.y);
    const secondKey = pointKey(second.x, second.y);
    edges.add(edgeKey(firstKey, secondKey));
    const mirror = (x: number, y: number): string => pointKey(
      axis === 'vertical' ? 2 * BOARD_CENTER_X - x : x,
      axis === 'horizontal' ? 2 * BOARD_CENTER_Y - y : y
    );
    mirrorEdges.push(edgeKey(mirror(first.x, first.y), mirror(second.x, second.y)));
  }
  return mirrorEdges.length === edges.size && mirrorEdges.every((edge) => edges.has(edge));
};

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

describe('90-day pattern recipe rotation', () => {
  const difficulties = ['EASY', 'MEDIUM', 'HARD'] as const;

  it('defines 90 deterministic recipes for each difficulty', () => {
    for (const difficulty of difficulties) {
      const recipes = DAILY_PATTERN_RECIPES[difficulty];
      assert.equal(recipes.length, DAILY_PATTERN_COUNT);
      assert.equal(new Set(recipes.map((recipe) => recipe.seed)).size, DAILY_PATTERN_COUNT);
    }
  });

  it('generates 90 playable layouts per difficulty with no near-duplicates', () => {
    const start = Date.parse('2026-12-08T00:00:00Z');
    const layouts: Record<(typeof difficulties)[number], Puzzle[]> = {
      EASY: [], MEDIUM: [], HARD: [],
    };
    const styleCounts: Record<(typeof difficulties)[number], Record<'SYMMETRIC' | 'RANDOMIZED', number>> = {
      EASY: { SYMMETRIC: 0, RANDOMIZED: 0 },
      MEDIUM: { SYMMETRIC: 0, RANDOMIZED: 0 },
      HARD: { SYMMETRIC: 0, RANDOMIZED: 0 },
    };
    const titles: Record<(typeof difficulties)[number], Set<string>> = {
      EASY: new Set(), MEDIUM: new Set(), HARD: new Set(),
    };

    for (let offset = 0; offset < DAILY_PATTERN_COUNT; offset += 1) {
      const dateKey = new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
      const daily = generateDailyPuzzles(dateKey);
      for (const difficulty of difficulties) {
        const puzzle = daily[difficulty];
        assert.ok(puzzle.solution.length > 0, `${difficulty} ${dateKey} has no verified solution`);
        assert.ok(puzzle.pieces.length >= (difficulty === 'EASY' ? 16 : difficulty === 'MEDIUM' ? 28 : 30));
        assert.ok(puzzle.pieces.every((piece) => piece.layer >= 0 && piece.layer <= 3));
        styleCounts[difficulty][puzzle.patternStyle] += 1;
        if (puzzle.patternStyle === 'SYMMETRIC') {
          assert.ok(
            isMirrorSymmetric(puzzle, 'vertical') || isMirrorSymmetric(puzzle, 'horizontal'),
            `${difficulty} ${dateKey} is marked symmetric but has no exact mirror symmetry`
          );
        }
        for (const previous of layouts[difficulty]) {
          const similarity = layoutSimilarity(puzzle, previous);
          assert.ok(
            similarity < 0.6,
            `${difficulty} ${dateKey} is too similar to ${previous.dateKey} (${similarity.toFixed(2)})`
          );
        }
        assert.ok(verifyPuzzleSolvable(puzzle)?.length, `${difficulty} ${dateKey} failed the legal-move verifier`);
        titles[difficulty].add(puzzle.title);
        layouts[difficulty].push(puzzle);
      }
    }

    for (const difficulty of difficulties) {
      assert.equal(layouts[difficulty].length, DAILY_PATTERN_COUNT);
      assert.equal(titles[difficulty].size, DAILY_PATTERN_COUNT);
      assert.equal(styleCounts[difficulty].SYMMETRIC, SYMMETRIC_PATTERN_COUNT);
      assert.equal(styleCounts[difficulty].RANDOMIZED, DAILY_PATTERN_COUNT - SYMMETRIC_PATTERN_COUNT);
    }
  });

  it('repeats the same recipe only after the full 90-day rotation', () => {
    const firstDate = '2026-12-08';
    const nextCycleDate = new Date(Date.parse(`${firstDate}T00:00:00Z`) + DAILY_PATTERN_COUNT * 86_400_000)
      .toISOString().slice(0, 10);
    const first = generateDailyPuzzles(firstDate);
    const next = generateDailyPuzzles(nextCycleDate);
    for (const difficulty of difficulties) {
      assert.deepEqual(next[difficulty].pieces, first[difficulty].pieces);
      assert.deepEqual(next[difficulty].solution, first[difficulty].solution);
      assert.equal(next[difficulty].title, first[difficulty].title);
    }
  });

  it('keeps the first four launch days on the normal rotation and reveals a solvable distorted symmetry on day five', () => {
    const launchDays = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'];
    for (const dateKey of launchDays) {
      const daily = generateDailyPuzzles(dateKey);
      for (const difficulty of difficulties) {
        assert.notEqual(daily[difficulty].patternFamily, 'Distorted Symmetry Drop');
        assert.ok(daily[difficulty].solution.length > 0);
      }
    }

    assert.equal(LAUNCH_BOMB_DATE, '2026-12-13');
    const reveal = generateDailyPuzzles(LAUNCH_BOMB_DATE);
    const previous = generateDailyPuzzles('2026-12-12');
    const next = generateDailyPuzzles('2026-12-14');
    for (const difficulty of difficulties) {
      const puzzle = reveal[difficulty];
      assert.equal(puzzle.patternFamily, 'Distorted Symmetry Drop');
      assert.equal(puzzle.title, 'The Fifth-Day Distortion');
      assert.equal(puzzle.patternStyle, 'SYMMETRIC');
      assert.ok(isMirrorSymmetric(puzzle, 'vertical') || isMirrorSymmetric(puzzle, 'horizontal'));
      assert.ok(puzzle.solution.length > 0);
      assert.ok(verifyPuzzleSolvable(puzzle)?.length);
      assert.ok(layoutSimilarity(puzzle, previous[difficulty]) < 0.6);
      assert.ok(layoutSimilarity(puzzle, next[difficulty]) < 0.6);
      assert.notEqual(next[difficulty].patternFamily, 'Distorted Symmetry Drop');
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
