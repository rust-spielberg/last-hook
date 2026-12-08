import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import { getTodayUtcDateKey } from '../../shared/puzzleGenerator';

export const scheduler = new Hono();

scheduler.post('/daily-post', async (c) => {
  try {
    const dateKey = getTodayUtcDateKey();
    const dayNumber = Math.floor(
      (Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${dateKey.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000
    ) + 1;
    const post = await reddit.submitCustomPost({
      subredditName: context.subredditName,
      title: `Last Hook #${dayNumber} — Today's Joinery Puzzle | Can you unhook the Hard Mandala?`,
      entry: 'default',
      postData: { puzzleDateKey: dateKey },
    });
    return c.json({ success: true, postId: post.id, dateKey });
  } catch (error) {
    console.error('Daily puzzle post creation failed:', error);
    return c.json({ error: 'Could not create the daily puzzle post.' }, 500);
  }
});
