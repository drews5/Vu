import './room-opening.css';

// Reserve the same white toolbar, paper and transport while checking access.
// The indicator appears only if the request takes longer than a brief pause.
export function RoomOpening({ stage = false }: { stage?: boolean }) {
  return <div className="vu-opening" data-stage={stage} role="status" aria-label="Opening practice">
    {!stage && <div className="vu-opening-top" aria-hidden="true">Practice</div>}
    <div className="vu-opening-paper" aria-hidden="true"><span>Opening…</span></div>
    <div className="vu-opening-bottom" aria-hidden="true" />
  </div>;
}
