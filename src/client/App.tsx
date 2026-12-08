import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isLeaderboardResponse, type Difficulty, type LeaderboardEntry, type LeaderboardResponse, type PinState, type Puzzle } from '../shared/types';
import { generateDailyPuzzles } from '../shared/puzzleGenerator';
import { LeaderboardModal } from './components/LeaderboardModal';
import { PuzzleCanvas } from './components/PuzzleCanvas';
import { TopHud } from './components/TopHud';
import { VictoryModal } from './components/VictoryModal';
import { usePuzzlePostDate } from './hooks/usePuzzlePostDate';
import { sound } from './utils/sound';

const initialPins = (puzzle: Puzzle): PinState[] => {
  const pinsById = new Map<string, PinState>();
  for (const piece of puzzle.pieces) {
    piece.pins.forEach((pinId, index) => {
      const socketId = piece.holeSocketIds[index];
      if (!socketId) throw new Error(`Missing socket mapping for ${pinId}`);
      const existing = pinsById.get(pinId);
      if (existing) existing.pieceIds.push(piece.id);
      else pinsById.set(pinId, { id: pinId, pieceIds: [piece.id], socketId });
    });
  }
  return [...pinsById.values()];
};

const emptyCompletion = (): Record<Difficulty, boolean> => ({
  EASY: false,
  MEDIUM: false,
  HARD: false,
});

type MoveSnapshot = {
  pins: PinState[];
  clearedPieceIds: string[];
  moves: number;
  startedAt: number | null;
  elapsedMs: number;
};

export const App = () => {
  const { dateKey, error } = usePuzzlePostDate();
  if (!dateKey) {
    return (
      <main className="game-shell" aria-busy={!error}>
        <p role={error ? 'alert' : 'status'}>{error || 'Loading this post’s puzzle…'}</p>
        {error && <button onClick={() => window.location.reload()} type="button">Retry</button>}
      </main>
    );
  }
  return <DailyGame dateKey={dateKey} />;
};

const DailyGame = ({ dateKey }: { dateKey: string }) => {
  const puzzles = useMemo(() => generateDailyPuzzles(dateKey), [dateKey]);
  const [difficulty, setDifficulty] = useState<Difficulty>('EASY');
  const puzzle = puzzles[difficulty];
  const [pins, setPins] = useState<PinState[]>(() => initialPins(puzzle));
  const [clearedPieceIds, setClearedPieceIds] = useState<string[]>([]);
  const clearedPieceIdsRef = useRef(clearedPieceIds);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [moveHistory, setMoveHistory] = useState<MoveSnapshot[]>([]);
  const [redoHistory, setRedoHistory] = useState<MoveSnapshot[]>([]);
  const [boardVersion, setBoardVersion] = useState(0);
  const [moves, setMoves] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [solved, setSolved] = useState(false);
  const [deadlocked, setDeadlocked] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [muted, setMuted] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [finishedEntry, setFinishedEntry] = useState<LeaderboardEntry | null>(null);
  const [shareStatus, setShareStatus] = useState('');
  const [submissionStatus, setSubmissionStatus] = useState('');

  const refreshLeaderboard = useCallback(async (): Promise<LeaderboardResponse | null> => {
    try {
      const response = await fetch('/api/leaderboard');
      if (!response.ok) throw new Error('Could not load this post’s leaderboard.');
      const payload: unknown = await response.json();
      if (!isLeaderboardResponse(payload)) throw new Error('Leaderboard response was invalid.');
      setLeaderboard(payload);
      return payload;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load this post’s leaderboard.';
      setSubmissionStatus(message);
      return null;
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshLeaderboard(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshLeaderboard]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (startedAt !== null && !solved) setElapsedMs(Date.now() - startedAt);
    }, 100);
    return () => window.clearInterval(timer);
  }, [startedAt, solved]);

  useEffect(() => {
    if (deadlocked) sound.play('deadlock');
  }, [deadlocked]);

  useEffect(() => {
    clearedPieceIdsRef.current = clearedPieceIds;
  }, [clearedPieceIds]);

  useEffect(() => {
    if (!solved) return;
    const completionTime = elapsedMs;
    const submit = async () => {
      try {
        const response = await fetch('/api/submit-score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ difficulty, timeMs: completionTime, moves }),
        });
        if (!response.ok) throw new Error('Puzzle solved, but the official score could not be saved.');
        const fresh = await refreshLeaderboard();
        const entry = fresh?.currentUser ?? null;
        setFinishedEntry(entry);
        if (!entry) setSubmissionStatus('Puzzle solved. Your score will appear once Reddit identifies your account.');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Score submission failed.';
        setSubmissionStatus(message);
      }
    };
    void submit();
  }, [difficulty, elapsedMs, moves, refreshLeaderboard, solved]);

  const completed = useMemo(() => {
    const values = emptyCompletion();
    for (const tier of leaderboard?.completedDifficulties ?? []) values[tier] = true;
    return values;
  }, [leaderboard]);

  const changeDifficulty = (nextDifficulty: Difficulty) => {
    if (nextDifficulty === difficulty) return;
    setDifficulty(nextDifficulty);
    setPins(initialPins(puzzles[nextDifficulty]));
    setClearedPieceIds([]);
    setSelectedPinId(null);
    setMoveHistory([]);
    setRedoHistory([]);
    setMoves(0);
    setStartedAt(null);
    setElapsedMs(0);
    setSolved(false);
    setDeadlocked(false);
    setFinishedEntry(null);
    setSubmissionStatus('');
    setBoardVersion((version) => version + 1);
  };

  const restart = () => {
    setPins(initialPins(puzzle));
    setClearedPieceIds([]);
    setSelectedPinId(null);
    setMoveHistory([]);
    setRedoHistory([]);
    setMoves(0);
    setStartedAt(null);
    setElapsedMs(0);
    setSolved(false);
    setDeadlocked(false);
    setFinishedEntry(null);
    setShareStatus('');
    setSubmissionStatus('');
    setBoardVersion((version) => version + 1);
  };

  const undo = () => {
    const previous = moveHistory.at(-1);
    if (!previous) return;
    const historyRest = moveHistory.slice(0, -1);
    setMoveHistory(historyRest);
    setRedoHistory((history) => [...history, { pins, clearedPieceIds, moves, startedAt, elapsedMs }]);
    setPins(previous.pins);
    setMoves(previous.moves);
    setClearedPieceIds(previous.clearedPieceIds);
    setSelectedPinId(null);
    setSolved(false);
    setDeadlocked(false);
    setFinishedEntry(null);
    setStartedAt(previous.startedAt);
    setElapsedMs(previous.elapsedMs);
    setBoardVersion((version) => version + 1);
  };

  const redo = () => {
    const next = redoHistory.at(-1);
    if (!next) return;
    setRedoHistory((history) => history.slice(0, -1));
    setMoveHistory((history) => [...history, { pins, clearedPieceIds, moves, startedAt, elapsedMs }]);
    setPins(next.pins);
    setClearedPieceIds(next.clearedPieceIds);
    setMoves(next.moves);
    setStartedAt(next.startedAt);
    setElapsedMs(next.elapsedMs);
    setSelectedPinId(null);
    setSolved(false);
    setDeadlocked(false);
    setFinishedEntry(null);
    setBoardVersion((version) => version + 1);
  };

  const dropPin = (socketId: string) => {
    if (!selectedPinId || pins.some((pin) => pin.socketId === socketId)) return;
    setMoveHistory((history) => [...history, { pins, clearedPieceIds, moves, startedAt, elapsedMs }]);
    setRedoHistory([]);
    setPins((current) =>
      current.map((pin) => pin.id === selectedPinId ? { ...pin, pieceIds: [], socketId } : pin)
    );
    setMoves((count) => count + 1);
    setStartedAt((time) => time ?? Date.now());
    setSelectedPinId(null);
    setShareStatus('');
  };

  const handlePieceFall = useCallback((pieceId: string) => {
    if (clearedPieceIdsRef.current.includes(pieceId)) return;
    const next = [...clearedPieceIdsRef.current, pieceId];
    clearedPieceIdsRef.current = next;
    setClearedPieceIds(next);
    if (next.length === puzzle.pieces.length) {
      const completionTime = startedAt === null ? 0 : Date.now() - startedAt;
      setElapsedMs(completionTime);
      setSolved(true);
      sound.play('victory');
    }
  }, [puzzle.pieces.length, startedAt]);

  const shareScore = async () => {
    setShareStatus('');
    try {
      const response = await fetch('/api/share-score', { method: 'POST' });
      if (!response.ok) throw new Error('Could not share the score. Try again in a moment.');
      setShareStatus('Scorecard posted to the discussion. Nice work!');
    } catch (error) {
      setShareStatus(error instanceof Error ? error.message : 'Could not share the score.');
    }
  };

  const combinedTimeMs = finishedEntry?.totalTimeMs ?? leaderboard?.currentUser?.totalTimeMs ?? null;
  const currentStreak = leaderboard?.currentStreak ?? finishedEntry?.currentStreak ?? 0;
  const phase = solved ? 'SOLVED' : deadlocked ? 'DEADLOCK' : moves > 0 ? 'PLAYING' : 'READY';

  return (
    <main className="game-shell" data-phase={phase}>
      <TopHud
        completed={completed}
        difficulty={difficulty}
        elapsedMs={moves === 0 ? 0 : elapsedMs}
        moves={moves}
        muted={muted}
        onDifficultyChange={changeDifficulty}
        onLeaderboardOpen={() => setShowLeaderboard(true)}
        onMuteToggle={() => {
          const next = !muted;
          setMuted(next);
          sound.setMuted(next);
        }}
        streak={currentStreak}
      />
      <section className="board-stage">
        <div className="board-heading">
          <div>
            <p className="eyebrow">{difficulty} · {puzzle.title}</p>
            <h2>{clearedPieceIds.length === puzzle.pieces.length ? 'Joinery released' : 'Find the last hook'}</h2>
          </div>
          <p className="board-instruction">
            {selectedPinId ? 'Choose a clear socket for the lifted pin' : 'Lift a brass pin, then move it to an open socket'}
          </p>
        </div>
        <PuzzleCanvas
          clearedPieceIds={clearedPieceIds}
          key={`${dateKey}-${difficulty}-${boardVersion}`}
          deadlocked={deadlocked}
          onDeadlockChange={setDeadlocked}
          onPieceFall={handlePieceFall}
          onPinSelect={setSelectedPinId}
          onSocketDrop={dropPin}
          pins={pins}
          puzzle={puzzle}
          selectedPinId={selectedPinId}
        />
        <div className="board-legend">
          <span><i className="legend-pin" /> brass hook</span>
          <span><i className="legend-open" /> open socket</span>
          <span className="remaining-count">{puzzle.pieces.length - clearedPieceIds.length} plates remain</span>
        </div>
      </section>
      <footer className="action-bar">
        <p>{submissionStatus || (solved ? 'A fine piece of work.' : 'Unhook every plate without jamming the board.')}</p>
        <div>
          <button disabled={moveHistory.length === 0 || solved} onClick={undo} type="button">↶ Undo</button>
          <button disabled={redoHistory.length === 0 || solved} onClick={redo} type="button">↷ Redo</button>
          <button onClick={restart} type="button">↻ Restart</button>
        </div>
      </footer>
      {showLeaderboard && <LeaderboardModal onClose={() => setShowLeaderboard(false)} />}
      {solved && (
        <VictoryModal
          combinedTimeMs={combinedTimeMs}
          difficulty={difficulty}
          moves={moves}
          entry={finishedEntry}
          onLeaderboard={() => {
            setSolved(false);
            setShowLeaderboard(true);
          }}
          onPlayAgain={restart}
          onShare={() => void shareScore()}
          shareStatus={shareStatus}
          streak={currentStreak}
          timeMs={elapsedMs}
        />
      )}
    </main>
  );
};
