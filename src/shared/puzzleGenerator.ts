import { type Difficulty, type PieceShape, type Point, type Puzzle, type PuzzlePiece, type PuzzleSocket } from './types.ts';
import { createPuzzleRng } from './rng.ts';
import { isSocketObstructed, type PlankCollider } from './screwCollision.ts';

export const LOGICAL_WIDTH = 480;
export const LOGICAL_HEIGHT = 360;
export const BOARD_WIDTH = LOGICAL_WIDTH;
export const BOARD_HEIGHT = LOGICAL_HEIGHT;
export const BOARD_CENTER_X = LOGICAL_WIDTH / 2;
export const BOARD_CENTER_Y = LOGICAL_HEIGHT / 2;

const HARD_SILHOUETTES: Puzzle['silhouette'][] = ['LOTUS', 'SPIRAL_MANDALA', 'ORNATE_LANTERN'];
const PALETTES: Record<Difficulty, string[]> = {
  EASY: ['#9a6037', '#bd8852', '#d2ad75', '#765039'],
  MEDIUM: ['#53636a', '#b7634c', '#9c694d', '#87959a'],
  HARD: ['#235c87', '#d89a2e', '#348060', '#ce6455', '#d0b367'],
};

type PieceTemplate = {
  p1: Point;
  p2: Point;
  shape: PieceShape;
  layer: number;
  width: number;
  colorGroup: string;
};

type EndpointOptions = {
  p1: Point;
  p2: Point;
  shape: PieceShape;
  layer: number;
  width: number;
  colorGroup: string;
};

const makeEndpoints = ({
  p1,
  p2,
  shape,
  layer,
  width,
  colorGroup,
}: EndpointOptions): PieceTemplate => ({ p1, p2, shape, layer, width, colorGroup });

const makeSegment = (
  x: number,
  y: number,
  angle: number,
  holeSpan: number,
  shape: PieceShape,
  layer: number,
  width: number,
  colorGroup: string
): PieceTemplate => {
  const halfSpan = holeSpan / 2;
  const axis = { x: Math.cos(angle), y: Math.sin(angle) };
  return makeEndpoints({
    p1: { x: x - axis.x * halfSpan, y: y - axis.y * halfSpan },
    p2: { x: x + axis.x * halfSpan, y: y + axis.y * halfSpan },
    shape,
    layer,
    width,
    colorGroup,
  });
};

const silhouetteTitle = (silhouette: Puzzle['silhouette']): string => {
  switch (silhouette) {
    case 'SPIRAL_MANDALA': return 'Twisted Pinwheel';
    case 'ORNATE_LANTERN': return 'Woven Basket';
    default: return 'Crosshatch Lattice';
  }
};

export const isDifficulty = (value: unknown): value is Difficulty =>
  value === 'EASY' || value === 'MEDIUM' || value === 'HARD';

export const getTodayUtcDateKey = (date = new Date()): string => date.toISOString().slice(0, 10);

const mediumTemplates = (): PieceTemplate[] => {
  const straight = (p1: Point, p2: Point, layer: number, colorGroup: string) =>
    makeEndpoints({ p1, p2, shape: 'STRAIGHT', layer, width: 17, colorGroup });
  return [
    straight({ x: 68, y: 52 }, { x: BOARD_CENTER_X, y: 132 }, 0, 'outer-upper'),
    straight({ x: BOARD_CENTER_X, y: 132 }, { x: 412, y: 52 }, 0, 'outer-upper'),
    straight({ x: 68, y: 308 }, { x: BOARD_CENTER_X, y: 228 }, 1, 'outer-lower'),
    straight({ x: BOARD_CENTER_X, y: 228 }, { x: 412, y: 308 }, 1, 'outer-lower'),
    straight({ x: 128, y: 112 }, { x: BOARD_CENTER_X, y: 162 }, 2, 'inner-upper'),
    straight({ x: BOARD_CENTER_X, y: 162 }, { x: 352, y: 112 }, 2, 'inner-upper'),
    straight({ x: 128, y: 248 }, { x: BOARD_CENTER_X, y: 198 }, 2, 'inner-lower'),
    straight({ x: BOARD_CENTER_X, y: 198 }, { x: 352, y: 248 }, 2, 'inner-lower'),
    straight({ x: 68, y: 52 }, { x: 412, y: 52 }, 3, 'upper-tie'),
    straight({ x: 68, y: 308 }, { x: 412, y: 308 }, 3, 'lower-tie'),
  ];
};

const easyPathTemplates = (points: Point[], colorGroup: string): PieceTemplate[] => points.slice(1).map((point, index) => {
  const previous = points[index] ?? point;
  return makeEndpoints({
    p1: previous,
    p2: point,
    shape: (['STRAIGHT', 'CURVED_ARC', 'PETAL'] as PieceShape[])[index % 3] ?? 'STRAIGHT',
    layer: index % 3,
    width: 16,
    colorGroup: `${colorGroup}-${index}`,
  });
});

const easyLadderTemplates = (): PieceTemplate[] => easyPathTemplates([
  { x: 70, y: 70 }, { x: 70, y: 150 }, { x: 160, y: 150 }, { x: 160, y: 70 },
  { x: 250, y: 70 }, { x: 250, y: 150 }, { x: 340, y: 150 }, { x: 340, y: 70 },
  { x: 410, y: 70 }, { x: 410, y: 160 }, { x: 340, y: 250 },
], 'ladder-path');

const easyDiamondTemplates = (): PieceTemplate[] => easyPathTemplates([
  { x: 240, y: 42 }, { x: 360, y: 102 }, { x: 420, y: 180 }, { x: 360, y: 258 },
  { x: 240, y: 318 }, { x: 120, y: 258 }, { x: 60, y: 180 }, { x: 120, y: 102 },
  { x: 240, y: 52 }, { x: 180, y: 150 }, { x: 300, y: 220 },
], 'diamond-weave');

const easyCrossbarTemplates = (): PieceTemplate[] => easyPathTemplates([
  { x: 70, y: 78 }, { x: 160, y: 90 }, { x: 250, y: 78 }, { x: 340, y: 90 },
  { x: 410, y: 130 }, { x: 370, y: 190 }, { x: 280, y: 202 }, { x: 190, y: 190 },
  { x: 100, y: 202 }, { x: 70, y: 260 }, { x: 160, y: 278 }, { x: 250, y: 260 },
], 'crossbar-path');

const hardTemplates = (radialCount: number, radiusScale = 1): PieceTemplate[] => {
  const templates: PieceTemplate[] = [];
  const groups: Array<{
    shape: PieceShape;
    layer: number;
    radius: number;
    angleOffset: number;
    holeSpan: number;
    width: number;
  }> = [
    { shape: 'STRAIGHT', layer: 0, radius: 66, angleOffset: 0, holeSpan: 64, width: 14 },
    { shape: 'CURVED_ARC', layer: 1, radius: 76, angleOffset: Math.PI / 2, holeSpan: 64, width: 16 },
    { shape: 'STRAIGHT', layer: 2, radius: 108, angleOffset: 0, holeSpan: 64, width: 15 },
    { shape: 'PETAL', layer: 3, radius: 118, angleOffset: Math.PI / 2, holeSpan: 72, width: 18 },
  ];

  groups.forEach((group, groupIndex) => {
    for (let index = 0; index < radialCount; index += 1) {
      const angle = (index * Math.PI * 2) / radialCount;
      templates.push(makeSegment(
        BOARD_CENTER_X + Math.cos(angle) * group.radius * radiusScale,
        BOARD_CENTER_Y + Math.sin(angle) * group.radius * radiusScale,
        angle + group.angleOffset,
        group.holeSpan,
        group.shape,
        group.layer,
        group.width,
        `radial-${groupIndex}`
      ));
    }
  });
  return templates;
};

const crosshatchLatticeTemplates = (flipWeave: boolean, spacingScale = 1): PieceTemplate[] => {
  const step = 21.5 * spacingScale;
  const grid = (i: number, j: number): Point => ({
    x: BOARD_CENTER_X + (i + j) * step,
    y: BOARD_CENTER_Y + (i - j) * step,
  });
  const layerA = flipWeave ? 2 : 1;
  const layerB = flipWeave ? 1 : 2;
  const templates: PieceTemplate[] = [];
  const add = (
    a: [number, number],
    b: [number, number],
    shape: PieceShape,
    layer: number,
    width: number,
    colorGroup: string
  ) => {
    templates.push(makeEndpoints({
      p1: grid(a[0], a[1]),
      p2: grid(b[0], b[1]),
      shape,
      layer,
      width,
      colorGroup,
    }));
  };

  add([-3, -2], [-3, 1], 'CURVED_ARC', 0, 16, 'arch-outer');
  add([3, -1], [3, 2], 'CURVED_ARC', 0, 16, 'arch-outer');
  add([-1, -3], [2, -3], 'CURVED_ARC', 0, 16, 'arch-outer');
  add([-2, 3], [1, 3], 'CURVED_ARC', 0, 16, 'arch-outer');

  add([-2, -2], [-1, 0], 'PETAL', 0, 16, 'petal-core');
  add([2, 2], [1, 0], 'PETAL', 0, 16, 'petal-core');
  add([-2, 2], [0, 1], 'PETAL', 0, 16, 'petal-core');
  add([2, -2], [0, -1], 'PETAL', 0, 16, 'petal-core');

  add([-3, -3], [-3, -1], 'STRAIGHT', layerA, 13, 'weave-a');
  add([-3, 0], [-3, 3], 'STRAIGHT', layerA, 13, 'weave-a');
  add([-2, -3], [-2, -1], 'STRAIGHT', layerA, 14, 'weave-a');
  add([-2, 0], [-2, 3], 'STRAIGHT', layerA, 14, 'weave-a');
  add([-1, -2], [-1, 0], 'STRAIGHT', layerA, 14, 'weave-a');
  add([-1, 1], [-1, 3], 'STRAIGHT', layerA, 14, 'weave-a');
  add([1, -3], [1, -1], 'STRAIGHT', layerA, 14, 'weave-a');
  add([1, 0], [1, 2], 'STRAIGHT', layerA, 14, 'weave-a');
  add([2, -3], [2, 0], 'STRAIGHT', layerA, 14, 'weave-a');
  add([2, 1], [2, 3], 'STRAIGHT', layerA, 14, 'weave-a');
  add([3, -3], [3, 0], 'STRAIGHT', layerA, 13, 'weave-a');
  add([3, 1], [3, 3], 'STRAIGHT', layerA, 13, 'weave-a');

  add([-3, -3], [-1, -3], 'STRAIGHT', layerB, 13, 'weave-b');
  add([0, -3], [3, -3], 'STRAIGHT', layerB, 13, 'weave-b');
  add([-2, -2], [0, -2], 'STRAIGHT', layerB, 14, 'weave-b');
  add([1, -2], [3, -2], 'STRAIGHT', layerB, 14, 'weave-b');
  add([-3, -1], [-1, -1], 'STRAIGHT', layerB, 14, 'weave-b');
  add([1, -1], [3, -1], 'STRAIGHT', layerB, 14, 'weave-b');
  add([-3, 1], [-1, 1], 'STRAIGHT', layerB, 14, 'weave-b');
  add([1, 1], [3, 1], 'STRAIGHT', layerB, 14, 'weave-b');
  add([-3, 2], [-1, 2], 'STRAIGHT', layerB, 14, 'weave-b');
  add([0, 2], [2, 2], 'STRAIGHT', layerB, 14, 'weave-b');
  add([-3, 3], [0, 3], 'STRAIGHT', layerB, 13, 'weave-b');
  add([1, 3], [3, 3], 'STRAIGHT', layerB, 13, 'weave-b');

  add([-2, 0], [0, -2], 'STRAIGHT', 3, 15, 'lock-top');
  add([0, 2], [2, 0], 'STRAIGHT', 3, 15, 'lock-top');
  add([0, -3], [0, 0], 'STRAIGHT', 3, 14, 'lock-mid');
  add([0, 1], [0, 3], 'STRAIGHT', 3, 14, 'lock-mid');
  return templates;
};

const twistedPinwheelTemplates = (flipWeave: boolean, radialScale = 1): PieceTemplate[] => {
  const templates: PieceTemplate[] = [];
  const polar = (radius: number, angle: number): Point => ({
    x: BOARD_CENTER_X + Math.cos(angle) * radius * radialScale,
    y: BOARD_CENTER_Y + Math.sin(angle) * radius * radialScale,
  });
  const layer1 = flipWeave ? 2 : 1;
  const layer2 = flipWeave ? 1 : 2;

  for (let quadrant = 0; quadrant < 4; quadrant += 1) {
    const a0 = (quadrant * Math.PI) / 2;
    const a1 = ((quadrant + 1) * Math.PI) / 2;
    const a2 = ((quadrant + 2) * Math.PI) / 2;

    const outer = polar(128, a0 + 0.06);
    const mid1 = polar(116, a0 - 0.38);
    const mid1Next = polar(116, a1 - 0.38);
    const mid2 = polar(84, a0 + 0.54);
    const mid2Next = polar(84, a1 + 0.54);
    const inner = polar(54, a0 + 0.04);
    const core = polar(34, a0 + Math.PI / 4);
    const petalEnd = polar(130, a0 + 0.72);
    const pinNext = polar(130, a1 + 0.72);
    const lockPt = polar(65, a0 - 0.64);
    const lockNext = polar(65, a1 - 0.64);
    const lockOpp = polar(65, a2 - 0.64);
    const rib = polar(118, a0 + 0.42);

    templates.push(makeEndpoints({ p1: outer, p2: mid1Next, shape: 'PETAL', layer: 0, width: 17, colorGroup: 'outer-petal' }));
    templates.push(makeEndpoints({ p1: core, p2: mid2Next, shape: 'CURVED_ARC', layer: 0, width: 15, colorGroup: 'core-arc' }));
    templates.push(makeEndpoints({ p1: outer, p2: mid2, shape: 'STRAIGHT', layer: layer1, width: 14, colorGroup: 'skew-brace' }));
    templates.push(makeEndpoints({ p1: mid1, p2: inner, shape: 'STRAIGHT', layer: layer1, width: 14, colorGroup: 'spoke-1' }));
    templates.push(makeEndpoints({ p1: inner, p2: rib, shape: 'STRAIGHT', layer: layer2, width: 14, colorGroup: 'pinwheel-arm' }));
    templates.push(makeEndpoints({ p1: rib, p2: pinNext, shape: 'STRAIGHT', layer: layer2, width: 14, colorGroup: 'outer-pinwheel' }));
    templates.push(makeEndpoints({ p1: petalEnd, p2: lockNext, shape: 'CURVED_ARC', layer: 3, width: 15, colorGroup: 'weave-arc' }));
    if (quadrant < 2) {
      templates.push(makeEndpoints({ p1: lockPt, p2: lockOpp, shape: 'STRAIGHT', layer: 3, width: 15, colorGroup: 'center-lock' }));
      templates.push(makeEndpoints({ p1: core, p2: polar(34, a2 + Math.PI / 4), shape: 'STRAIGHT', layer: layer2, width: 14, colorGroup: 'core-x' }));
    }
    const crownStart = polar(92, a0 - 0.10);
    const crownEnd = polar(125, a0 + 0.98);
    templates.push(makeEndpoints({ p1: crownStart, p2: crownEnd, shape: 'STRAIGHT', layer: 3, width: 14, colorGroup: 'crown-lock' }));
  }
  return templates;
};

const wovenBasketTemplates = (flipWeave: boolean, spacingScale = 1): PieceTemplate[] => {
  const coords = [-115, -69, -23, 23, 69, 115].map((coordinate) => coordinate * spacingScale);
  const grid = (col: number, row: number): Point => ({
    x: BOARD_CENTER_X + (coords[col] ?? 0),
    y: BOARD_CENTER_Y + (coords[row] ?? 0),
  });
  const layerV = flipWeave ? 2 : 1;
  const layerH = flipWeave ? 1 : 2;
  const templates: PieceTemplate[] = [];
  const add = (
    a: [number, number],
    b: [number, number],
    shape: PieceShape,
    layer: number,
    width: number,
    colorGroup: string
  ) => {
    templates.push(makeEndpoints({
      p1: grid(a[0], a[1]),
      p2: grid(b[0], b[1]),
      shape,
      layer,
      width,
      colorGroup,
    }));
  };

  add([0, 1], [0, 4], 'CURVED_ARC', 0, 16, 'bracket');
  add([5, 1], [5, 4], 'CURVED_ARC', 0, 16, 'bracket');
  add([1, 0], [4, 0], 'CURVED_ARC', 0, 16, 'bracket');
  add([1, 5], [4, 5], 'CURVED_ARC', 0, 16, 'bracket');

  add([0, 0], [1, 2], 'STRAIGHT', 0, 14, 'x-brace');
  add([5, 0], [4, 2], 'STRAIGHT', 0, 14, 'x-brace');
  add([0, 5], [1, 3], 'STRAIGHT', 0, 14, 'x-brace');
  add([5, 5], [4, 3], 'STRAIGHT', 0, 14, 'x-brace');

  add([0, 0], [0, 2], 'STRAIGHT', layerV, 14, 'v-slat');
  add([0, 3], [0, 5], 'STRAIGHT', layerV, 14, 'v-slat');
  add([1, 0], [1, 3], 'STRAIGHT', layerV, 14, 'v-slat');
  add([1, 1], [1, 4], 'STRAIGHT', layerV, 14, 'v-slat');
  add([2, 0], [2, 2], 'STRAIGHT', layerV, 14, 'v-slat');
  add([2, 3], [2, 5], 'STRAIGHT', layerV, 14, 'v-slat');
  add([3, 0], [3, 2], 'STRAIGHT', layerV, 14, 'v-slat');
  add([3, 3], [3, 5], 'STRAIGHT', layerV, 14, 'v-slat');
  add([4, 1], [4, 4], 'STRAIGHT', layerV, 14, 'v-slat');
  add([4, 0], [4, 3], 'STRAIGHT', layerV, 14, 'v-slat');
  add([5, 0], [5, 2], 'STRAIGHT', layerV, 14, 'v-slat');
  add([5, 3], [5, 5], 'STRAIGHT', layerV, 14, 'v-slat');

  add([0, 1], [2, 1], 'STRAIGHT', layerH, 14, 'h-bar');
  add([3, 1], [5, 1], 'STRAIGHT', layerH, 14, 'h-bar');
  add([0, 2], [2, 2], 'STRAIGHT', layerH, 14, 'h-bar');
  add([3, 2], [5, 2], 'STRAIGHT', layerH, 14, 'h-bar');
  add([0, 3], [2, 3], 'STRAIGHT', layerH, 14, 'h-bar');
  add([3, 3], [5, 3], 'STRAIGHT', layerH, 14, 'h-bar');
  add([0, 4], [2, 4], 'STRAIGHT', layerH, 14, 'h-bar');
  add([3, 4], [5, 4], 'STRAIGHT', layerH, 14, 'h-bar');
  add([1, 1], [3, 0], 'STRAIGHT', layerH, 14, 'h-bar');
  add([2, 0], [4, 1], 'STRAIGHT', layerH, 14, 'h-bar');

  add([2, 1], [3, 4], 'PETAL', 3, 16, 'top-chevron');
  add([3, 1], [2, 4], 'PETAL', 3, 16, 'top-chevron');
  add([1, 4], [3, 5], 'STRAIGHT', 3, 14, 'top-lock');
  add([2, 5], [4, 4], 'STRAIGHT', 3, 14, 'top-lock');
  return templates;
};

const hardWovenTemplates = (silhouette: Puzzle['silhouette'], flipWeave: boolean, spacingScale = 1): PieceTemplate[] => {
  switch (silhouette) {
    case 'SPIRAL_MANDALA':
      return twistedPinwheelTemplates(flipWeave, spacingScale);
    case 'ORNATE_LANTERN':
      return wovenBasketTemplates(flipWeave, spacingScale);
    default:
      return crosshatchLatticeTemplates(flipWeave, spacingScale);
  }
};

const varyDailyPattern = (
  templates: PieceTemplate[],
  random: () => number,
  allowQuarterTurns = true,
  scaleX = 1,
  scaleY = 1
): PieceTemplate[] => {
  const turns = allowQuarterTurns ? Math.floor(random() * 4) : Math.floor(random() * 2) * 2;
  const mirror = random() < 0.5;
  const rotate = (point: Point): Point => {
    const x = (mirror ? -1 : 1) * (point.x - BOARD_CENTER_X);
    const y = point.y - BOARD_CENTER_Y;
    const angle = turns * Math.PI / 2;
    return {
      x: BOARD_CENTER_X + (x * Math.cos(angle) - y * Math.sin(angle)) * scaleX,
      y: BOARD_CENTER_Y + (x * Math.sin(angle) + y * Math.cos(angle)) * scaleY,
    };
  };
  return templates.map((template) => ({ ...template, p1: rotate(template.p1), p2: rotate(template.p2) }));
};

const parkingSockets = (difficulty: Difficulty): PuzzleSocket[] => [
  { id: 'socket-parking-0', x: BOARD_CENTER_X, y: 18, open: true, hasScrew: false },
  ...(difficulty === 'EASY'
    ? [{ id: 'socket-parking-1', x: BOARD_CENTER_X, y: 342, open: true, hasScrew: false }]
    : [
        { id: 'socket-parking-1', x: BOARD_CENTER_X - 120, y: 342, open: true, hasScrew: false },
        { id: 'socket-parking-2', x: BOARD_CENTER_X + 120, y: 342, open: true, hasScrew: false },
      ]),
];

const createPuzzle = (difficulty: Difficulty, dateKey: string): Puzzle => {
  const parsedDate = Date.parse(`${dateKey}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
    Number.isNaN(parsedDate) ||
    new Date(parsedDate).toISOString().slice(0, 10) !== dateKey
  ) {
    throw new Error(`Invalid puzzle date key: ${dateKey}`);
  }

  const random = createPuzzleRng(dateKey, difficulty);
  const dayIndex = Math.floor(
    (parsedDate - Date.parse('2020-01-01T00:00:00Z')) / 86_400_000
  );
  // A four-day structural cycle guarantees no family repeats within any four-day window.
  const familyIndex = ((dayIndex % 4) + 4) % 4;
  const hardSilhouetteIndex = familyIndex % HARD_SILHOUETTES.length;
  const silhouette: Puzzle['silhouette'] = difficulty === 'EASY'
    ? 'FRAME'
    : difficulty === 'MEDIUM'
      ? 'TRUSS'
      : HARD_SILHOUETTES[hardSilhouetteIndex] ?? 'LOTUS';
  const radialCount = 6;
  const flipWeave = random() < 0.5;
  const geometryScale = 1 + random() * 0.05;
  const radialScale = 0.92 + random() * 0.08;
  const familyNames: Record<Difficulty, string[]> = {
    EASY: ['Woven Truss', 'Ladder Loom', 'Diamond Brace', 'Crossbar Frame'],
    MEDIUM: ['Sixfold Mandala', 'Woven Basket', 'Crosshatch Lattice', 'Twisted Pinwheel'],
    HARD: ['Crosshatch Lattice', 'Twisted Pinwheel', 'Woven Basket', 'Eightfold Mandala'],
  };
  const patternFamily = familyNames[difficulty][familyIndex] ?? familyNames[difficulty][0] ?? silhouetteTitle(silhouette);
  const familyTemplates: Record<Difficulty, PieceTemplate[][]> = {
    EASY: [mediumTemplates(), easyLadderTemplates(), easyDiamondTemplates(), easyCrossbarTemplates()],
    MEDIUM: [hardTemplates(radialCount, radialScale), wovenBasketTemplates(flipWeave, geometryScale), crosshatchLatticeTemplates(flipWeave, geometryScale), twistedPinwheelTemplates(flipWeave, geometryScale)],
    HARD: [
      hardWovenTemplates('LOTUS', flipWeave, geometryScale),
      hardWovenTemplates('SPIRAL_MANDALA', flipWeave, geometryScale),
      hardWovenTemplates('ORNATE_LANTERN', flipWeave, geometryScale),
      hardTemplates(8, radialScale),
    ],
  };
  const selectedTemplates = familyTemplates[difficulty][familyIndex] ?? familyTemplates[difficulty][0] ?? [];
  const templates = difficulty === 'EASY'
    ? varyDailyPattern(selectedTemplates, random, false, 0.88 + random() * 0.12, 0.88 + random() * 0.12)
    : varyDailyPattern(selectedTemplates, random);

  const vertices: Point[] = [];
  const vertexIndex = (point: Point): number => {
    const existing = vertices.findIndex((vertex) => Math.hypot(vertex.x - point.x, vertex.y - point.y) <= 4);
    if (existing >= 0) return existing;
    vertices.push({ ...point });
    return vertices.length - 1;
  };
  const templateVertices = templates.map((template) => ({
    first: vertexIndex(template.p1),
    second: vertexIndex(template.p2),
  }));
  const sockets: PuzzleSocket[] = vertices.map((vertex, index) => ({
    id: `socket-joint-${index}`,
    x: vertex.x,
    y: vertex.y,
    open: false,
    hasScrew: true,
  }));
  sockets.push(...parkingSockets(difficulty));

  const colors = PALETTES[difficulty];
  const colorByGroup = new Map<string, string>();
  const pieces: PuzzlePiece[] = templates.map((template, index) => {
    let color = colorByGroup.get(template.colorGroup);
    if (!color) {
      color = colors[Math.floor(random() * colors.length)] ?? colors[0] ?? '#9a6037';
      colorByGroup.set(template.colorGroup, color);
    }
    const pair = templateVertices[index];
    if (!pair) throw new Error(`Missing endpoint mapping for generated plank ${index}`);
    if (pair.first === pair.second) {
      throw new Error(`Generated plank ${index} collapsed to a single socket`);
    }
    const p1 = vertices[pair.first];
    const p2 = vertices[pair.second];
    if (!p1 || !p2) throw new Error(`Missing joint for generated plank ${index}`);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const holeSpan = Math.hypot(dx, dy);
    const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const angle = Math.atan2(dy, dx);
    const firstSocketId = `socket-joint-${pair.first}`;
    const secondSocketId = `socket-joint-${pair.second}`;
    return {
      id: `piece-${index}`,
      shape: template.shape,
      layer: template.layer,
      x: center.x,
      y: center.y,
      angle,
      length: holeSpan + 28,
      width: template.width,
      color,
      pins: [`pin-joint-${pair.first}`, `pin-joint-${pair.second}`],
      holeSocketIds: [firstSocketId, secondSocketId],
      holeLocalOffsets: [{ x: -holeSpan / 2, y: 0 }, { x: holeSpan / 2, y: 0 }],
    };
  });

  const puzzle: Puzzle = {
    dateKey,
    difficulty,
    title: patternFamily,
    patternFamily,
    silhouette,
    pieces,
    sockets,
    solution: [],
  };
  const solution = verifyPuzzleSolvable(puzzle);
  if (!solution) throw new Error(`Generated ${difficulty} puzzle is not solvable`);
  assertSpawnInvariant(puzzle);
  puzzle.solution = solution;
  return puzzle;
};

const assertSpawnInvariant = (puzzle: Puzzle): void => {
  const socketsById = new Map(puzzle.sockets.map((socket) => [socket.id, socket]));
  const planksByScrew = new Map<string, string[]>();
  const activeHoleIdsByPlank = new Map<string, string[]>();
  const seenPairs = new Set<string>();

  for (const piece of puzzle.pieces) {
    if (piece.holeLocalOffsets.length < 2) {
      throw new Error(`Plank ${piece.id} has fewer than 2 holes at spawn`);
    }
    if (new Set(piece.holeSocketIds).size < 2) {
      throw new Error(`Plank ${piece.id} does not pin 2 distinct sockets at spawn`);
    }
    let hasSpacedPair = false;
    for (let i = 0; i < piece.holeLocalOffsets.length; i += 1) {
      const a = piece.holeLocalOffsets[i];
      if (!a) continue;
      for (let j = i + 1; j < piece.holeLocalOffsets.length; j += 1) {
        const b = piece.holeLocalOffsets[j];
        if (b && Math.hypot(a.x - b.x, a.y - b.y) >= 60) {
          hasSpacedPair = true;
          break;
        }
      }
      if (hasSpacedPair) break;
    }
    if (!hasSpacedPair) {
      throw new Error(`Plank ${piece.id} holes are not spaced at least 60px apart at spawn`);
    }
    const activeHoleIds = [...new Set(
      piece.holeSocketIds.filter((socketId) => socketsById.get(socketId)?.hasScrew === true)
    )];
    if (activeHoleIds.length < 2) {
      throw new Error(`Plank ${piece.id} has only ${activeHoleIds.length} active screw(s) at spawn`);
    }
    const pairKey = [...activeHoleIds].sort().join('|');
    if (seenPairs.has(pairKey)) {
      throw new Error(`Plank ${piece.id} shares both screw holes with another plank`);
    }
    seenPairs.add(pairKey);
    activeHoleIdsByPlank.set(piece.id, activeHoleIds);
    for (const socketId of activeHoleIds) {
      const list = planksByScrew.get(socketId) ?? [];
      list.push(piece.id);
      planksByScrew.set(socketId, list);
    }
  }

  for (const [socketId, connectedPlanks] of planksByScrew) {
    if (connectedPlanks.length > 2) {
      throw new Error(`Screw ${socketId} connects ${connectedPlanks.length} planks (max 2 allowed)`);
    }
    const droppedToZero = connectedPlanks.filter((pieceId) => {
      const active = activeHoleIdsByPlank.get(pieceId) ?? [];
      return active.filter((id) => id !== socketId).length === 0;
    });
    if (droppedToZero.length > 1) {
      throw new Error(
        `Removing screw ${socketId} would drop ${droppedToZero.length} planks to 0 pins simultaneously`
      );
    }
  }
};

export const generatePuzzle = (difficulty: Difficulty, dateKey: string): Puzzle =>
  createPuzzle(difficulty, dateKey);

export const generateDailyPuzzles = (dateKey: string): Record<Difficulty, Puzzle> => ({
  EASY: createPuzzle('EASY', dateKey),
  MEDIUM: createPuzzle('MEDIUM', dateKey),
  HARD: createPuzzle('HARD', dateKey),
});

const SOLVER_SNAP_TOLERANCE = 15;
const SOLVER_MAX_NODES = 8000;

const getSwungCollider = (piece: PuzzlePiece, anchorSocket: PuzzleSocket): PlankCollider => {
  const index = piece.holeSocketIds.indexOf(anchorSocket.id);
  const localHole = piece.holeLocalOffsets[index];
  const dist = localHole ? Math.hypot(localHole.x, localHole.y) : 0;
  const angle = localHole && localHole.x < 0 ? Math.PI / 2 : -Math.PI / 2;
  return {
    id: piece.id,
    shape: piece.shape,
    x: anchorSocket.x,
    y: anchorSocket.y + dist,
    angle,
    length: piece.length,
    width: piece.width,
    layer: piece.layer,
    holeLocalOffsets: piece.holeLocalOffsets,
  };
};

const toWorldHole = (collider: PlankCollider, local: Point): Point => {
  const cos = Math.cos(collider.angle);
  const sin = Math.sin(collider.angle);
  return {
    x: collider.x + local.x * cos - local.y * sin,
    y: collider.y + local.x * sin + local.y * cos,
  };
};

export const verifyPuzzleSolvable = (
  puzzle: Puzzle
): Array<{ pinId: string; socketId: string }> | null => {
  const socketsById = new Map(puzzle.sockets.map((socket) => [socket.id, socket]));
  const pieceById = new Map(puzzle.pieces.map((piece) => [piece.id, piece]));
  const pinIds: string[] = [];
  const pinToSocket = new Map<string, string>();
  const pinToPieces = new Map<string, string[]>();

  for (const piece of puzzle.pieces) {
    if (
      piece.pins.length < 2 ||
      new Set(piece.pins).size < 2 ||
      piece.pins.length !== piece.holeSocketIds.length ||
      piece.pins.length !== piece.holeLocalOffsets.length
    ) return null;

    for (const [index, pinId] of piece.pins.entries()) {
      const socketId = piece.holeSocketIds[index];
      const socket = socketId ? socketsById.get(socketId) : undefined;
      const offset = piece.holeLocalOffsets[index];
      if (
        !socketId ||
        !socket ||
        !socket.hasScrew ||
        !offset ||
        Math.hypot(offset.x, offset.y) < piece.length * 0.2
      ) return null;

      const recordedSocket = pinToSocket.get(pinId);
      if (recordedSocket && recordedSocket !== socketId) return null;
      if (!recordedSocket) {
        pinToSocket.set(pinId, socketId);
        pinIds.push(pinId);
      }
      const list = pinToPieces.get(pinId) ?? [];
      list.push(piece.id);
      pinToPieces.set(pinId, list);
    }
  }

  const initialColliders: PlankCollider[] = puzzle.pieces.map((piece) => ({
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
  const initialParking = puzzle.sockets.filter((socket) => socket.open && !socket.hasScrew);
  if (initialParking.length === 0) return null;
  if (initialParking.some((socket) => isSocketObstructed(socket, initialColliders))) return null;

  let visitedNodes = 0;
  const visitedStates = new Set<string>();

  const search = (
    movedPins: Set<string>,
    occupiedSockets: Set<string>,
    activePieces: Set<string>,
    path: Array<{ pinId: string; socketId: string }>
  ): Array<{ pinId: string; socketId: string }> | null => {
    if (activePieces.size === 0) return path;
    visitedNodes += 1;
    if (visitedNodes > SOLVER_MAX_NODES) return null;

    const stateKey = `${[...occupiedSockets].sort().join(',')}|${[...activePieces].sort().join(',')}`;
    if (visitedStates.has(stateKey)) return null;
    visitedStates.add(stateKey);

    const activeColliders: PlankCollider[] = [];
    const activeHolePositions: Point[] = [];
    for (const pieceId of activePieces) {
      const piece = pieceById.get(pieceId);
      if (!piece) continue;
      const remainingSocketIds = piece.holeSocketIds.filter((_, idx) => {
        const pinId = piece.pins[idx];
        return pinId !== undefined && !movedPins.has(pinId);
      });
      if (remainingSocketIds.length === 1) {
        const anchorId = remainingSocketIds[0];
        const anchorSocket = anchorId ? socketsById.get(anchorId) : undefined;
        if (anchorSocket) {
          const swung = getSwungCollider(piece, anchorSocket);
          activeColliders.push(swung);
          for (const local of piece.holeLocalOffsets) {
            activeHolePositions.push(toWorldHole(swung, local));
          }
          continue;
        }
      }
      const baseCollider: PlankCollider = {
        id: piece.id,
        shape: piece.shape,
        x: piece.x,
        y: piece.y,
        angle: piece.angle,
        length: piece.length,
        width: piece.width,
        layer: piece.layer,
        holeLocalOffsets: piece.holeLocalOffsets,
      };
      activeColliders.push(baseCollider);
      for (const local of piece.holeLocalOffsets) {
        activeHolePositions.push(toWorldHole(baseCollider, local));
      }
    }

    const validDestinations = puzzle.sockets.filter(
      (socket) =>
        !occupiedSockets.has(socket.id) &&
        !isSocketObstructed(socket, activeColliders) &&
        !activeHolePositions.some((hole) => Math.hypot(hole.x - socket.x, hole.y - socket.y) <= SOLVER_SNAP_TOLERANCE)
    );
    if (validDestinations.length === 0) return null;

    const firstJointDest = validDestinations.find((socket) => !socket.open);
    const firstParkingDest = validDestinations.find((socket) => socket.open);
    const destinationChoices: PuzzleSocket[] = [];
    if (firstJointDest) destinationChoices.push(firstJointDest);
    if (firstParkingDest) destinationChoices.push(firstParkingDest);

    const candidatePins: Array<{ pinId: string; dropsCount: number; maxLayer: number; touching: string[] }> = [];
    for (const pinId of pinIds) {
      if (movedPins.has(pinId)) continue;
      const touching = (pinToPieces.get(pinId) ?? []).filter((pieceId) => activePieces.has(pieceId));
      if (touching.length === 0) continue;

      let dropsCount = 0;
      let maxLayer = 0;
      for (const pieceId of touching) {
        const piece = pieceById.get(pieceId);
        if (!piece) continue;
        maxLayer = Math.max(maxLayer, piece.layer);
        const otherPinsRemaining = piece.pins.filter((candidate) => candidate !== pinId && !movedPins.has(candidate));
        if (otherPinsRemaining.length === 0) dropsCount += 1;
      }
      candidatePins.push({ pinId, dropsCount, maxLayer, touching });
    }
    candidatePins.sort((a, b) => (b.dropsCount - a.dropsCount) || (b.maxLayer - a.maxLayer));

    for (const destination of destinationChoices) {
      for (const candidate of candidatePins) {
        const sourceSocketId = pinToSocket.get(candidate.pinId);
        if (!sourceSocketId) continue;

        const nextMoved = new Set(movedPins);
        nextMoved.add(candidate.pinId);
        const nextOccupied = new Set(occupiedSockets);
        nextOccupied.delete(sourceSocketId);
        nextOccupied.add(destination.id);

        const nextActive = new Set(activePieces);
        for (const pieceId of candidate.touching) {
          const piece = pieceById.get(pieceId);
          if (piece && piece.pins.every((pinId) => nextMoved.has(pinId))) {
            nextActive.delete(pieceId);
          }
        }

        const result = search(nextMoved, nextOccupied, nextActive, [
          ...path,
          { pinId: candidate.pinId, socketId: destination.id },
        ]);
        if (result) return result;
      }
    }
    return null;
  };

  const initialOccupied = new Set(
    puzzle.sockets.filter((socket) => socket.hasScrew).map((socket) => socket.id)
  );
  const initialActive = new Set(puzzle.pieces.map((piece) => piece.id));
  return search(new Set(), initialOccupied, initialActive, []);
};
