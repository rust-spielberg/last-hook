export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type PieceShape = 'STRAIGHT' | 'CURVED_ARC' | 'PETAL';
export type DifficultyPoints = { EASY: 50; MEDIUM: 75; HARD: 100 };

export const DIFFICULTY_POINTS: DifficultyPoints = { EASY: 50, MEDIUM: 75, HARD: 100 };
export const MAX_DAILY_POINTS = 225;

export type Point = { x: number; y: number };
export type PuzzleSocket = { id: string; x: number; y: number; open: boolean; hasScrew: boolean };
export type PuzzlePiece = {
  id: string;
  shape: PieceShape;
  layer: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  color: string;
  pins: string[];
  holeSocketIds: string[];
  holeLocalOffsets: Point[];
};
export type Puzzle = {
  dateKey: string;
  difficulty: Difficulty;
  title: string;
  silhouette: 'LOTUS' | 'SPIRAL_MANDALA' | 'ORNATE_LANTERN' | 'FRAME' | 'TRUSS';
  pieces: PuzzlePiece[];
  sockets: PuzzleSocket[];
  solution: Array<{ pinId: string; socketId: string }>;
};
export type PinState = { id: string; pieceIds: string[]; socketId: string };
export type TierScore = { timeMs: number | null; percentile: number; points: number };
export type LeaderboardEntry = {
  username: string;
  totalPts: number;
  easy: TierScore;
  medium: TierScore;
  hard: TierScore;
  currentStreak: number;
  trifecta: boolean;
  rank: number;
};
export type LeaderboardResponse = {
  dateKey: string;
  entries: LeaderboardEntry[];
  currentUser: LeaderboardEntry | null;
  currentStreak: number;
  completedDifficulties: Difficulty[];
};
export type SubmitScoreResponse = {
  accepted: boolean;
  bestTimeMs: number;
  score: LeaderboardEntry | null;
  dateKey: string;
};
export type Journey = { currentStreak: number; lastCompletedDate: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isTierScore = (value: unknown): value is TierScore =>
  isRecord(value) &&
  (value.timeMs === null || typeof value.timeMs === 'number') &&
  typeof value.percentile === 'number' &&
  typeof value.points === 'number';

export const isLeaderboardEntry = (value: unknown): value is LeaderboardEntry =>
  isRecord(value) &&
  typeof value.username === 'string' &&
  typeof value.totalPts === 'number' &&
  isTierScore(value.easy) &&
  isTierScore(value.medium) &&
  isTierScore(value.hard) &&
  typeof value.currentStreak === 'number' &&
  typeof value.trifecta === 'boolean' &&
  typeof value.rank === 'number';

export const isLeaderboardResponse = (value: unknown): value is LeaderboardResponse =>
  isRecord(value) &&
  typeof value.dateKey === 'string' &&
  Array.isArray(value.entries) &&
  value.entries.every(isLeaderboardEntry) &&
  (value.currentUser === null || isLeaderboardEntry(value.currentUser)) &&
  typeof value.currentStreak === 'number' &&
  Array.isArray(value.completedDifficulties) &&
  value.completedDifficulties.every(
    (difficulty) => difficulty === 'EASY' || difficulty === 'MEDIUM' || difficulty === 'HARD'
  );
