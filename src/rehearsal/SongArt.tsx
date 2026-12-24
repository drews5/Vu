import { songArt } from './songColors';
import './song-art.css';

// Each song keeps one color and pattern everywhere it appears, so members can
// find it by eye.
// Patterns stay in the top half, clear of the title.
function Pattern({ seed, kind }: { seed: number; kind: number }) {
  if (kind === 0) return <g fill="none" stroke="currentColor" strokeWidth="7">
    {[14, 28, 42].map(r => <circle key={r} cx="100" cy="0" r={r} />)}
  </g>;
  if (kind === 1) return <g fill="currentColor">
    {Array.from({ length: 9 }, (_, i) => {
      const height = 10 + (seed >>> (i * 3) & 7) * 5;
      return <rect key={i} x={9 + i * 9.5} y={30 - height / 2} width="5" height={height} rx="2.5" />;
    })}
  </g>;
  if (kind === 2) return <g><circle cx="74" cy="26" r="19" fill="currentColor" />
    <circle cx="48" cy="26" r="16" fill="none" stroke="currentColor" strokeWidth="6" /></g>;
  if (kind === 3) return <g stroke="currentColor" strokeWidth="8">
    {[0, 1, 2, 3].map(i => <path key={i} d={'M' + (44 + i * 18) + ' -6 l-40 58'} />)}
  </g>;
  if (kind === 4) return <g fill="currentColor">
    {Array.from({ length: 12 }, (_, i) => <circle key={i} cx={38 + (i % 4) * 16} cy={13 + Math.floor(i / 4) * 16}
      r={seed >>> i & 1 ? 5.5 : 2.5} />)}
  </g>;
  return <g fill="none" stroke="currentColor" strokeWidth="3">
    {[0, 1, 2, 3, 4].map(i => <path key={i} d={'M-4 ' + (18 + i * 7) + ' C 26 ' + (i * 7 - 4) + ' 56 ' + (50 + i * 7) + ' 104 ' + (4 + i * 7)} />)}
  </g>;
}

/** Small art is decorative and shows an initial. A cover carries the title. */
export function SongArt({ title, cover = false }: { title: string; cover?: boolean }) {
  const { seed, colors, pattern } = songArt(title);
  return <span className="song-art" data-cover={cover || undefined} data-long={title.length > 20 || undefined} aria-hidden={cover ? undefined : true}
    style={{ background: colors.paper, color: colors.shape }}>
    <svg viewBox="0 0 100 100" aria-hidden="true"><Pattern seed={seed} kind={pattern} /></svg>
    <b style={{ color: colors.ink }}>{cover ? title : title.replace(/^(?:the|a|an)\s+/i, '').charAt(0)}</b>
  </span>;
}
