import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import { DIFFICULTY_POINTS, type Difficulty, type LeaderboardEntry, type LeaderboardResponse, type TierScore } from '../../shared/types';
import { getTodayUtcDateKey, isDifficulty } from '../../shared/puzzleGenerator';

type TierName = 'easy' | 'medium' | 'hard';
type TierData = { difficulty: Difficulty; key: TierName; times: Array<{ member: string; score: number }> };
type UserScore = { username: string; tiers: Record<TierName, TierScore>; currentStreak: number; trifecta: boolean; totalPts: number; rank: number };
type RecordValue = Record<string, unknown>;

const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null;
const tierConfigs: Array<{ difficulty: Difficulty; key: TierName }> = [
  { difficulty: 'EASY', key: 'easy' },
  { difficulty: 'MEDIUM', key: 'medium' },
  { difficulty: 'HARD', key: 'hard' },
];
const scoreKey = (dateKey: string, difficulty: Difficulty) => `times:${dateKey}:${difficulty}`;
const participantsKey = (dateKey: string) => `participants:${dateKey}`;
const profileKey = (dateKey: string) => `profiles:${dateKey}`;
const journeyKey = (userId: string) => `user:journey:${userId}`;
const validTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 86_400_000;

const getUserId = (): string | null => context.userId ?? null;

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
  const [profileNames, journeys] = await Promise.all([
    Promise.all(participantIds.map((id) => redis.hGet(profileKey(dateKey), id))),
    Promise.all(participantIds.map((id) => redis.hGetAll(journeyKey(id)))),
  ]);
  const names = new Map(participantIds.map((id, index) => [id, profileNames[index] ?? 'Redditor']));
  const streaks = new Map(participantIds.map((id, index) => [
    id,
    Number(journeys[index]?.currentStreak ?? '0') || 0,
  ]));
  const byTier = new Map<TierName, Map<string, number>>();
  const percentilesByTier = new Map<TierName, Map<string, number>>();
  for (const tier of tierData) {
    byTier.set(tier.key, new Map(tier.times.map(({ member, score }) => [member, score])));
    const grouped = new Map<number, string[]>();
    for (const { member, score } of tier.times) {
      const members = grouped.get(score) ?? [];
      members.push(member);
      grouped.set(score, members);
    }
    const percentiles = new Map<string, number>();
    let playersFaster = 0;
    for (const [, members] of [...grouped.entries()].sort((first, second) => first[0] - second[0])) {
      const playersSlower = tier.times.length - playersFaster - members.length;
      const percentile = tier.times.length <= 1 || playersFaster === 0
        ? 1
        : playersSlower / (tier.times.length - 1);
      for (const member of members) percentiles.set(member, percentile);
      playersFaster += members.length;
    }
    percentilesByTier.set(tier.key, percentiles);
  }

  const scores = new Map<string, UserScore>();
  for (const id of participantIds) {
    const tierScores: Record<TierName, TierScore> = {
      easy: { timeMs: null, percentile: 0, points: 0 },
      medium: { timeMs: null, percentile: 0, points: 0 },
      hard: { timeMs: null, percentile: 0, points: 0 },
    };
    for (const tier of tierData) {
      const timeMs = byTier.get(tier.key)?.get(id);
      if (timeMs === undefined) {
        tierScores[tier.key] = { timeMs: null, percentile: 0, points: 0 };
        continue;
      }
      const percentile = percentilesByTier.get(tier.key)?.get(id) ?? 0;
      tierScores[tier.key] = {
        timeMs,
        percentile,
        points: Math.round(percentile * DIFFICULTY_POINTS[tier.difficulty]),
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
      totalPts: tierScores.easy.points + tierScores.medium.points + tierScores.hard.points,
      rank: 0,
    });
  }

  const ranked = [...scores.entries()].sort(
    (first, second) => second[1].totalPts - first[1].totalPts || first[1].username.localeCompare(second[1].username)
  );
  ranked.forEach(([, score], index) => { score.rank = index + 1; });
  const toEntry = (score: UserScore): LeaderboardEntry => ({
    username: score.username,
    totalPts: score.totalPts,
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
    entries: ranked.slice(0, 100).map(([, score]) => toEntry(score)),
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

game.get('/leaderboard', async (c) => {
  try {
    const result = await getLeaderboard(getTodayUtcDateKey(), getUserId());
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
  if (!isRecord(payload) || !isDifficulty(payload.difficulty) || !validTime(payload.timeMs)) {
    return c.json({ error: 'Difficulty or completion time is invalid.' }, 400);
  }

  try {
    const dateKey = getTodayUtcDateKey();
    const difficulty = payload.difficulty;
    const key = scoreKey(dateKey, difficulty);
    const existing = await redis.zScore(key, userId);
    const bestTimeMs = existing === undefined ? payload.timeMs : Math.min(existing, payload.timeMs);
    const username = context.username ?? await reddit.getCurrentUsername();
    await Promise.all([
      redis.zAdd(key, { member: userId, score: bestTimeMs }),
      redis.zAdd(participantsKey(dateKey), { member: userId, score: 0 }),
      redis.hSet(profileKey(dateKey), { [userId]: username ?? 'Redditor' }),
    ]);
    await updateJourney(userId, dateKey);
    const completedScores = await Promise.all(
      tierConfigs.map(({ difficulty: completedDifficulty }) =>
        redis.zScore(scoreKey(dateKey, completedDifficulty), userId)
      )
    );
    if (completedScores.every((score) => score !== undefined)) {
      await redis.hSet(journeyKey(userId), { trifectaDate: dateKey });
    }
    const leaderboard = await getLeaderboard(dateKey, userId);
    return c.json({
      accepted: true,
      bestTimeMs,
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
    const dateKey = getTodayUtcDateKey();
    const leaderboard = await getLeaderboard(dateKey, userId);
    const entry = leaderboard.currentUser;
    if (!entry) return c.json({ error: 'Complete a difficulty before sharing a scorecard.' }, 409);
    const dayNumber = Math.floor(
      (Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${dateKey.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000
    ) + 1;
    const seconds = (value: TierScore) => value.timeMs === null ? '—' : `${(value.timeMs / 1000).toFixed(1)}s`;
    const text = `🪝 Last Hook #${dayNumber} | 🏆 ${entry.totalPts}/225 pts (Rank #${entry.rank}) | E: ${seconds(entry.easy)} • M: ${seconds(entry.medium)} • H: ${seconds(entry.hard)} | 🔥 ${entry.currentStreak}d Streak${entry.trifecta ? ' · 👑 Trifecta' : ''}`;
    await reddit.submitComment({ id: context.postId, text, runAs: 'USER' });
    return c.json({ success: true });
  } catch (error) {
    console.error(`Scorecard share failed for user ${userId}:`, error);
    return c.json({ error: 'Could not post your scorecard.' }, 500);
  }
});
