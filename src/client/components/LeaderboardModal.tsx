import { useEffect, useState } from 'react';
import { isLeaderboardResponse, type Difficulty, type LeaderboardEntry, type LeaderboardResponse } from '../../shared/types';
import { ScorecardModal } from './ScorecardModal';

type BoardTab = 'OVERALL' | Difficulty;
type Props = { onClose: () => void };
const tabs: Array<{ key: BoardTab; label: string }> = [
  { key: 'OVERALL', label: 'Overall · Avg time' },
  { key: 'EASY', label: 'Easy' },
  { key: 'MEDIUM', label: 'Medium' },
  { key: 'HARD', label: 'Hard' },
];
const tierName = (tab: Difficulty): 'easy' | 'medium' | 'hard' => {
  switch (tab) {
    case 'EASY': return 'easy';
    case 'MEDIUM': return 'medium';
    case 'HARD': return 'hard';
  }
};
const timeFor = (entry: LeaderboardEntry, tab: BoardTab): number =>
  tab === 'OVERALL' ? entry.totalTimeMs ?? Number.MAX_SAFE_INTEGER : entry[tierName(tab)].timeMs ?? Number.MAX_SAFE_INTEGER;
const movesFor = (entry: LeaderboardEntry, tab: BoardTab): number =>
  tab === 'OVERALL' ? entry.totalMoves ?? Number.MAX_SAFE_INTEGER : entry[tierName(tab)].moves ?? Number.MAX_SAFE_INTEGER;
const formatTime = (timeMs: number | null): string => timeMs === null ? '—' : `${(timeMs / 1000).toFixed(1)}s`;

export const LeaderboardModal = ({ onClose }: Props) => {
  const [tab, setTab] = useState<BoardTab>('OVERALL');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState('');
  const [showScorecard, setShowScorecard] = useState(false);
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
    .filter((entry) => tab === 'OVERALL' ? entry.totalTimeMs !== null : entry[tierName(tab)].timeMs !== null)
    .sort((first, second) => timeFor(first, tab) - timeFor(second, tab) || movesFor(first, tab) - movesFor(second, tab));
  return (
    <div className="modal-scrim" role="presentation" onClick={onClose}>
      <section aria-label="Daily leaderboard" aria-modal="true" className="modal-card leaderboard-card" onClick={(event) => event.stopPropagation()} role="dialog">
        <button aria-label="Close leaderboard" className="modal-close" onClick={onClose} type="button">×</button>
        <p className="eyebrow">TODAY’S CRAFTSMEN</p><h2>Daily leaderboard</h2>
        <button aria-haspopup="dialog" className="leaderboard-scorecard-button" disabled={!data} onClick={() => setShowScorecard(true)} type="button">✦ View My Scorecard</button>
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
              <strong>{formatTime(tab === 'OVERALL' ? entry.totalTimeMs : entry[tierName(tab)].timeMs)}<small> · {movesFor(entry, tab)} moves</small></strong>
            </div>
          ))}
        </div>
        <p className="refresh-note">Fastest time ranks first; fewer moves break ties · refreshes every 15 seconds</p>
        {showScorecard && data && (
          <ScorecardModal dateKey={data.dateKey} entry={data.currentUser} onClose={() => setShowScorecard(false)} />
        )}
      </section>
    </div>
  );
};
