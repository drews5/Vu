import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpenText, LocateFixed, Repeat2, Search, X } from 'lucide-react';
import { getLoopRange, type Chart } from './chart';
import type { LyricSection } from './lyrics';

export function PracticeGuide({
  chart, sections, measure, seek, setLoop, train, back, onScrollChange,
}: {
  back?: () => void;
  chart: Chart;
  sections: LyricSection[];
  train?: (first: number, last: number) => void;
  measure: number;
  seek: (time: number) => void;
  setLoop: (start: number, end: number) => void;
  onScrollChange?: (scrolled: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const [auto, setAuto] = useState(true);
  const [large, setLarge] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);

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

  const matches = search ? filteredSections.reduce((sum, section) => sum + section.lines.length, 0) : 0;

  // Filtering can shorten the list enough to change header visibility.
  // Return to the first match without resizing the viewport on each scroll.
  useEffect(() => {
    if (search) scrollArea.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [search]);

  function jumpToLine(start: number) {
    setQuery('');
    setAuto(true);
    seek(start);
  }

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
  }, [measure, auto, search, large]);

  return (
    <div className="vu-lyrics-view" data-large={large}>
      <div className="vu-lyrics-bar">
        {back && <button type="button" className="vu-lyrics-back" onClick={back}><ArrowLeft size={18} aria-hidden="true" />Score</button>}
        <label className="vu-lyrics-search">
          <Search size={15} />
          <input type="search" aria-label="Search lyrics" placeholder="Find a lyric…"
            value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || !search || event.nativeEvent.isComposing) return;
              const first = filteredSections[0]?.lines[0];
              if (first) jumpToLine(first.startTime);
            }} />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </label>
        <button type="button" className="vu-lyrics-size" aria-label="Large lyrics"
          title="Large lyrics" aria-pressed={large} onClick={() => setLarge(!large)}>Aa</button>
        {!auto && (
          <button type="button" className="vu-outline vu-lyrics-follow" onClick={() => setAuto(true)}>
            <LocateFixed size={14} /> Follow
          </button>
        )}
      </div>

      <div className="vu-lyrics-scroll" ref={scrollArea}
        onScroll={event => {
          if (!search) onScrollChange?.(event.currentTarget.scrollTop > 12);
        }}
        onWheel={() => setAuto(false)}
        onTouchMove={() => setAuto(false)}>
        <div className="vu-lyrics-sheet">
          {matches > 0 && <p className="vu-lyric-matches" role="status">
            {matches} matching {matches === 1 ? 'line' : 'lines'}
          </p>}
          {filteredSections.map((section, idx) => {
            // A break without lyrics still ends the preceding section.
            const nextSection = chart.sections.find(([num]) => num > section.startMeasure);
            const endMeasure = (nextSection?.[0] ?? totalMeasures + 1) - 1;
            return (
              <section className="vu-lyrics-section" key={section.startMeasure + ':' + idx}>
                <header>
                  <h3>{section.name}</h3>
                  <button type="button" className="vu-lyrics-loop"
                    title={`Loop ${section.name}`}
                    aria-label={`Loop ${section.name}`}
                    onClick={() => {
                      setQuery('');
                      setAuto(true);
                      setLoop(...getLoopRange(chart, section.startMeasure, endMeasure));
                    }}>
                    <Repeat2 size={14} />
                    <span>Loop</span>
                  </button>
                </header>
                <div className="vu-lyrics-lines">
                  {section.lines.map(line => {
                    const isActive = measure >= line.startMeasure && measure <= line.endMeasure;
                    return (
                      <div key={line.id} className="vu-lyric-row">
                        <button type="button"
                          ref={isActive ? activeLineRef : undefined}
                          className="vu-lyrics-line"
                          aria-current={isActive ? 'true' : undefined}
                          onClick={() => jumpToLine(line.startTime)}>
                          <small aria-hidden="true">{line.startMeasure}</small>
                          <span>{line.text}</span>
                        </button>
                        {train && <button type="button" className="vu-lyric-train"
                          aria-label={'Practice line at measure ' + line.startMeasure}
                          title="Practice this line" aria-haspopup="dialog" onClick={() => {
                            setQuery('');
                            setAuto(true);
                            train(line.startMeasure, line.endMeasure);
                          }}>
                          <Repeat2 size={16} aria-hidden="true" />
                        </button>}
                      </div>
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
