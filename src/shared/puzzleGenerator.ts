import { type Difficulty, type PieceShape, type Point, type Puzzle, type PuzzlePiece, type PuzzleSocket } from './types';
import { createPuzzleRng } from './rng';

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
    case 'SPIRAL_MANDALA': return 'Spiral Mandala';
    case 'ORNATE_LANTERN': return 'Ornate Lantern';
    default: return 'Sacred Lotus';
  }
};

export const isDifficulty = (value: unknown): value is Difficulty =>
  value === 'EASY' || value === 'MEDIUM' || value === 'HARD';

export const getTodayUtcDateKey = (date = new Date()): string => date.toISOString().slice(0, 10);

const easyTemplates = (): PieceTemplate[] => {
  const straight = (p1: Point, p2: Point, layer: number, colorGroup: string) =>
    makeEndpoints({ p1, p2, shape: 'STRAIGHT', layer, width: 18, colorGroup });
  return [
    straight({ x: 110, y: 82 }, { x: BOARD_CENTER_X, y: 160 }, 0, 'upper-frame'),
    straight({ x: BOARD_CENTER_X, y: 160 }, { x: 370, y: 82 }, 0, 'upper-frame'),
    straight({ x: 110, y: 278 }, { x: BOARD_CENTER_X, y: 200 }, 1, 'lower-frame'),
    straight({ x: BOARD_CENTER_X, y: 200 }, { x: 370, y: 278 }, 1, 'lower-frame'),
    straight({ x: 110, y: 82 }, { x: 370, y: 82 }, 2, 'upper-tie'),
    straight({ x: 110, y: 278 }, { x: 370, y: 278 }, 2, 'lower-tie'),
  ];
};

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

const hardTemplates = (radialCount: number): PieceTemplate[] => {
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
        BOARD_CENTER_X + Math.cos(angle) * group.radius,
        BOARD_CENTER_Y + Math.sin(angle) * group.radius,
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

const parkingSockets = (): PuzzleSocket[] => [
  { id: 'socket-parking-0', x: BOARD_CENTER_X, y: 18, open: true, hasScrew: false },
  { id: 'socket-parking-1', x: BOARD_CENTER_X - 120, y: 342, open: true, hasScrew: false },
  { id: 'socket-parking-2', x: BOARD_CENTER_X + 120, y: 342, open: true, hasScrew: false },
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
  const hardSilhouetteIndex = ((dayIndex % HARD_SILHOUETTES.length) + HARD_SILHOUETTES.length) % HARD_SILHOUETTES.length;
  const silhouette: Puzzle['silhouette'] = difficulty === 'EASY'
    ? 'FRAME'
    : difficulty === 'MEDIUM'
      ? 'TRUSS'
      : HARD_SILHOUETTES[hardSilhouetteIndex] ?? 'LOTUS';
  const radialCount = silhouette === 'SPIRAL_MANDALA' ? 8 : 6;
  const templates = difficulty === 'EASY'
    ? easyTemplates()
    : difficulty === 'MEDIUM'
      ? mediumTemplates()
      : hardTemplates(radialCount);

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
  sockets.push(...parkingSockets());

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
    title: difficulty === 'EASY' ? 'Straight Frame' : difficulty === 'MEDIUM' ? 'Woven Truss' : silhouetteTitle(silhouette),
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

export const verifyPuzzleSolvable = (
  puzzle: Puzzle
): Array<{ pinId: string; socketId: string }> | null => {
  const emptySockets = puzzle.sockets.filter((socket) => socket.open && !socket.hasScrew).map((socket) => socket.id);
  const occupiedSockets = new Set(
    puzzle.sockets.filter((socket) => socket.hasScrew).map((socket) => socket.id)
  );
  const pieces = [...puzzle.pieces].sort(
    (first, second) => second.layer - first.layer || first.id.localeCompare(second.id)
  );
  const socketsById = new Map(puzzle.sockets.map((socket) => [socket.id, socket]));
  const pinRecords = new Map<string, { socketId: string; pieces: Set<string> }>();
  for (const piece of pieces) {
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
      const record = pinRecords.get(pinId);
      if (record && record.socketId !== socketId) return null;
      if (record) record.pieces.add(piece.id);
      else pinRecords.set(pinId, { socketId, pieces: new Set([piece.id]) });
    }
  }

  const solution: Array<{ pinId: string; socketId: string }> = [];
  for (const [pinId, pin] of pinRecords) {
    const destinationId = emptySockets.shift();
    if (!destinationId || !occupiedSockets.has(pin.socketId) || occupiedSockets.has(destinationId)) return null;
    occupiedSockets.delete(pin.socketId);
    occupiedSockets.add(destinationId);
    solution.push({ pinId, socketId: destinationId });
    emptySockets.push(pin.socketId);
  }
  return solution;
};
