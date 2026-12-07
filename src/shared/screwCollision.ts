import type { PieceShape, Point } from './types';

export const SCREW_SHAFT_RADIUS = 6;
export const SCREW_HEAD_RADIUS = 6;
export const SCREW_RADIUS = SCREW_SHAFT_RADIUS;
export const GROMMET_OUTER_RADIUS = 12;
export const GROMMET_RING_WIDTH = 3;
export const GROMMET_INNER_RADIUS = GROMMET_OUTER_RADIUS - GROMMET_RING_WIDTH;
export const DEFAULT_HOLE_RADIUS = GROMMET_INNER_RADIUS;

export const CURVED_LENS_Y_FACTOR = 0.85;
export const CURVED_LENS_X_FACTOR = 0.25;

export const getStraightCornerRadius = (width: number): number => Math.min(5, width / 2);

const evalCubicBezier = (p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point => {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
};

const evalQuadBezier = (p0: Point, p1: Point, p2: Point, t: number): Point => {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
};

export const getPlankOutlinePolygon = (
  shape: PieceShape,
  length: number,
  width: number,
  curveSegments = 16
): Point[] => {
  const hw = length / 2;
  const hh = width / 2;
  const pts: Point[] = [];

  if (shape === 'STRAIGHT') {
    const r = getStraightCornerRadius(width);
    const pushQuad = (p0: Point, p1: Point, p2: Point) => {
      for (let i = 0; i < curveSegments; i += 1) {
        pts.push(evalQuadBezier(p0, p1, p2, i / curveSegments));
      }
    };
    pushQuad({ x: hw - r, y: -hh }, { x: hw, y: -hh }, { x: hw, y: -hh + r });
    pushQuad({ x: hw, y: hh - r }, { x: hw, y: hh }, { x: hw - r, y: hh });
    pushQuad({ x: -hw + r, y: hh }, { x: -hw, y: hh }, { x: -hw, y: hh - r });
    pushQuad({ x: -hw, y: -hh + r }, { x: -hw, y: -hh }, { x: -hw + r, y: -hh });
    return pts;
  }

  const topP0 = { x: -hw, y: 0 };
  const topP1 = { x: -length * CURVED_LENS_X_FACTOR, y: -width * CURVED_LENS_Y_FACTOR };
  const topP2 = { x: length * CURVED_LENS_X_FACTOR, y: -width * CURVED_LENS_Y_FACTOR };
  const topP3 = { x: hw, y: 0 };
  const botP1 = { x: length * CURVED_LENS_X_FACTOR, y: width * CURVED_LENS_Y_FACTOR };
  const botP2 = { x: -length * CURVED_LENS_X_FACTOR, y: width * CURVED_LENS_Y_FACTOR };

  for (let i = 0; i < curveSegments; i += 1) {
    pts.push(evalCubicBezier(topP0, topP1, topP2, topP3, i / curveSegments));
  }
  for (let i = 0; i < curveSegments; i += 1) {
    pts.push(evalCubicBezier(topP3, botP1, botP2, topP0, i / curveSegments));
  }
  return pts;
};

const pointInPolygon = (px: number, py: number, poly: Point[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const pi = poly[i];
    const pj = poly[j];
    if (!pi || !pj) continue;
    const intersects =
      pi.y > py !== pj.y > py &&
      px < ((pj.x - pi.x) * (py - pi.y)) / (pj.y - pi.y) + pi.x;
    if (intersects) inside = !inside;
  }
  return inside;
};

const distSqPointToSegment = (px: number, py: number, a: Point, b: Point): number => {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq === 0) return (px - a.x) ** 2 + (py - a.y) ** 2;
  const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / lenSq));
  const projX = a.x + t * vx;
  const projY = a.y + t * vy;
  return (px - projX) ** 2 + (py - projY) ** 2;
};

const circleIntersectsPolygon = (cx: number, cy: number, radius: number, poly: Point[]): boolean => {
  if (pointInPolygon(cx, cy, poly)) return true;
  const rSq = radius * radius;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[j];
    const b = poly[i];
    if (a && b && distSqPointToSegment(cx, cy, a, b) < rSq) {
      return true;
    }
  }
  return false;
};

export type PlankCollider = {
  id: string;
  shape?: PieceShape;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  layer: number;
  holeLocalOffsets: Point[];
  holeRadius?: number;
};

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

  const outline = getPlankOutlinePolygon(plank.shape ?? 'STRAIGHT', plank.length, plank.width);
  if (!circleIntersectsPolygon(lx, ly, screwRadius, outline)) {
    return false;
  }

  const holeRadius = plank.holeRadius ?? GROMMET_INNER_RADIUS;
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
  screwRadius: number = SCREW_SHAFT_RADIUS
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
  screwRadius: number = SCREW_SHAFT_RADIUS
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
