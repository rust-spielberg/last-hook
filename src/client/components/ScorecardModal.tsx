import { useState } from 'react';
import type { LeaderboardEntry, TierScore } from '../../shared/types';

type Props = {
  dateKey: string;
  entry: LeaderboardEntry | null;
  onClose: () => void;
};

const tiers: Array<{ label: string; key: 'easy' | 'medium' | 'hard' }> = [
  { label: 'EASY', key: 'easy' },
  { label: 'MEDIUM', key: 'medium' },
  { label: 'HARD', key: 'hard' },
];

const formatTime = (score: TierScore | null | undefined): string =>
  score?.timeMs === null || score?.timeMs === undefined ? '—' : `${(score.timeMs / 1000).toFixed(1)}s`;

export const ScorecardModal = ({ dateKey, entry, onClose }: Props) => {
  const [shareStatus, setShareStatus] = useState('');
  const [sharing, setSharing] = useState(false);
  const hasScore = entry !== null && tiers.some(({ key }) => entry[key].timeMs !== null);

  const shareScorecard = async () => {
    setSharing(true);
    setShareStatus('');
    try {
      const response = await fetch('/api/share-score', { method: 'POST' });
      if (!response.ok) throw new Error('Could not share your scorecard. Try again shortly.');
      setShareStatus('Your scorecard was shared to the puzzle comments.');
    } catch (error) {
      setShareStatus(error instanceof Error ? error.message : 'Could not share your scorecard.');
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="scorecard-overlay" role="presentation" onClick={onClose}>
      <section aria-label="Your daily scorecard" aria-modal="true" className="scorecard-card" onClick={(event) => event.stopPropagation()} role="dialog">
        <button aria-label="Close scorecard" className="modal-close" onClick={onClose} type="button">×</button>
        <div aria-hidden="true" className="scorecard-art">
          <span className="scorecard-plank scorecard-plank-back" />
          <span className="scorecard-plank scorecard-plank-front" />
          <span className="scorecard-screw">✦</span>
          <span className="scorecard-glint" />
        </div>
        <header className="scorecard-heading">
          <p className="eyebrow">LAST HOOK · DAILY SCORECARD</p>
          <h2>{entry?.username ?? 'Your run'}</h2>
          <span>{dateKey} UTC</span>
        </header>
        <div className="scorecard-results">
          {tiers.map(({ label, key }, index) => {
            const score = entry?.[key];
            return (
              <div className="scorecard-result" key={key} style={{ animationDelay: `${240 + index * 100}ms` }}>
                <span>{label}</span>
                <strong>{formatTime(score)}</strong>
                <small>{score?.moves === null || score?.moves === undefined ? '— moves' : `${score.moves} moves`}</small>
              </div>
            );
          })}
        </div>
        <div className="scorecard-total">
          <span>{entry?.trifecta ? 'OVERALL RANK' : 'DAILY TOTAL'}</span>
          <strong>{entry?.trifecta ? `#${entry.rank}` : entry?.totalTimeMs === null || !entry ? 'Complete all 3 to rank' : `${(entry.totalTimeMs / 1000).toFixed(1)}s`}</strong>
          {entry?.trifecta && <small>{entry.totalTimeMs === null ? '' : `${(entry.totalTimeMs / 1000).toFixed(1)}s total · ${entry.totalMoves ?? '—'} moves`}</small>}
        </div>
        <p className="scorecard-invite">Can you beat today’s joinery? Play and post your time.</p>
        <button className="share-button" disabled={!hasScore || sharing} onClick={() => void shareScorecard()} type="button">
          {sharing ? 'Sharing…' : '🪝 Share to Puzzle Comments'}
        </button>
        {shareStatus && <p aria-live="polite" className="share-status">{shareStatus}</p>}
      </section>
    </div>
  );
};
