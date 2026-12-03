import type { Point } from './types';

export type PlankCollider = {
  id: string;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  layer: number;
  holeLocalOffsets: Point[];
  holeRadius?: number;
};

export const SCREW_RADIUS = 6;
export const DEFAULT_HOLE_RADIUS = 12;

export const doesScrewIntersectPlank = (
  cx: number,
  cy: number,
  screwRadius: number,
  plank: PlankCollider
): boolean => {
  const dx = cx - plank.x;
  const dy = cy - plank.y;
  const cos = Math.cos(-plank.angle);
  const sin = Math.sin(-plank.angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  const hw = plank.length / 2;
  const hh = plank.width / 2;
  const closestX = Math.max(-hw, Math.min(hw, lx));
  const closestY = Math.max(-hh, Math.min(hh, ly));
  const distSq = (lx - closestX) ** 2 + (ly - closestY) ** 2;

  if (distSq >= screwRadius * screwRadius) {
    return false;
  }

  const holeRadius = plank.holeRadius ?? DEFAULT_HOLE_RADIUS;
  for (const hole of plank.holeLocalOffsets) {
    if (Math.hypot(lx - hole.x, ly - hole.y) + screwRadius <= holeRadius) {
      return false;
    }
  }

  return true;
};

export const isSocketObstructed = (
  socket: Point,
  planks: PlankCollider[],
  screwRadius: number = SCREW_RADIUS
): boolean => {
  for (const plank of planks) {
    if (doesScrewIntersectPlank(socket.x, socket.y, screwRadius, plank)) {
      return true;
    }
  }
  return false;
};

export const isScrewPathObstructed = (
  from: Point,
  to: Point,
  planks: PlankCollider[],
  screwRadius: number = SCREW_RADIUS
): boolean => {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const stepSize = Math.max(1, screwRadius * 0.5);
  const steps = Math.max(1, Math.ceil(dist / stepSize));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = from.x + (to.x - from.x) * t;
    const y = from.y + (to.y - from.y) * t;
    if (isSocketObstructed({ x, y }, planks, screwRadius)) {
      return true;
    }
  }
  return false;
};
