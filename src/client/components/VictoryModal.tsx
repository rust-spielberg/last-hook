import type { Difficulty, LeaderboardEntry } from '../../shared/types';

type Props = {
  difficulty: Difficulty;
  timeMs: number;
  entry: LeaderboardEntry | null;
  combinedScore: number;
  streak: number;
  onShare: () => void;
  shareStatus: string;
  onClose: () => void;
};

const tierName = (difficulty: Difficulty): 'easy' | 'medium' | 'hard' => {
  switch (difficulty) {
    case 'EASY': return 'easy';
    case 'MEDIUM': return 'medium';
    case 'HARD': return 'hard';
  }
};

export const VictoryModal = ({
  difficulty, timeMs, entry, combinedScore, streak, onShare, shareStatus, onClose,
}: Props) => {
  const percentile = entry?.[tierName(difficulty)].percentile ?? 1;
  const percentileText = Math.round(percentile * 100);
  const points = entry?.[tierName(difficulty)].points ?? 0;
  return (
    <div className="modal-scrim" role="presentation">
      <section aria-label="Puzzle solved" aria-modal="true" className="modal-card victory-card" role="dialog">
        <div className="victory-rosette">✦</div>
        <p className="eyebrow">A CLEAN RELEASE</p><h2>Every hook, accounted for.</h2>
        <p className="victory-time">{(timeMs / 1000).toFixed(1)}s <span>· {entry?.rank ? `rank #${entry.rank}` : 'daily score saved'}</span></p>
        <div className="percentile-wrap">
          <div className="percentile-caption"><span>DAILY PERCENTILE</span><strong>Faster than {percentileText}% of Redditors today</strong></div>
          <div className="percentile-track"><span style={{ width: `${percentileText}%` }} /></div>
        </div>
        <div className="victory-stats">
          <div><small>{difficulty} POINTS</small><strong>+{points}</strong></div>
          <div><small>COMBINED SCORE</small><strong>{combinedScore}<i>/225</i></strong></div>
          <div><small>STREAK</small><strong>🔥 {streak}d</strong></div>
        </div>
        <button className="share-button" onClick={onShare} type="button">🪝 Share to Comments</button>
        {shareStatus && <p className="share-status">{shareStatus}</p>}
        <button className="text-button" onClick={onClose} type="button">Back to the board</button>
      </section>
    </div>
  );
};
