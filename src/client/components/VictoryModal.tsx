import type { Difficulty, LeaderboardEntry } from '../../shared/types';

type Props = {
  difficulty: Difficulty;
  timeMs: number;
  moves: number;
  entry: LeaderboardEntry | null;
  combinedTimeMs: number | null;
  streak: number;
  onShare: () => void;
  shareStatus: string;
  onLeaderboard: () => void;
  onPlayAgain: () => void;
};

const tierName = (difficulty: Difficulty): 'easy' | 'medium' | 'hard' => {
  switch (difficulty) {
    case 'EASY': return 'easy';
    case 'MEDIUM': return 'medium';
    case 'HARD': return 'hard';
  }
};

export const VictoryModal = ({
  difficulty, timeMs, moves, entry, combinedTimeMs, streak, onShare, shareStatus, onLeaderboard, onPlayAgain,
}: Props) => {
  const tier = entry?.[tierName(difficulty)];
  const personalBest = tier?.timeMs === timeMs && tier?.moves === moves;
  return (
    <div className="modal-scrim" role="presentation">
      <section aria-label="Puzzle solved" aria-modal="true" className="modal-card victory-card" role="dialog">
        <div className="victory-rosette">✦</div>
        <p className="eyebrow">A CLEAN RELEASE</p><h2>Every hook, accounted for.</h2>
        <p className="victory-time">{(timeMs / 1000).toFixed(1)}s <span>· {moves} moves · {personalBest ? 'Personal best!' : 'Run saved'}</span></p>
        <div className="victory-stats">
          <div><small>{difficulty} BEST</small><strong>{tier?.timeMs ? `${(tier.timeMs / 1000).toFixed(1)}s` : '—'}</strong></div>
          <div><small>DAILY TOTAL</small><strong>{combinedTimeMs === null ? 'Complete all 3' : `${(combinedTimeMs / 1000).toFixed(1)}s`}</strong></div>
          <div><small>STREAK</small><strong>🔥 {streak}d</strong></div>
        </div>
        <button className="share-button" onClick={onShare} type="button">🪝 Share to Comments</button>
        {shareStatus && <p className="share-status">{shareStatus}</p>}
        <div className="victory-actions">
          <button className="victory-secondary" onClick={onLeaderboard} type="button">🏆 Leaderboard</button>
          <button className="victory-primary" onClick={onPlayAgain} type="button">↻ Play Again</button>
        </div>
      </section>
    </div>
  );
};
