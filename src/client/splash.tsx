import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { usePuzzlePostDate } from './hooks/usePuzzlePostDate';

const PREVIEW_SCREWS = [
  { x: 90, y: 46, selected: false },
  { x: 190, y: 46, selected: false },
  { x: 74, y: 110, selected: false },
  { x: 206, y: 110, selected: false },
  { x: 140, y: 78, selected: true },
] as const;

const PREVIEW_OPEN_HOLES = [
  { x: 140, y: 21, target: true },
  { x: 46, y: 135, target: false },
  { x: 234, y: 135, target: false },
] as const;

const DIFFICULTY_TIERS = [
  { label: 'Easy', pattern: 'Light frame' },
  { label: 'Medium', pattern: 'Layered weave' },
  { label: 'Hard', pattern: 'Dense interlock' },
] as const;

export const Splash = () => {
  const { dateKey, error } = usePuzzlePostDate();
  if (!dateKey) {
    return (
      <main className="splash-shell" aria-busy={!error}>
        <div className="splash-stage">
          <p role={error ? 'alert' : 'status'}>{error || 'Loading this post’s puzzle…'}</p>
          {error && <button onClick={() => window.location.reload()} type="button">Retry</button>}
        </div>
      </main>
    );
  }
  const todayUtc = dateKey;

  return (
    <main className="splash-shell">
      <div className="splash-stage">
        <header className="splash-header">
          <div className="splash-brand-row">
            <div aria-hidden="true" className="splash-medallion">⌁</div>
            <div className="splash-title-group">
              <p className="eyebrow">A DAILY JOINERY PUZZLE</p>
              <h1>LAST HOOK</h1>
            </div>
          </div>
          <p className="splash-date">
            <span>TODAY’S PUZZLE</span>
            <span aria-hidden="true" className="splash-dot">·</span>
            <time dateTime={todayUtc}>{todayUtc} UTC</time>
          </p>
        </header>

        <section aria-label="Inlaid wooden joinery board preview" className="splash-preview-frame">
          <svg
            aria-hidden="true"
            className="splash-preview-svg"
            viewBox="0 0 280 156"
          >
            <defs>
              <linearGradient id="lh-board" x1="0" x2="1" y1="0" y2="1">
                <stop offset="0%" stopColor="#523525" />
                <stop offset="100%" stopColor="#382217" />
              </linearGradient>
              <linearGradient id="lh-brass" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#f0d28f" />
                <stop offset="100%" stopColor="#b9833d" />
              </linearGradient>
            </defs>

            <rect
              fill="url(#lh-board)"
              height="144"
              rx="8"
              stroke="rgba(229, 200, 151, 0.24)"
              strokeWidth="1"
              width="268"
              x="6"
              y="6"
            />
            <line stroke="rgba(255, 232, 194, 0.05)" strokeWidth="1" x1="16" x2="264" y1="38" y2="38" />
            <line stroke="rgba(255, 232, 194, 0.04)" strokeWidth="1" x1="16" x2="264" y1="78" y2="78" />
            <line stroke="rgba(255, 232, 194, 0.05)" strokeWidth="1" x1="16" x2="264" y1="118" y2="118" />

            {/* Open parking sockets */}
            {PREVIEW_OPEN_HOLES.map((hole) => (
              <g key={`${hole.x}-${hole.y}`}>
                {hole.target && (
                  <circle
                    cx={hole.x}
                    cy={hole.y}
                    fill="rgba(240, 214, 157, 0.22)"
                    r="12"
                  />
                )}
                <circle
                  cx={hole.x}
                  cy={hole.y}
                  fill="#17120e"
                  r="7.5"
                  stroke={hole.target ? '#f0d69d' : '#c39a5d'}
                  strokeWidth={hole.target ? '1.8' : '1.2'}
                />
              </g>
            ))}

            {/* Layer 0: Back curved lens & deep walnut braces */}
            <path
              d="M 76 46 Q 140 16 204 46 Q 140 76 76 46 Z"
              fill="#235c87"
              stroke="rgba(230, 200, 150, 0.34)"
              strokeWidth="1"
            />
            <path
              d="M 74 110 Q 140 140 206 110 Q 140 80 74 110 Z"
              fill="#6f472e"
              stroke="rgba(230, 200, 150, 0.3)"
              strokeWidth="1"
            />

            {/* Layer 1: Diagonal interwoven slats */}
            <g transform="translate(140 78) rotate(28.5)">
              <rect
                fill="#348060"
                height="20"
                rx="6"
                stroke="rgba(230, 200, 150, 0.38)"
                strokeWidth="1"
                width="148"
                x="-74"
                y="-10"
              />
            </g>
            <g transform="translate(140 78) rotate(-28.5)">
              <rect
                fill="#9a6037"
                height="20"
                rx="6"
                stroke="rgba(230, 200, 150, 0.38)"
                strokeWidth="1"
                width="148"
                x="-74"
                y="-10"
              />
            </g>

            {/* Layer 2: Upper locking beams */}
            <rect
              fill="#bd8852"
              height="18"
              rx="6"
              stroke="rgba(242, 217, 168, 0.45)"
              strokeWidth="1"
              width="124"
              x="78"
              y="37"
            />
            <rect
              fill="#d89a2e"
              height="18"
              rx="6"
              stroke="rgba(245, 224, 178, 0.48)"
              strokeWidth="1"
              width="156"
              x="62"
              y="101"
            />

            {/* Motion cue from selected center screw to open top hole */}
            <path
              className="splash-cue-path"
              d="M 140 66 Q 152 45 143 31"
              fill="none"
              stroke="#ffe39e"
              strokeDasharray="3 3"
              strokeLinecap="round"
              strokeWidth="1.5"
            />

            {/* Brass grommets & screws */}
            {PREVIEW_SCREWS.map((screw) => (
              <g key={`${screw.x}-${screw.y}`}>
                <circle
                  cx={screw.x}
                  cy={screw.y}
                  fill="#17120e"
                  r="9.5"
                  stroke="#d4a557"
                  strokeWidth="2.2"
                />
                {screw.selected && (
                  <circle
                    className="splash-selected-ring"
                    cx={screw.x}
                    cy={screw.y}
                    fill="none"
                    r="12"
                    stroke="#ffe39e"
                    strokeWidth="1.6"
                  />
                )}
                <circle
                  cx={screw.x}
                  cy={screw.y}
                  fill="url(#lh-brass)"
                  r="6"
                />
                <path
                  d={`M ${screw.x - 2.6} ${screw.y} H ${screw.x + 2.6} M ${screw.x} ${screw.y - 2.6} V ${screw.y + 2.6}`}
                  stroke="#4b3022"
                  strokeLinecap="round"
                  strokeWidth="1.4"
                />
              </g>
            ))}
          </svg>
          <div aria-hidden="true" className="canvas-stamp">
            <span>LH</span>
            <small>NO. {todayUtc.replaceAll('-', '')}</small>
          </div>
        </section>

        <div className="splash-cta-block">
          <button
            className="splash-button"
            onClick={(event) => requestExpandedMode(event.nativeEvent, 'game')}
            type="button"
          >
            ENTER THE GAME
            <span aria-hidden="true">→</span>
          </button>
          <p className="splash-copy">
            {context.username ? `${context.username} — ` : ''}
            Move a screw to an open hole. Free every plank.
          </p>
        </div>

        <ul aria-label="Available daily puzzle tiers" className="splash-tiers">
          {DIFFICULTY_TIERS.map((tier) => (
            <li className="splash-tier-pill" key={tier.label}>
              <strong>{tier.label}</strong>
              <span>{tier.pattern}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
};

const root = document.getElementById('root');
if (!root) throw new Error('Splash root element is missing.');

createRoot(root).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
