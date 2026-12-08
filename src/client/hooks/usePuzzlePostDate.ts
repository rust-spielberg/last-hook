import { useEffect, useState } from 'react';
import { context } from '@devvit/web/client';
import { getStoredPuzzleDateKey, isPuzzleDateKey } from '../../shared/postPuzzleDate';

type PuzzleContextResponse = { dateKey: string };

export const usePuzzlePostDate = () => {
  const [dateKey, setDateKey] = useState<string | null>(() => getStoredPuzzleDateKey(context.postData));
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const loadDate = async () => {
      try {
        const response = await fetch('/api/puzzle-context');
        if (!response.ok) throw new Error('Could not load this post’s puzzle date.');
        const payload: unknown = await response.json();
        if (
          typeof payload !== 'object' || payload === null ||
          !isPuzzleDateKey((payload as PuzzleContextResponse).dateKey)
        ) {
          throw new Error('This post returned an invalid puzzle date.');
        }
        if (!cancelled) {
          setDateKey((payload as PuzzleContextResponse).dateKey);
          setError('');
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this post’s puzzle date.');
        }
      }
    };
    void loadDate();
    return () => { cancelled = true; };
  }, []);

  return { dateKey, error };
};
