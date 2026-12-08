const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export const isPuzzleDateKey = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
};

export const getStoredPuzzleDateKey = (postData: unknown): string | null => {
  if (!isRecord(postData)) return null;
  return isPuzzleDateKey(postData.puzzleDateKey) ? postData.puzzleDateKey : null;
};

export const resolvePostPuzzleDateKey = (postData: unknown, createdAt: Date): string =>
  getStoredPuzzleDateKey(postData) ?? createdAt.toISOString().slice(0, 10);
