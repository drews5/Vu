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
  return (
    <div className="listen-recording">
      <section className="listen-audio" aria-label="Audio practice">
        <header>
          <h2>Audio practice</h2>
          <span>{part} · {Math.round(rate * 100)}%</span>
        </header>
        <div className="listen-position">
          <button type="button" aria-label="Rewind 5 seconds" disabled={!duration || time <= 0} onClick={() => seek(time - 5)}>
            <RotateCcw size={18} /> −5s
          </button>
          <div className="listen-time">
            <strong>{formatTime(time)}</strong>
            {duration > 0 && <span>of {formatTime(duration)}</span>}
          </div>
          <button type="button" aria-label="Skip ahead 5 seconds" disabled={!duration || time >= duration} onClick={() => seek(time + 5)}>
            <RotateCw size={18} /> +5s
          </button>
        </div>
        <div className="listen-record-actions">
          <button type="button" onClick={flag} disabled={!canFlag}>
            <Bookmark size={18} />{canFlag || !duration ? 'Bookmark' : 'Saved'}
          </button>
          <button type="button" disabled={!canTrain} onClick={train} aria-haspopup="dialog">
            <Repeat2 size={18} />Loop from here
          </button>
        </div>
        {cues.length > 0 && (
          <div className="listen-cues">
            <h3>Bookmarks</h3>
            <BookmarkEditor bookmarks={cues} toTrack={toTrack} edit={edit} remove={remove}
              jump={cue => seek(toTrack(cue.time))} />
          </div>
        )}
      </section>
    </div>
  );
}
