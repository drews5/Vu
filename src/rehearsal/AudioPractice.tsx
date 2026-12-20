import { Bookmark, Repeat2, RotateCcw, RotateCw } from 'lucide-react';
import { formatTime } from './catalog';
import { BookmarkEditor } from './PracticePanels';
import type { PracticeBookmark } from './targets';

type Props = {
  time: number;
  duration: number;
  part: string;
  rate: number;
  cues: PracticeBookmark[];
  canFlag: boolean;
  canTrain: boolean;
  seek: (seconds: number) => void;
  train: () => void;
  flag: () => void;
  edit: (cue: PracticeBookmark, note: string) => void;
  remove: (seconds: number) => void;
  toTrack: (seconds: number) => number;
};

export function AudioPractice({ time, duration, part, rate, cues, canFlag, canTrain,
  seek, train, flag, edit, remove, toTrack }: Props) {
  const progress = duration ? Math.max(0, Math.min(1, time / duration)) : 0;
  return (
    <div className="vu-audio-stage">
      <section className="vu-audio-practice" aria-label="Audio practice">
        <header>
          <h2>Audio practice</h2>
          <span>{part} · {Math.round(rate * 100)}%</span>
        </header>
        <div className="vu-audio-position">
          <button type="button" aria-label="Rewind 5 seconds" disabled={!duration || time <= 0} onClick={() => seek(time - 5)}>
            <RotateCcw size={21} /> −5s
          </button>
          <div className="vu-audio-clock">
            <svg viewBox="0 0 100 100" aria-hidden="true" fill="none">
              <circle cx="50" cy="50" r="46" stroke="#dce8f6" strokeWidth="5" />
              <circle cx="50" cy="50" r="46" stroke="currentColor" strokeWidth="5" pathLength="100"
                strokeLinecap="round" strokeDasharray="100 100" strokeDashoffset={100 - progress * 100} transform="rotate(-90 50 50)" />
            </svg>
            <strong>{formatTime(time)}</strong>
            {duration > 0 && <span>of {formatTime(duration)}</span>}
          </div>
          <button type="button" aria-label="Skip ahead 5 seconds" disabled={!duration || time >= duration} onClick={() => seek(time + 5)}>
            <RotateCw size={21} /> +5s
          </button>
        </div>
        <div className="vu-audio-actions">
          <button type="button" onClick={flag} disabled={!canFlag}>
            <Bookmark size={15} />{canFlag || !duration ? 'Flag here' : 'Flagged'}
          </button>
          <button type="button" disabled={!canTrain} onClick={train} aria-haspopup="dialog">
            <Repeat2 size={17} />Loop from here
          </button>
        </div>
        {!cues.length && <p>Flag a tricky entrance, then add a note to find it next time.</p>}
        {cues.length > 0 && (
          <div className="vu-audio-cues">
            <h3>Bookmarks</h3>
            <BookmarkEditor bookmarks={cues} toTrack={toTrack} edit={edit} remove={remove}
              jump={cue => seek(toTrack(cue.time))} />
          </div>
        )}
      </section>
    </div>
  );
}
