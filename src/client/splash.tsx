import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

export const Splash = () => {
  return (
    <main className="splash-shell">
      <div className="splash-medallion">⌁</div>
      <p className="eyebrow">A DAILY JOINERY PUZZLE</p>
      <h1>LAST HOOK</h1>
      <p className="splash-copy">
        {context.username ? `Good to see you, ${context.username}. ` : ''}
        Lift the brass pins. Release every inlaid plate. Leave no piece hanging.
      </p>
      <div aria-hidden="true" className="splash-mosaic">
        <i /><i /><i /><i /><i /><i /><i /><i /><i />
      </div>
      <div className="splash-difficulties"><span>STRAIGHT FRAME</span><b>·</b><span>WOVEN TRUSS</span><b>·</b><span>HARD MANDALA</span></div>
      <div className="splash-start">
        <button
          className="splash-button"
          onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
          type="button"
        >
          Enter the workshop <span>→</span>
        </button>
      </div>
      <p className="splash-footnote">TODAY’S PATTERN IS THE SAME FOR EVERY CRAFTSPERSON</p>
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
