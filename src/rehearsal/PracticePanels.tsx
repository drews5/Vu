import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Download, Link2, Pencil, Trash2, X } from 'lucide-react';
import { fileUrl, formatPartLabel, formatTime, type MusicFile } from './catalog';
import type { PracticeBookmark } from './targets';
import './listening.css';

const panes = ['Playback', 'Mixer', 'Score', 'Markers'] as const;
export type PracticePane = typeof panes[number];

export function PracticePanel({ pane, choose, close, children, withScore, withAudio }: {
  pane: PracticePane;
  choose: (pane: PracticePane) => void;
  close: () => void;
  children: ReactNode;
  withScore: boolean;
  withAudio: boolean;
}) {
  const nav = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    const stage = element?.closest('.vu-song');
    const player = element?.closest('.vu-transport');
    if (!element || !stage || !player) return;
    // Keep the menu above the player, including active loops or warnings.
    const fit = () => {
      const space = player.getBoundingClientRect().top - stage.getBoundingClientRect().top - 16;
      element.style.setProperty('--listen-height', Math.max(120, Math.floor(space)) + 'px');
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    observer.observe(player);
    nav.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={panel} className="listen-menu" role="dialog" aria-label="Practice settings">
      <div className="listen-nav" role="group" ref={nav} aria-label="Settings sections">
        {panes.map(title => (title !== 'Score' || withScore) && (title !== 'Mixer' || withAudio) && (
          <button key={title} type="button" aria-pressed={title === pane} onClick={() => choose(title)}>
            {title}
          </button>
        ))}
        <button type="button" aria-label="Close settings" onClick={close}><X /></button>
      </div>
      <div className="listen-body" key={pane}>{children}</div>
    </div>
  );
}

export type PageMode = 1 | 2 | 'legacy';
export function PageOptions({ mode, change, hasLegacy }: {
  mode: PageMode; change: (value: PageMode) => void; hasLegacy: boolean;
}) {
  return <div className="listen-section-block">
    <span>Systems per page</span>
    <div className="listen-choices" role="group" aria-label="Systems per page">
      {([1, 2] as const).map(value => (
        <button key={value} type="button" aria-pressed={mode === value} onClick={() => change(value)}>
          {value} {value === 1 ? 'system' : 'systems'}
        </button>
      ))}
    </div>
    {hasLegacy && <button type="button" aria-pressed={mode === 'legacy'} onClick={() => change('legacy')}>
      View earlier annotations
    </button>}
    <p>Drawings stay with their page layout</p>
  </div>;
}

export function BookmarkEditor({ bookmarks, jump, edit, remove, toTrack }: {
  bookmarks: PracticeBookmark[];
  jump: (mark: PracticeBookmark) => void;
  edit: (mark: PracticeBookmark, note: string) => void;
  remove: (seconds: number) => void;
  toTrack: (seconds: number) => number;
}) {
  const [editing, setEditing] = useState<number>();
  const [confirm, setConfirm] = useState<number>();
  if (!bookmarks.length) return <p>No bookmarks yet</p>;
  return (
    <div className="listen-marks">
      {bookmarks.map(mark => {
        const label = mark.measure ? 'm. ' + mark.measure : formatTime(toTrack(mark.time));
        if (editing === mark.time) return (
          <form key={mark.time} onSubmit={event => {
            event.preventDefault();
            edit(mark, String(new FormData(event.currentTarget).get('note') ?? '').trim());
            setEditing(undefined);
          }}>
            <input name="note" type="text" placeholder="Add a practice note" autoFocus maxLength={240}
              aria-label={'Note for ' + label} defaultValue={mark.note} onKeyDown={event => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                event.stopPropagation();
                setEditing(undefined);
              }} />
            <button type="submit" aria-label="Save note"><Check size={18} /></button>
            <button type="button" aria-label="Cancel edit" onClick={() => setEditing(undefined)}><X size={18} /></button>
          </form>
        );
        if (confirm === mark.time) return (
          <div key={mark.time}>
            <span>Remove {label}?</span>
            <button type="button" onClick={() => { remove(mark.time); setConfirm(undefined); }}>Remove</button>
            <button type="button" onClick={() => setConfirm(undefined)}>Keep</button>
          </div>
        );
        return (
          <div key={mark.time}>
            <button type="button" onClick={() => jump(mark)}>
              <strong>{label}</strong>
              <span>{mark.note || mark.section || mark.label}</span>
            </button>
            <button type="button" aria-label={'Edit bookmark ' + label} onClick={() => setEditing(mark.time)}>
              <Pencil size={18} />
            </button>
            <button type="button" aria-label={'Remove bookmark ' + label} onClick={() => setConfirm(mark.time)}>
              <Trash2 size={18} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function PracticeLink({ songId, measure, scoreTime, loop }: {
  songId: string; measure?: number; scoreTime: number; loop: [number, number] | null;
}) {
  const [result, setResult] = useState<{ copied: string } | { manual: string }>();
  const position = loop ? 'loop m. ' + loop[0] + '–' + loop[1] : measure ? 'm. ' + measure : formatTime(scoreTime);
  async function copy() {
    // Build a clean practice route, never a copy of the current search or
    // session. The recipient still signs in and uses their own preferred part.
    const link = new URL('/rehearsal', window.location.origin);
    link.searchParams.set('song', songId);
    if (loop || measure) link.searchParams.set('m', String(loop?.[0] ?? measure));
    else link.searchParams.set('t', String(Math.round(scoreTime * 100) / 100));
    if (loop) {
      link.searchParams.set('end', String(loop[1]));
      link.searchParams.set('loop', '1');
    }
    try {
      await navigator.clipboard.writeText(link.href);
      setResult({ copied: position });
    } catch {
      setResult({ manual: link.href });
    }
  }
  return <div className="listen-section-block listen-share">
    <button type="button" onClick={() => void copy()}><Link2 size={18} /> Copy link to {position}</button>
    {result && ('copied' in result
      ? <p role="status">Link copied for {result.copied}</p>
      : <input type="text" readOnly autoFocus aria-label="Practice link to copy" value={result.manual}
          onFocus={event => event.currentTarget.select()} onClick={event => event.currentTarget.select()} />)}
  </div>;
}

export function SongFiles({ files, close }: { files: MusicFile[]; close: () => void }) {
  return (
    <div className="vu-files vu-popover" role="dialog" aria-label="Download files">
      <div className="vu-popup-head">
        <strong>Downloads</strong>
        <button type="button" aria-label="Close downloads" onClick={close}><X size={18} /></button>
      </div>
      {(['score', 'audio', 'source'] as const).map(kind => {
        const matches = files.filter(file => file.kind === kind);
        if (!matches.length) return null;
        return <div className="vu-file-group" key={kind}>
          <span>{kind === 'audio' ? 'Recordings' : kind === 'score' ? 'Sheet music' : 'Source'}</span>
          {matches.map(file => (
            <a key={file.key} href={fileUrl(file.key)} target="_blank" rel="noreferrer" download={file.name}>
              <span>{kind === 'source' ? file.name : formatPartLabel(file.label)}{file.tempo < 1 ? ' · slow' : ''}</span>
              <Download size={18} aria-hidden="true" />
            </a>
          ))}
        </div>;
      })}
    </div>
  );
}
