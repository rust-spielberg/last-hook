import { type Difficulty, type PieceShape, type Point, type Puzzle, type PuzzlePiece, type PuzzleSocket } from './types.ts';
import { createPuzzleRng, hashSeed } from './rng.ts';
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

export const isDifficulty = (value: unknown): value is Difficulty =>
  value === 'EASY' || value === 'MEDIUM' || value === 'HARD';

export const getTodayUtcDateKey = (date = new Date()): string => date.toISOString().slice(0, 10);

const parkingSockets = (difficulty: Difficulty): PuzzleSocket[] => [
  { id: 'socket-parking-0', x: BOARD_CENTER_X, y: 18, open: true, hasScrew: false },
  ...(difficulty === 'EASY'
    ? [{ id: 'socket-parking-1', x: BOARD_CENTER_X, y: 342, open: true, hasScrew: false }]
    : [
        { id: 'socket-parking-1', x: BOARD_CENTER_X - 120, y: 342, open: true, hasScrew: false },
        { id: 'socket-parking-2', x: BOARD_CENTER_X + 120, y: 342, open: true, hasScrew: false },
      ]),
];

export const DAILY_PATTERN_COUNT = 90;
export const SYMMETRIC_PATTERN_COUNT = 50;
export const LAUNCH_BOMB_DATE = '2026-12-13';

type PatternRecipe = { index: number; seed: number };

const createRecipeCatalog = (difficulty: Difficulty): PatternRecipe[] =>
  Array.from({ length: DAILY_PATTERN_COUNT }, (_, index) => ({
    index,
    seed: hashSeed(`last-hook:recipes:v1:${difficulty}:${index}`),
  }));

export const DAILY_PATTERN_RECIPES: Record<Difficulty, readonly PatternRecipe[]> = {
  EASY: createRecipeCatalog('EASY'),
  MEDIUM: createRecipeCatalog('MEDIUM'),
  HARD: createRecipeCatalog('HARD'),
};

type GridNode = Point & { row: number; column: number; key: string };

const shuffle = <T,>(items: T[], random: () => number): T[] => {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex]!, shuffled[index]!];
  }
  return shuffled;
};

const buildDailyTemplates = (difficulty: Difficulty, recipe: PatternRecipe, distortedSymmetry = false): PieceTemplate[] => {
  const rows = 6;
  const columns = 7;
  const isSymmetric = recipe.index < SYMMETRIC_PATTERN_COUNT;
  const mirrorAxis: 'vertical' | 'horizontal' = recipe.index % 2 === 0 ? 'vertical' : 'horizontal';
  const distortionRandom = createPuzzleRng(String(recipe.seed), `${difficulty}:distorted-grid`);
  const xOffsets = Array.from({ length: columns }, () => distortedSymmetry ? Math.round((distortionRandom() - 0.5) * 6) : 0);
  const yOffsets = Array.from({ length: rows }, () => distortedSymmetry ? Math.round((distortionRandom() - 0.5) * 8) : 0);
  const nodes: GridNode[] = Array.from({ length: rows * columns }, (_, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    return {
      row,
      column,
      key: `${row}:${column}`,
      x: 42 + column * 66 + xOffsets[column]!,
      y: 48 + row * 52 + yOffsets[row]!,
    };
  });
  const nodeByKey = new Map(nodes.map((node) => [node.key, node]));
  const getNeighbors = (node: GridNode, allowed: Set<string>): GridNode[] => {
    const adjacent: GridNode[] = [];
    for (let rowOffset = -2; rowOffset <= 2; rowOffset += 1) {
      for (let columnOffset = -2; columnOffset <= 2; columnOffset += 1) {
        if (rowOffset === 0 && columnOffset === 0) continue;
        const neighbor = nodeByKey.get(`${node.row + rowOffset}:${node.column + columnOffset}`);
        if (neighbor && allowed.has(neighbor.key) && Math.hypot(neighbor.x - node.x, neighbor.y - node.y) >= 60) {
          adjacent.push(neighbor);
        }
      }
    }
    return adjacent;
  };

  const baseRandom = createPuzzleRng(String(recipe.seed), `${difficulty}:layout`);
  const pathCount = isSymmetric
    ? difficulty === 'EASY' ? 1 : 2
    : difficulty === 'EASY' ? 2 : difficulty === 'MEDIUM' ? 4 : 5;
  const nodeCounts = isSymmetric
    ? difficulty === 'EASY'
      ? [9 + Math.floor(baseRandom() * 2)]
      : difficulty === 'MEDIUM'
        ? Array.from({ length: pathCount }, () => 8 + Math.floor(baseRandom() * 2))
        : [8, 9]
    : difficulty === 'EASY'
      ? Array.from({ length: pathCount }, () => 9 + Math.floor(baseRandom() * 2))
      : difficulty === 'MEDIUM'
        ? Array.from({ length: pathCount }, () => 8 + Math.floor(baseRandom() * 2))
        : Array.from({ length: pathCount }, () => 7 + Math.floor(baseRandom() * 2));
  const shapeChoices: PieceShape[] = ['STRAIGHT', 'CURVED_ARC', 'PETAL'];
  const widthRange = difficulty === 'EASY' ? [16, 20] : difficulty === 'MEDIUM' ? [14, 18] : [13, 17];
  const parking = parkingSockets(difficulty);
  const reservedNodes = new Set(nodes.filter((node) =>
    parking.some((socket) => Math.hypot(socket.x - node.x, socket.y - node.y) < 36)
  ).map((node) => node.key));
  const symmetryNodes = nodes.filter((node) => {
    if (reservedNodes.has(node.key)) return false;
    return mirrorAxis === 'vertical' ? node.column < 3 : node.row < 3;
  });
  const randomNodes = nodes.filter((node) => !reservedNodes.has(node.key));
  const allowedNodes = isSymmetric ? symmetryNodes : randomNodes;
  while (nodeCounts.reduce((total, count) => total + count, 0) > allowedNodes.length) {
    const largestIndex = nodeCounts.indexOf(Math.max(...nodeCounts));
    const minimumCount = difficulty === 'HARD' ? 7 : difficulty === 'MEDIUM' ? 8 : 9;
    if (largestIndex < 0 || nodeCounts[largestIndex]! <= minimumCount) break;
    nodeCounts[largestIndex] = nodeCounts[largestIndex]! - 1;
  }
  const allowedKeys = new Set(allowedNodes.map((node) => node.key));
  const boundary = (node: GridNode): boolean =>
    mirrorAxis === 'vertical' ? node.column === 2 : node.row === 1;
  let pathLayoutFailures = 0;
  let parkingLayoutFailures = 0;

  for (let attempt = 0; attempt < 96; attempt += 1) {
    const random = createPuzzleRng(`${recipe.seed}:${attempt}`, `${difficulty}:${isSymmetric ? 'symmetry' : 'dense-random'}-paths`);
    const occupied = new Set<string>();
    const paths: GridNode[][] = [];

    for (const count of nodeCounts) {
      let foundPath: GridNode[] | null = null;
      const starts = shuffle(allowedNodes.filter((node) => !occupied.has(node.key) && (!isSymmetric || boundary(node))), random);
      for (const start of starts) {
        const path = [start];
        const local = new Set([start.key]);
        let visits = 0;
        const extend = (): boolean => {
          if (path.length === count) return !isSymmetric || (boundary(path[path.length - 1]!) && path[path.length - 1]!.key !== start.key);
          visits += 1;
          if (visits > 5000) return false;
          const current = path[path.length - 1];
          if (!current) return false;
          const candidates = shuffle(
            getNeighbors(current, allowedKeys).filter((node) => !occupied.has(node.key) && !local.has(node.key)),
            random
          );
          for (const candidate of candidates) {
            path.push(candidate);
            local.add(candidate.key);
            if (extend()) return true;
            path.pop();
            local.delete(candidate.key);
          }
          return false;
        };
        if (extend()) {
          foundPath = [...path];
          break;
        }
      }
      if (!foundPath) break;
      foundPath.forEach((node) => occupied.add(node.key));
      paths.push(foundPath);
    }

    if (paths.length !== pathCount) {
      pathLayoutFailures += 1;
      continue;
    }

    const templates: PieceTemplate[] = [];
    paths.forEach((path, pathIndex) => {
      const baseLayer = Math.floor(random() * 4);
      const pathShape = shapeChoices[Math.floor(random() * shapeChoices.length)] ?? 'STRAIGHT';
      path.slice(1).forEach((node, edgeIndex) => {
        const previous = path[edgeIndex];
        if (!previous) return;
        const shape = edgeIndex % 4 === 3
          ? shapeChoices[Math.floor(random() * shapeChoices.length)] ?? pathShape
          : pathShape;
        const layer = (baseLayer + Math.floor(edgeIndex / 2) + pathIndex) % 4;
        const width = widthRange[0]! + Math.floor(random() * (widthRange[1]! - widthRange[0]! + 1));
        templates.push(makeEndpoints({
          p1: previous,
          p2: node,
          shape,
          layer,
          width,
          colorGroup: `strand-${pathIndex}`,
        }));
      });
    });

    if (isSymmetric) {
      const mirrorPoint = (point: Point): Point => mirrorAxis === 'vertical'
        ? { x: LOGICAL_WIDTH - point.x, y: point.y }
        : { x: point.x, y: 2 * BOARD_CENTER_Y - point.y };
      const mirrorNode = (node: GridNode): GridNode => {
        const point = mirrorPoint(node);
        return { ...node, ...point, key: `${point.x}:${point.y}` };
      };
      const mirrored = templates.map((template) => makeEndpoints({
        ...template,
        p1: mirrorPoint(template.p1),
        p2: mirrorPoint(template.p2),
      }));
      templates.push(...mirrored);
      paths.forEach((path, pathIndex) => {
        const bridgeNode = path[0];
        if (!bridgeNode) return;
        templates.push(makeEndpoints({
          p1: bridgeNode,
          p2: mirrorPoint(bridgeNode),
          shape: 'STRAIGHT',
          layer: 3,
          width: widthRange[0]! + Math.floor(random() * (widthRange[1]! - widthRange[0]! + 1)),
          colorGroup: `axis-bridge-${pathIndex}`,
        }));
      });

      const coordinateKey = (point: Point): string => `${point.x}:${point.y}`;
      const edgeKey = (first: Point, second: Point): string =>
        [coordinateKey(first), coordinateKey(second)].sort().join('|');
      const degree = new Map<string, number>();
      const usedEdges = new Set<string>();
      for (const template of templates) {
        for (const point of [template.p1, template.p2]) {
          const key = coordinateKey(point);
          degree.set(key, (degree.get(key) ?? 0) + 1);
        }
        usedEdges.add(edgeKey(template.p1, template.p2));
      }
      const vertices = [...new Map(
        paths.flat().map((node) => [node.key, node])
      ).values()];
      const motifIndex = recipe.index % 5;
      const braceCandidates: Array<{ first: GridNode; second: GridNode; score: number }> = [];
      for (let firstIndex = 0; firstIndex < vertices.length; firstIndex += 1) {
        for (let secondIndex = firstIndex + 1; secondIndex < vertices.length; secondIndex += 1) {
          const first = vertices[firstIndex];
          const second = vertices[secondIndex];
          if (!first || !second || !boundary(first) && !boundary(second)) continue;
          const dx = Math.abs(first.x - second.x);
          const dy = Math.abs(first.y - second.y);
          const span = Math.hypot(dx, dy);
          if (span < 80 || span > 250) continue;
          const diagonal = dx > 0 && dy > 0;
          const horizontal = dy === 0;
          const vertical = dx === 0;
          const preferred = motifIndex === 0
            ? diagonal || horizontal
            : motifIndex === 1
              ? diagonal && Math.abs(dx - dy) < 100
              : motifIndex === 2
                ? diagonal
                : motifIndex === 3
                  ? diagonal && dx >= 100 && dy >= 80
                  : horizontal || vertical;
          if (!preferred) continue;
          const slopeScore = motifIndex === 1 ? -Math.abs(dx - dy) : span;
          braceCandidates.push({ first, second, score: slopeScore + random() * 20 });
        }
      }
      const standardBraceCount = difficulty === 'EASY' ? 2 + recipe.index % 3 : difficulty === 'MEDIUM' ? 4 + recipe.index % 3 : 6 + recipe.index % 3;
      const braceCount = standardBraceCount + (distortedSymmetry ? difficulty === 'EASY' ? 2 : difficulty === 'MEDIUM' ? 3 : 4 : 0);
      const sortedBraces = shuffle(braceCandidates, random).sort((a, b) => b.score - a.score);
      let addedBraces = 0;
      for (const brace of sortedBraces) {
        if (addedBraces >= braceCount) break;
        const firstMirror = mirrorNode(brace.first);
        const secondMirror = mirrorNode(brace.second);
        const originalKey = edgeKey(brace.first, brace.second);
        const mirrorKey = edgeKey(firstMirror, secondMirror);
        if (usedEdges.has(originalKey) || usedEdges.has(mirrorKey)) continue;
        const endpoints = [brace.first, brace.second, firstMirror, secondMirror];
        if (endpoints.some((point) => (degree.get(coordinateKey(point)) ?? 0) >= 2)) continue;
        const braceLayer = addedBraces % 2 === 0 ? 3 : 2;
        const braceWidth = widthRange[0]! + Math.floor(random() * (widthRange[1]! - widthRange[0]! + 1));
        const braceShape = shapeChoices[Math.floor(random() * shapeChoices.length)] ?? 'STRAIGHT';
        templates.push(makeEndpoints({
          p1: brace.first,
          p2: brace.second,
          shape: braceShape,
          layer: braceLayer,
          width: braceWidth,
          colorGroup: `geometric-brace-${addedBraces}`,
        }));
        templates.push(makeEndpoints({
          p1: firstMirror,
          p2: secondMirror,
          shape: braceShape,
          layer: braceLayer,
          width: braceWidth,
          colorGroup: `geometric-brace-${addedBraces}`,
        }));
        usedEdges.add(originalKey);
        usedEdges.add(mirrorKey);
        for (const point of endpoints) degree.set(coordinateKey(point), (degree.get(coordinateKey(point)) ?? 0) + 1);
        addedBraces += 1;
      }

      if (distortedSymmetry) {
        const eventBraceTarget = difficulty === 'EASY' ? 2 : difficulty === 'MEDIUM' ? 4 : 6;
        const eventBraceCandidates: Array<{ first: GridNode; second: GridNode; score: number }> = [];
        for (let firstIndex = 0; firstIndex < allowedNodes.length; firstIndex += 1) {
          for (let secondIndex = firstIndex + 1; secondIndex < allowedNodes.length; secondIndex += 1) {
            const first = allowedNodes[firstIndex];
            const second = allowedNodes[secondIndex];
            if (!first || !second) continue;
            const dx = Math.abs(first.x - second.x);
            const dy = Math.abs(first.y - second.y);
            const span = Math.hypot(dx, dy);
            if (span < 90 || span > 230) continue;
            const firstMirror = mirrorNode(first);
            const secondMirror = mirrorNode(second);
            const edge = edgeKey(first, second);
            const mirroredEdge = edgeKey(firstMirror, secondMirror);
            if (usedEdges.has(edge) || usedEdges.has(mirroredEdge)) continue;
            if ([first, second, firstMirror, secondMirror].some((point) => (degree.get(coordinateKey(point)) ?? 0) >= 2)) continue;
            const diagonal = dx > 0 && dy > 0;
            const crossbar = dx === 0 || dy === 0;
            eventBraceCandidates.push({
              first,
              second,
              score: span + (diagonal ? 35 : crossbar ? 10 : 0) + random() * 30,
            });
          }
        }
        const sortedEventBraces = shuffle(eventBraceCandidates, random).sort((a, b) => b.score - a.score);
        let addedEventBraces = 0;
        for (const brace of sortedEventBraces) {
          if (addedEventBraces >= eventBraceTarget) break;
          const firstMirror = mirrorNode(brace.first);
          const secondMirror = mirrorNode(brace.second);
          const edge = edgeKey(brace.first, brace.second);
          const mirroredEdge = edgeKey(firstMirror, secondMirror);
          if (usedEdges.has(edge) || usedEdges.has(mirroredEdge)) continue;
          const endpoints = [brace.first, brace.second, firstMirror, secondMirror];
          if (endpoints.some((point) => (degree.get(coordinateKey(point)) ?? 0) >= 2)) continue;
          const braceShape = shapeChoices[Math.floor(random() * shapeChoices.length)] ?? 'STRAIGHT';
          const braceLayer = 2 + Math.floor(random() * 2);
          const braceWidth = widthRange[0]! + Math.floor(random() * (widthRange[1]! - widthRange[0]! + 1));
          templates.push(makeEndpoints({
            p1: brace.first,
            p2: brace.second,
            shape: braceShape,
            layer: braceLayer,
            width: braceWidth,
            colorGroup: `launch-crossbrace-${addedEventBraces}`,
          }));
          templates.push(makeEndpoints({
            p1: firstMirror,
            p2: secondMirror,
            shape: braceShape,
            layer: braceLayer,
            width: braceWidth,
            colorGroup: `launch-crossbrace-${addedEventBraces}`,
          }));
          usedEdges.add(edge);
          usedEdges.add(mirroredEdge);
          for (const point of endpoints) degree.set(coordinateKey(point), (degree.get(coordinateKey(point)) ?? 0) + 1);
          addedEventBraces += 1;
        }
      }
    }

    const minimumPlanks = difficulty === 'EASY' ? 16 : difficulty === 'MEDIUM' ? 28 : 30;
    if (templates.length < minimumPlanks) continue;

    const parkingBlocked = templates.some((template) => {
      const dx = template.p2.x - template.p1.x;
      const dy = template.p2.y - template.p1.y;
      const span = Math.hypot(dx, dy);
      const collider: PlankCollider = {
        id: 'candidate',
        shape: template.shape,
        x: (template.p1.x + template.p2.x) / 2,
        y: (template.p1.y + template.p2.y) / 2,
        angle: Math.atan2(dy, dx),
        length: span + 28,
        width: template.width,
        layer: template.layer,
        holeLocalOffsets: [{ x: -span / 2, y: 0 }, { x: span / 2, y: 0 }],
      };
      return parking.some((socket) => isSocketObstructed(socket, [collider]));
    });
    if (parkingBlocked) {
      parkingLayoutFailures += 1;
      continue;
    }
    return templates;
  }

  throw new Error(`Could not build ${difficulty} pattern recipe ${recipe.index + 1} (${pathLayoutFailures} path, ${parkingLayoutFailures} parking rejects)`);
};

const createPuzzle = (difficulty: Difficulty, dateKey: string): Puzzle => {
  const parsedDate = Date.parse(`${dateKey}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
    Number.isNaN(parsedDate) ||
    new Date(parsedDate).toISOString().slice(0, 10) !== dateKey
  ) {
    throw new Error(`Invalid puzzle date key: ${dateKey}`);
  }

  const dayIndex = Math.floor(
    (parsedDate - Date.parse('2020-01-01T00:00:00Z')) / 86_400_000
  );
  const recipeIndex = ((dayIndex % DAILY_PATTERN_COUNT) + DAILY_PATTERN_COUNT) % DAILY_PATTERN_COUNT;
  const baseRecipe = DAILY_PATTERN_RECIPES[difficulty][recipeIndex];
  if (!baseRecipe) throw new Error(`Missing ${difficulty} daily recipe ${recipeIndex + 1}`);
  const distortedSymmetry = dateKey === LAUNCH_BOMB_DATE;
  const recipe = distortedSymmetry
    ? { ...baseRecipe, seed: hashSeed(`last-hook:launch-bomb:v1:${dateKey}:${difficulty}`) }
    : baseRecipe;
  const random = createPuzzleRng(String(recipe.seed), `${difficulty}:appearance`);
  const templates = buildDailyTemplates(difficulty, recipe, distortedSymmetry);
  const motifNames: Record<Difficulty, string[]> = {
    EASY: ['Woven Path', 'Open Ladder', 'Corner Weave', 'Timber Trail', 'Split Chevron', 'Crossbar Walk'],
    MEDIUM: ['Layered Loom', 'Open Lattice', 'Crossed Truss', 'Braided Frame', 'Split Weave', 'Staggered Joinery'],
    HARD: ['Dense Crossweave', 'Twisted Loom', 'Lantern Mesh', 'Eightfold Weave', 'Interlocked Grid', 'Braided Joinery'],
  };
  const patternFamily = distortedSymmetry
    ? 'Distorted Symmetry Drop'
    : recipe.index < SYMMETRIC_PATTERN_COUNT
    ? ['Bilateral Lattice', 'Mirrored Chevron', 'Twin Rosette', 'Geometric Crossweave', 'Axis Loom'][recipe.index % 5] ?? 'Symmetric Geometry'
    : motifNames[difficulty][recipe.index % motifNames[difficulty].length] ?? 'Woven Joinery';
  const patternTitle = distortedSymmetry
    ? 'The Fifth-Day Distortion'
    : `${patternFamily} ${String(recipe.index + 1).padStart(2, '0')}`;
  const silhouette: Puzzle['silhouette'] = difficulty === 'EASY'
    ? 'FRAME'
    : difficulty === 'MEDIUM'
      ? 'TRUSS'
      : HARD_SILHOUETTES[recipe.index % HARD_SILHOUETTES.length] ?? 'LOTUS';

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
    patternStyle: recipe.index < SYMMETRIC_PATTERN_COUNT ? 'SYMMETRIC' : 'RANDOMIZED',
    title: patternTitle,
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
