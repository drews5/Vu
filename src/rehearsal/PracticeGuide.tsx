import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpenText, LocateFixed, Repeat2, Search, X } from 'lucide-react';
import { getLoopRange, type Chart } from './chart';
import { buildSongLyrics } from './lyrics';

export function PracticeGuide({
  chart, measure, seek, setLoop, onScrollChange,
}: {
  chart: Chart;
  measure: number;
  seek: (time: number) => void;
  setLoop: (start: number, end: number) => void;
  onScrollChange?: (scrolled: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [auto, setAuto] = useState(true);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => buildSongLyrics(chart), [chart]);
  const totalMeasures = chart.times.length - 1;
  const search = query.trim().toLocaleLowerCase();

  const filteredSections = useMemo(() => {
    if (!search) return sections;
    return sections
      .map(section => ({
        ...section,
        lines: section.lines.filter(line =>
          line.text.toLocaleLowerCase().includes(search) ||
          section.name.toLocaleLowerCase().includes(search),
        ),
      }))
      .filter(section => section.lines.length > 0);
  }, [sections, search]);

  useEffect(() => {
    if (!auto || !activeLineRef.current || !scrollArea.current || search) return;
    const row = activeLineRef.current.getBoundingClientRect();
    const parent = scrollArea.current.getBoundingClientRect();
    if (row.top < parent.top + 32 || row.bottom > parent.bottom - 32) {
      scrollArea.current.scrollBy({
        top: row.top - parent.top - parent.height * 0.34,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    }
  }, [measure, auto, search]);

  return (
    <div className="vu-lyrics-view">
      <div className="vu-lyrics-bar">
        <label className="vu-lyrics-search">
          <Search size={15} />
          <input type="search" aria-label="Search lyrics" placeholder="Find a lyric…"
            value={query} onChange={event => setQuery(event.target.value)} />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        {!auto && (
          <button type="button" className="vu-outline vu-lyrics-follow" onClick={() => setAuto(true)}>
            <LocateFixed size={14} /> Follow
          </button>
        )}
      </div>

      <div className="vu-lyrics-scroll" ref={scrollArea}
        onScroll={event => onScrollChange?.(event.currentTarget.scrollTop > 12)}
        onWheel={() => setAuto(false)}
        onTouchMove={() => setAuto(false)}>
        <div className="vu-lyrics-sheet">
          {filteredSections.map((section, idx) => {
            const nextSection = sections.find(s => s.startMeasure > section.startMeasure);
            const endMeasure = (nextSection?.startMeasure ?? totalMeasures + 1) - 1;
            return (
              <section className="vu-lyrics-section" key={section.startMeasure + ':' + idx}>
                <header>
                  <h3>{section.name}</h3>
                  <button type="button" className="vu-lyrics-loop"
                    title={`Loop ${section.name}`}
                    aria-label={`Loop ${section.name}`}
                    onClick={() => setLoop(...getLoopRange(chart, section.startMeasure, endMeasure))}>
                    <Repeat2 size={14} />
                    <span>Loop</span>
                  </button>
                </header>
                <div className="vu-lyrics-lines">
                  {section.lines.map(line => {
                    const isActive = measure >= line.startMeasure && measure <= line.endMeasure;
                    return (
                      <button key={line.id} type="button"
                        ref={isActive ? activeLineRef : undefined}
                        className="vu-lyrics-line"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => { setAuto(true); seek(line.startTime); }}>
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!filteredSections.length && (
            <p className="vu-guide-empty">
              <BookOpenText size={18} />
              {search ? 'No lyrics match your search.' : 'No soloist lyrics found for this song.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
