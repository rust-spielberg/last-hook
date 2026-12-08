import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import { type Difficulty, type LeaderboardEntry, type LeaderboardResponse, type TierScore } from '../../shared/types';
import { getTodayUtcDateKey, isDifficulty } from '../../shared/puzzleGenerator';
import { resolvePostPuzzleDateKey } from '../../shared/postPuzzleDate';

type TierName = 'easy' | 'medium' | 'hard';
type TierData = { difficulty: Difficulty; key: TierName; times: Array<{ member: string; score: number }> };
type UserScore = { username: string; tiers: Record<TierName, TierScore>; currentStreak: number; trifecta: boolean; totalTimeMs: number | null; totalMoves: number | null; rank: number };
type RecordValue = Record<string, unknown>;

const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null;
const tierConfigs: Array<{ difficulty: Difficulty; key: TierName }> = [
  { difficulty: 'EASY', key: 'easy' },
  { difficulty: 'MEDIUM', key: 'medium' },
  { difficulty: 'HARD', key: 'hard' },
];
// v2 starts a clean leaderboard without deleting the previous point-era records.
const scoreKey = (dateKey: string, difficulty: Difficulty) => `records:v2:times:${dateKey}:${difficulty}`;
const movesKey = (dateKey: string, difficulty: Difficulty) => `records:v2:moves:${dateKey}:${difficulty}`;
const participantsKey = (dateKey: string) => `records:v2:participants:${dateKey}`;
const profileKey = (dateKey: string) => `records:v2:profiles:${dateKey}`;
const journeyKey = (userId: string) => `user:journey:${userId}`;
const validTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 86_400_000;
const validMoves = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 10_000;

const getUserId = (): string | null => context.userId ?? null;

const getPostPuzzleDateKey = async (): Promise<string> => {
  if (!context.postId) return getTodayUtcDateKey();
  const post = await reddit.getPostById(context.postId);
  return resolvePostPuzzleDateKey(await post.getPostData(), post.createdAt);
};

const getLeaderboard = async (dateKey: string, currentUserId: string | null): Promise<LeaderboardResponse> => {
  const [participants, ...tierRows] = await Promise.all([
    redis.zRange(participantsKey(dateKey), 0, -1),
    ...tierConfigs.map(async ({ difficulty }) => redis.zRange(scoreKey(dateKey, difficulty), 0, -1)),
  ]);
  const participantIds = participants.map(({ member }) => member);
  const tierData: TierData[] = tierConfigs.map((tier, index) => ({
    ...tier,
    times: tierRows[index] ?? [],
  }));
  const [profileNames, journeys, tierMoveRows] = await Promise.all([
    Promise.all(participantIds.map((id) => redis.hGet(profileKey(dateKey), id))),
    Promise.all(participantIds.map((id) => redis.hGetAll(journeyKey(id)))),
    Promise.all(tierConfigs.map(({ difficulty }) => redis.hGetAll(movesKey(dateKey, difficulty)))),
  ]);
  const names = new Map(participantIds.map((id, index) => [id, profileNames[index] ?? 'Redditor']));
  const streaks = new Map(participantIds.map((id, index) => [
    id,
    Number(journeys[index]?.currentStreak ?? '0') || 0,
  ]));
  const byTier = new Map<TierName, Map<string, number>>();
  const movesByTier = new Map<TierName, Map<string, number>>();
  tierData.forEach((tier, index) => {
    byTier.set(tier.key, new Map(tier.times.map(({ member, score }) => [member, score])));
    movesByTier.set(tier.key, new Map(Object.entries(tierMoveRows[index] ?? {}).map(([id, value]) => [id, Number(value) || 0])));
  });

  const scores = new Map<string, UserScore>();
  for (const id of participantIds) {
    const tierScores: Record<TierName, TierScore> = {
      easy: { timeMs: null, moves: null },
      medium: { timeMs: null, moves: null },
      hard: { timeMs: null, moves: null },
    };
    for (const tier of tierData) {
      const timeMs = byTier.get(tier.key)?.get(id);
      if (timeMs === undefined) {
        tierScores[tier.key] = { timeMs: null, moves: null };
        continue;
      }
      tierScores[tier.key] = {
        timeMs,
        moves: movesByTier.get(tier.key)?.get(id) ?? null,
      };
    }
    const trifecta = tierScores.easy.timeMs !== null &&
      tierScores.medium.timeMs !== null &&
      tierScores.hard.timeMs !== null;
    scores.set(id, {
      username: names.get(id) ?? 'Redditor',
      tiers: tierScores,
      currentStreak: streaks.get(id) ?? 0,
      trifecta,
      totalTimeMs: trifecta ? (tierScores.easy.timeMs ?? 0) + (tierScores.medium.timeMs ?? 0) + (tierScores.hard.timeMs ?? 0) : null,
      totalMoves: trifecta ? (tierScores.easy.moves ?? 0) + (tierScores.medium.moves ?? 0) + (tierScores.hard.moves ?? 0) : null,
      rank: 0,
    });
  }

  const ranked = [...scores.entries()].filter(([, score]) => score.trifecta).sort(
    (first, second) => (first[1].totalTimeMs ?? Number.MAX_SAFE_INTEGER) - (second[1].totalTimeMs ?? Number.MAX_SAFE_INTEGER) ||
      (first[1].totalMoves ?? Number.MAX_SAFE_INTEGER) - (second[1].totalMoves ?? Number.MAX_SAFE_INTEGER) || first[1].username.localeCompare(second[1].username)
  );
  ranked.forEach(([, score], index) => { score.rank = index + 1; });
  const toEntry = (score: UserScore): LeaderboardEntry => ({
    username: score.username,
    totalTimeMs: score.totalTimeMs,
    totalMoves: score.totalMoves,
    easy: score.tiers.easy,
    medium: score.tiers.medium,
    hard: score.tiers.hard,
    currentStreak: score.currentStreak,
    trifecta: score.trifecta,
    rank: score.rank,
  });
  const current = currentUserId ? scores.get(currentUserId) : undefined;
  const currentJourney = currentUserId ? await redis.hGetAll(journeyKey(currentUserId)) : {};
  const completedDifficulties: Difficulty[] = [];
  if (currentUserId) {
    for (const tier of tierData) {
      if (byTier.get(tier.key)?.has(currentUserId)) completedDifficulties.push(tier.difficulty);
    }
  }
  return {
    dateKey,
    entries: [...scores.values()]
      .sort((first, second) => first.username.localeCompare(second.username))
      .slice(0, 100)
      .map(toEntry),
    currentUser: current ? toEntry(current) : null,
    currentStreak: Number(currentJourney.currentStreak ?? '0') || 0,
    completedDifficulties,
  };
};

const updateJourney = async (userId: string, dateKey: string): Promise<void> => {
  const key = journeyKey(userId);
  const journey = await redis.hGetAll(key);
  if (journey.lastCompletedDate === dateKey) return;
  const yesterday = new Date(`${dateKey}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayKey = yesterday.toISOString().slice(0, 10);
  const currentStreak = journey.lastCompletedDate === yesterdayKey
    ? (Number(journey.currentStreak ?? '0') || 0) + 1
    : 1;
  await redis.hSet(key, {
    currentStreak: String(currentStreak),
    lastCompletedDate: dateKey,
  });
};

export const game = new Hono();

game.get('/puzzle-context', async (c) => {
  try {
    return c.json({ dateKey: await getPostPuzzleDateKey() });
  } catch (error) {
    console.error('Puzzle post date lookup failed:', error);
    return c.json({ error: 'Could not load this post’s puzzle date.' }, 500);
  }
});

game.get('/leaderboard', async (c) => {
  try {
    const result = await getLeaderboard(await getPostPuzzleDateKey(), getUserId());
    return c.json(result);
  } catch (error) {
    console.error('Leaderboard retrieval failed:', error);
    return c.json({ error: 'Could not load the daily leaderboard.' }, 500);
  }
});

game.post('/submit-score', async (c) => {
  const userId = getUserId();
  if (!userId) return c.json({ error: 'Sign in to submit a score.' }, 401);
  let payload: unknown;
  try {
    payload = await c.req.json();
  } catch {
    return c.json({ error: 'A valid JSON score payload is required.' }, 400);
  }
  if (!isRecord(payload) || !isDifficulty(payload.difficulty) || !validTime(payload.timeMs) || !validMoves(payload.moves)) {
    return c.json({ error: 'Difficulty, completion time, or move count is invalid.' }, 400);
  }

  try {
    const dateKey = await getPostPuzzleDateKey();
    const difficulty = payload.difficulty;
    const key = scoreKey(dateKey, difficulty);
    const existing = await redis.zScore(key, userId);
    const priorMovesText = await redis.hGet(movesKey(dateKey, difficulty), userId);
    const priorMoves = priorMovesText === undefined ? Number.MAX_SAFE_INTEGER : Number(priorMovesText);
    const improvesRecord = existing === undefined || payload.timeMs < existing ||
      (payload.timeMs === existing && payload.moves < priorMoves);
    const bestTimeMs = improvesRecord ? payload.timeMs : existing;
    const bestMoves = improvesRecord ? payload.moves : priorMoves;
    const username = context.username ?? await reddit.getCurrentUsername();
    const writes: Array<Promise<unknown>> = [
      redis.zAdd(participantsKey(dateKey), { member: userId, score: 0 }),
      redis.hSet(profileKey(dateKey), { [userId]: username ?? 'Redditor' }),
    ];
    if (improvesRecord) {
      writes.push(redis.zAdd(key, { member: userId, score: bestTimeMs }));
      writes.push(redis.hSet(movesKey(dateKey, difficulty), { [userId]: String(bestMoves) }));
    }
    await Promise.all(writes);
    const isCurrentDatePuzzle = dateKey === getTodayUtcDateKey();
    if (isCurrentDatePuzzle) await updateJourney(userId, dateKey);
    const completedScores = await Promise.all(
      tierConfigs.map(({ difficulty: completedDifficulty }) =>
        redis.zScore(scoreKey(dateKey, completedDifficulty), userId)
      )
    );
    if (isCurrentDatePuzzle && completedScores.every((score) => score !== undefined)) {
      await redis.hSet(journeyKey(userId), { trifectaDate: dateKey });
    }
    const leaderboard = await getLeaderboard(dateKey, userId);
    return c.json({
      accepted: true,
      bestTimeMs,
      bestMoves,
      score: leaderboard.currentUser,
      dateKey,
    });
  } catch (error) {
    console.error(`Score submission failed for user ${userId}:`, error);
    return c.json({ error: 'Could not save your score.' }, 500);
  }
});

game.post('/share-score', async (c) => {
  const userId = getUserId();
  if (!userId) return c.json({ error: 'Sign in to share a scorecard.' }, 401);
  if (!context.postId) return c.json({ error: 'This scorecard needs to be shared from a puzzle post.' }, 400);
  try {
    const dateKey = await getPostPuzzleDateKey();
    const leaderboard = await getLeaderboard(dateKey, userId);
    const entry = leaderboard.currentUser;
    if (!entry) return c.json({ error: 'Complete a difficulty before sharing a scorecard.' }, 409);
    const dayNumber = Math.floor(
      (Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${dateKey.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000
    ) + 1;
    const seconds = (value: TierScore) => value.timeMs === null ? '—' : `${(value.timeMs / 1000).toFixed(1)}s`;
    const text = `🪝 Last Hook #${dayNumber} | ⏱️ ${entry.totalTimeMs === null ? 'Complete all 3 to rank' : `${seconds({ timeMs: entry.totalTimeMs, moves: entry.totalMoves })} combined · Rank #${entry.rank}`} | E: ${seconds(entry.easy)} (${entry.easy.moves ?? '—'} moves) • M: ${seconds(entry.medium)} (${entry.medium.moves ?? '—'} moves) • H: ${seconds(entry.hard)} (${entry.hard.moves ?? '—'} moves) | 🔥 ${entry.currentStreak}d Streak\n\n🎯 Try today’s puzzle in r/${context.subredditName} and see if you can beat my time!`;
    await reddit.submitComment({ id: context.postId, text, runAs: 'USER' });
    return c.json({ success: true });
  } catch (error) {
    console.error(`Scorecard share failed for user ${userId}:`, error);
    return c.json({ error: 'Could not post your scorecard.' }, 500);
  }
});
