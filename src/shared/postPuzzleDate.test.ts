import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getStoredPuzzleDateKey, resolvePostPuzzleDateKey } from './postPuzzleDate.ts';

describe('post-specific puzzle dates', () => {
  it('prefers the date saved on a scheduled post', () => {
    assert.equal(
      resolvePostPuzzleDateKey({ puzzleDateKey: '2026-12-13' }, new Date('2026-12-14T00:01:00Z')),
      '2026-12-13'
    );
  });

  it('uses the post creation UTC date for older posts without saved metadata', () => {
    assert.equal(resolvePostPuzzleDateKey(undefined, new Date('2026-12-12T23:59:00Z')), '2026-12-12');
  });

  it('ignores malformed saved dates and falls back to post creation time', () => {
    assert.equal(getStoredPuzzleDateKey({ puzzleDateKey: '2026-02-30' }), null);
    assert.equal(resolvePostPuzzleDateKey({ puzzleDateKey: 'not-a-date' }, new Date('2026-12-11T08:00:00Z')), '2026-12-11');
  });
});
