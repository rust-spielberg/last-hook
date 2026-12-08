import type { Difficulty } from '../../shared/types';

type TopHudProps = {
  difficulty: Difficulty;
  onDifficultyChange: (difficulty: Difficulty) => void;
  completed: Record<Difficulty, boolean>;
  elapsedMs: number;
  moves: number;
  streak: number;
  muted: boolean;
  onMuteToggle: () => void;
  onLeaderboardOpen: () => void;
};

const difficulties: Array<{ key: Difficulty; label: string }> = [
  { key: 'EASY', label: 'EASY' },
  { key: 'MEDIUM', label: 'MEDIUM' },
  { key: 'HARD', label: 'HARD' },
];

const formatTime = (elapsedMs: number): string =>
  `${(Math.floor(elapsedMs / 100) / 10).toFixed(1).padStart(4, '0')}s`;

export const TopHud = ({
  difficulty, onDifficultyChange, completed, elapsedMs, moves, streak, muted,
  onMuteToggle, onLeaderboardOpen,
}: TopHudProps) => (
  <header className="top-hud">
    <div className="brand">
      <span className="brand-hook">⌁</span>
      <div><h1>LAST HOOK</h1><p>DAILY JOINERY · {new Date().toISOString().slice(0, 10)}</p></div>
    </div>
    <div className="hud-controls">
      <div className="difficulty-tabs" role="tablist" aria-label="Puzzle difficulty">
        {difficulties.map(({ key, label }) => (
          <button
            aria-selected={difficulty === key}
            className={`difficulty-tab ${difficulty === key ? 'active' : ''}`}
            key={key}
            onClick={() => onDifficultyChange(key)}
            role="tab"
            type="button"
          >
            <span>{label}{completed[key] && <b className="completed-check"> ✓</b>}</span>
          </button>
        ))}
      </div>
      <div className="readouts">
        <div className="readout"><small>TIME</small><strong>{formatTime(elapsedMs)}</strong></div>
        <div className="readout"><small>MOVES</small><strong>{moves}</strong></div>
        <div className="readout streak-readout"><small>STREAK</small><strong>🔥 {streak}</strong></div>
        <button className="icon-button" onClick={onLeaderboardOpen} title="Leaderboard" type="button">🏆</button>
        <button className="icon-button" onClick={onMuteToggle} title={muted ? 'Turn music and sound on' : 'Mute music and sound'} type="button">{muted ? '◌' : '♪'}</button>
      </div>
    </div>
  </header>
);
