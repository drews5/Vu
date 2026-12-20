import './room-opening.css';

// Keep the same header and score area all the way from route selection to
// first paint. No member information is needed before the session is checked.
export function RoomOpening({ stage = false }: { stage?: boolean }) {
  return <div className="vu-opening" data-stage={stage} role="status" aria-label="Opening practice">
    {!stage && <div className="vu-opening-top" aria-hidden="true">
      <img src="/favicon.png" alt="" width="28" height="28" /> Practice
    </div>}
    <div className="vu-opening-paper" aria-hidden="true">
      <div className="vu-equalizer"><span /><span /><span /><span /><span /></div>
    </div>
    <div className="vu-opening-bottom" aria-hidden="true" />
  </div>;
}
