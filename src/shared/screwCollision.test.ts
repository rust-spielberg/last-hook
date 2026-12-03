import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  doesScrewIntersectPlank,
  isScrewPathObstructed,
  isSocketObstructed,
  SCREW_RADIUS,
  type PlankCollider,
} from './screwCollision.ts';

const basePlank = (overrides: Partial<PlankCollider> = {}): PlankCollider => ({
  id: 'p1',
  x: 200,
  y: 180,
  angle: 0,
  length: 140,
  width: 24,
  layer: 0,
  holeLocalOffsets: [{ x: -50, y: 0 }, { x: 50, y: 0 }],
  holeRadius: 12,
  ...overrides,
});

describe('screwCollision', () => {
  it('A: Screw moving toward a solid plank is blocked', () => {
    const plank = basePlank();
    assert.equal(doesScrewIntersectPlank(200, 180, SCREW_RADIUS, plank), true);
  });

  it('B: Screw moving through a genuine sufficiently large hole is allowed', () => {
    const plank = basePlank();
    assert.equal(doesScrewIntersectPlank(150, 180, SCREW_RADIUS, plank), false);
  });

  it('C: Screw moving toward a hole that is too small is blocked', () => {
    const plank = basePlank({ holeRadius: 5 });
    assert.equal(doesScrewIntersectPlank(150, 180, SCREW_RADIUS, plank), true);
  });

  it('D: Screw path intersecting another plank is blocked', () => {
    const blocker = basePlank({ x: 200, y: 180, holeLocalOffsets: [] });
    assert.equal(isScrewPathObstructed({ x: 200, y: 100 }, { x: 200, y: 260 }, [blocker]), true);
  });

  it('E: Screw path passing through aligned genuine holes is allowed', () => {
    const p1 = basePlank({ x: 200, y: 180, layer: 0, holeLocalOffsets: [{ x: 0, y: 0 }] });
    const p2 = basePlank({ id: 'p2', x: 200, y: 180, layer: 1, holeLocalOffsets: [{ x: 0, y: 0 }] });
    assert.equal(isScrewPathObstructed({ x: 200, y: 180 }, { x: 200, y: 180 }, [p1, p2]), false);
  });

  it('F & G: Swinging plank entering a destination blocks it; leaving restores availability', () => {
    const swinging = basePlank({ x: 200, y: 180, holeLocalOffsets: [{ x: -50, y: 0 }] });
    const dest = { x: 240, y: 180 };
    assert.equal(isSocketObstructed(dest, [swinging]), true);
    const swungAway = { ...swinging, angle: Math.PI / 2 };
    assert.equal(isSocketObstructed(dest, [swungAway]), false);
  });

  it('H & I: Invalid placement leaves state unchanged; valid placement is unobstructed', () => {
    const plank = basePlank();
    assert.equal(isSocketObstructed({ x: 200, y: 180 }, [plank]), true);
    assert.equal(isSocketObstructed({ x: 250, y: 180 }, [plank]), false);
  });

  it('J: Planks on different layers both obstruct solid intersections and allow aligned holes', () => {
    const lower = basePlank({ id: 'low', layer: 0, x: 200, y: 180, holeLocalOffsets: [{ x: 0, y: 0 }] });
    const upper = basePlank({ id: 'high', layer: 2, x: 200, y: 180, holeLocalOffsets: [] });
    assert.equal(isSocketObstructed({ x: 200, y: 180 }, [lower, upper]), true);
  });

  it('K: Plank swinging into screw trajectory during animation blocks the swept segment', () => {
    const from = { x: 150, y: 180 };
    const to = { x: 250, y: 180 };
    const plankBeforeSwing = basePlank({ x: 200, y: 240, holeLocalOffsets: [] });
    assert.equal(isScrewPathObstructed(from, to, [plankBeforeSwing]), false);
    const plankSwungIntoPath = basePlank({ x: 200, y: 180, holeLocalOffsets: [] });
    assert.equal(isScrewPathObstructed(from, to, [plankSwungIntoPath]), true);
  });

  it('L: Screw crossing a plank through a genuine hole is allowed', () => {
    const plankWithHole = basePlank({
      x: 200,
      y: 180,
      width: 12,
      holeLocalOffsets: [{ x: 0, y: 0 }],
      holeRadius: 12,
    });
    assert.equal(
      isScrewPathObstructed({ x: 196, y: 180 }, { x: 204, y: 180 }, [plankWithHole]),
      false
    );
  });
});
