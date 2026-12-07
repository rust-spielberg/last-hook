import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  doesScrewIntersectPlank,
  GROMMET_INNER_RADIUS,
  isScrewPathObstructed,
  isSocketObstructed,
  SCREW_SHAFT_RADIUS,
  type PlankCollider,
} from './screwCollision.ts';

const basePlank = (overrides: Partial<PlankCollider> = {}): PlankCollider => ({
  id: 'p1',
  shape: 'STRAIGHT',
  x: 200,
  y: 180,
  angle: 0,
  length: 140,
  width: 24,
  layer: 0,
  holeLocalOffsets: [{ x: -50, y: 0 }, { x: 50, y: 0 }],
  ...overrides,
});

describe('screwCollision — Phase 2 geometry & grommet clearance', () => {
  it('A: Screw overlapping solid straight wood is blocked', () => {
    const plank = basePlank();
    assert.equal(doesScrewIntersectPlank(200, 180, SCREW_SHAFT_RADIUS, plank), true);
  });

  it('B: Screw fitting through a genuine hole is allowed', () => {
    const plank = basePlank();
    assert.equal(doesScrewIntersectPlank(150, 180, SCREW_SHAFT_RADIUS, plank), false);
  });

  it('C: Screw partially overlapping a hole boundary is blocked', () => {
    const plank = basePlank();
    // Hole at x=150 with inner radius 9, screw shaft radius 6 => max offset is 3px; 4px overlaps grommet
    assert.equal(doesScrewIntersectPlank(154, 180, SCREW_SHAFT_RADIUS, plank), true);
  });

  it('D: Screw fitting through the grommet actual inner clearance (9px) is evaluated accurately', () => {
    const plank = basePlank();
    assert.equal(GROMMET_INNER_RADIUS, 9);
    // Offset 2.5px + shaft 6px = 8.5px <= 9px -> allowed
    assert.equal(doesScrewIntersectPlank(152.5, 180, SCREW_SHAFT_RADIUS, plank), false);
    // Offset 3.5px + shaft 6px = 9.5px > 9px -> blocked
    assert.equal(doesScrewIntersectPlank(153.5, 180, SCREW_SHAFT_RADIUS, plank), true);
  });

  it('E: Screw overlapping curved plank material is blocked', () => {
    const curved = basePlank({ shape: 'CURVED_ARC', length: 100, width: 20, holeLocalOffsets: [] });
    // Center bulge of curved Bezier lens extends to ~0.6375 * 20 = 12.75px; y=180+6 is inside solid wood
    assert.equal(doesScrewIntersectPlank(200, 186, SCREW_SHAFT_RADIUS, curved), true);
  });

  it('F: Screw in empty space outside a curved plank actual outline is allowed', () => {
    const curved = basePlank({ shape: 'CURVED_ARC', length: 120, width: 30, holeLocalOffsets: [] });
    // Near the tapered end (lx = +52), a rectangle would cover y = ±15, while the Bezier tapers near 0
    // Screw at (252, 180 - 15) = (252, 165) clears the tapered outline
    assert.equal(doesScrewIntersectPlank(252, 165, SCREW_SHAFT_RADIUS, curved), false);
  });

  it('G: Screw overlapping petal-shaped plank material is blocked', () => {
    const petal = basePlank({ shape: 'PETAL', length: 100, width: 22, holeLocalOffsets: [] });
    assert.equal(doesScrewIntersectPlank(200, 180, SCREW_SHAFT_RADIUS, petal), true);
  });

  it('H: Rotated plank updates collision position correctly', () => {
    const rotated = basePlank({ angle: Math.PI / 2, holeLocalOffsets: [] });
    // Vertical plank: (200, 230) is inside; (250, 180) is outside
    assert.equal(doesScrewIntersectPlank(200, 230, SCREW_SHAFT_RADIUS, rotated), true);
    assert.equal(doesScrewIntersectPlank(250, 180, SCREW_SHAFT_RADIUS, rotated), false);
  });

  it('I: Moving plank uses its latest transform', () => {
    const dest = { x: 240, y: 180 };
    const plank = basePlank({ holeLocalOffsets: [{ x: -50, y: 0 }] });
    assert.equal(isSocketObstructed(dest, [plank]), true);
    const movedAway = { ...plank, x: 240, y: 260 };
    assert.equal(isSocketObstructed(dest, [movedAway]), false);
  });

  it('J: Multiple plank layers are all checked at destination', () => {
    const layer0 = basePlank({ id: 'l0', layer: 0, x: 200, y: 180, holeLocalOffsets: [{ x: 0, y: 0 }] });
    const layer2 = basePlank({ id: 'l2', layer: 2, x: 200, y: 180, holeLocalOffsets: [] });
    assert.equal(isSocketObstructed({ x: 200, y: 180 }, [layer0, layer2]), true);
  });

  it('K: Valid destination remains valid after 180ms flight if still unobstructed', () => {
    const plank = basePlank({ x: 200, y: 180 });
    const target = { x: 250, y: 180 }; // aligns with +50 hole
    assert.equal(isSocketObstructed(target, [plank]), false);
    // Slight 2px wobble during flight still leaves 2 + 6 = 8 <= 9px clearance
    const wobbled = { ...plank, x: 202 };
    assert.equal(isSocketObstructed(target, [wobbled]), false);
  });

  it('L: Destination becoming obstructed during flight is rejected at arrival validation', () => {
    const plank = basePlank({ x: 200, y: 240, holeLocalOffsets: [] });
    const target = { x: 200, y: 180 };
    assert.equal(isSocketObstructed(target, [plank]), false);
    // Swung into target during 180ms flight
    const swungAtArrival = { ...plank, x: 200, y: 180 };
    assert.equal(isSocketObstructed(target, [swungAtArrival]), true);
  });

  it('Trajectory: isScrewPathObstructed still detects swept path obstruction and hole clearance', () => {
    const blocker = basePlank({ x: 200, y: 180, holeLocalOffsets: [] });
    assert.equal(isScrewPathObstructed({ x: 200, y: 100 }, { x: 200, y: 260 }, [blocker]), true);
    const smallBridge = basePlank({ x: 200, y: 180, holeLocalOffsets: [{ x: 0, y: 0 }], holeRadius: 12 });
    assert.equal(isScrewPathObstructed({ x: 196, y: 180 }, { x: 204, y: 180 }, [smallBridge]), false);
  });
});
