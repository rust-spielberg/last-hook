import { useEffect, useState } from 'react';
import { DIFFICULTY_POINTS, isLeaderboardResponse, type Difficulty, type LeaderboardEntry, type LeaderboardResponse } from '../../shared/types';

type BoardTab = 'OVERALL' | Difficulty;
type Props = { onClose: () => void };
const tabs: Array<{ key: BoardTab; label: string }> = [
  { key: 'OVERALL', label: 'Overall · 225p' },
  { key: 'EASY', label: 'Easy · 50p' },
  { key: 'MEDIUM', label: 'Medium · 75p' },
  { key: 'HARD', label: 'Hard · 100p' },
];
const tierName = (tab: Difficulty): 'easy' | 'medium' | 'hard' => {
  switch (tab) {
    case 'EASY': return 'easy';
    case 'MEDIUM': return 'medium';
    case 'HARD': return 'hard';
  }
};
const scoreFor = (entry: LeaderboardEntry, tab: BoardTab): number =>
  tab === 'OVERALL' ? entry.totalPts : entry[tierName(tab)].points;

export const LeaderboardModal = ({ onClose }: Props) => {
  const [tab, setTab] = useState<BoardTab>('OVERALL');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch('/api/leaderboard');
        if (!response.ok) throw new Error('Leaderboard is not available right now.');
        const result: unknown = await response.json();
        if (!isLeaderboardResponse(result)) throw new Error('Leaderboard response was invalid.');
        if (active) { setData(result); setError(''); }
      } catch {
        if (active) setError('Leaderboard is not available right now.');
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), 15_000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  const entries = (data?.entries ?? [])
    .filter((entry) => tab === 'OVERALL' || entry[tierName(tab)].timeMs !== null)
    .sort((first, second) => scoreFor(second, tab) - scoreFor(first, tab));
  const maxPoints = tab === 'OVERALL' ? 225 : DIFFICULTY_POINTS[tab];
  return (
    <div className="modal-scrim" role="presentation" onClick={onClose}>
      <section aria-label="Daily leaderboard" aria-modal="true" className="modal-card leaderboard-card" onClick={(event) => event.stopPropagation()} role="dialog">
        <button aria-label="Close leaderboard" className="modal-close" onClick={onClose} type="button">×</button>
        <p className="eyebrow">TODAY’S CRAFTSMEN</p><h2>Daily leaderboard</h2>
        <div className="leaderboard-tabs">
          {tabs.map((item) => <button className={tab === item.key ? 'selected' : ''} key={item.key} onClick={() => setTab(item.key)} type="button">{item.label}</button>)}
        </div>
        <div className="leaderboard-list">
          {error && <p className="inline-error">{error}</p>}
          {!error && entries.length === 0 && <p className="empty-board">Be the first to set today’s pace.</p>}
          {entries.slice(0, 20).map((entry, index) => (
            <div className="leaderboard-row" key={entry.username}>
              <span className="rank">{String(index + 1).padStart(2, '0')}</span>
              <span className="player-name">{entry.username}{entry.trifecta ? ' 👑' : ''}</span>
              <span className="player-streak">🔥 {entry.currentStreak}</span>
              <strong>{scoreFor(entry, tab)}<small>/{maxPoints}</small></strong>
            </div>
          ))}
        </div>
        <p className="refresh-note">Scores recalculate live · refreshes every 15 seconds</p>
      </section>
    </div>
  );
};
