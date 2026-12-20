import type { NativeMeasurePositions } from './museScorePdf';

export function systemRows(positions: NativeMeasurePositions) {
  const rows: NativeMeasurePositions['elements'][] = [];
  for (const bar of positions.elements) {
    if (bar.geometryAvailable === false) continue;
    const previous = rows.at(-1)?.[0];
    if (!previous || bar.page !== previous.page || Math.abs(bar.y - previous.y) > 2) rows.push([]);
    rows.at(-1)!.push(bar);
  }
  return rows;
}

// Verify the engine's observed pagination and geometry, not just its input
// settings. A single forced page turn, spill or split row offsets all cues.
export function pairedSystems(positions: NativeMeasurePositions, original: NativeMeasurePositions) {
  const { width, height } = positions.pageSize;
  const rows = systemRows(positions);
  const source = systemRows(original);
  if (!rows.length || rows.length !== source.length || !(width > 0 && height > 0)
    || Math.abs(height - original.pageSize.height) > 2 || Math.abs(width - original.pageSize.width) > 2) return false;
  return rows.every((row, i) => {
    const first = row[0];
    if (first.page !== Math.floor(i / 2) || first.y < 0 || !(first.sy > 0)
      || first.y + first.sy > height || row.length !== source[i].length) return false;
    const previous = rows[i - 1]?.[0];
    if (previous && previous.page === first.page && previous.y + previous.sy >= first.y) return false;
    return row.every((bar, j) => bar.id === source[i][j].id && bar.sx > 0 && bar.x >= 0
      && bar.x + bar.sx <= width + 1 && (!j || bar.x > row[j - 1].x));
  });
}

// MuseScore stores page dimensions in inches and spatium (the distance
// between adjacent staff lines) in mm. Keep the paper, title, lyrics,
// dynamics, rehearsal marks and native collision / spacing rules intact.
export function compactStyle(style: Element, staffCount: number, alreadyPaired: boolean) {
  if (alreadyPaired) return;
  function node(name: string) {
    return style.querySelector(':scope > ' + name) ??
      (name === 'spatium' ? style.querySelector(':scope > Spatium') : null);
  }
  function read(name: string, fallback: number) {
    const n = Number(node(name)?.textContent);
    return n > 0 && Number.isFinite(n) ? n : fallback;
  }
  function set(name: string, value: number) {
    const tag = node(name) ?? style.appendChild(style.ownerDocument.createElement(name));
    tag.textContent = String(Math.round(value * 10000) / 10000);
  }
  const height = read('pageHeight', 297 / 25.4);
  const space = read('spatium', 1.75);
  const margin = 0.24;
  for (const side of ['Even', 'Odd']) {
    for (const edge of ['Top', 'Bottom']) {
      const key = 'page' + side + edge + 'Margin';
      set(key, Math.min(read(key, margin), margin));
    }
  }
  // Estimate both systems in staff spaces, reserving space for the first
  // page title, inter-system gap and margins. Fine-tune using the actual
  // engraved positions since lyrics and dynamics can require more room.
  const system = 4 + Math.max(0, staffCount - 1) * 11.5;
  set('spatium', Math.min(space, (height - margin * 2) * 25.4 / (system * 2 + 32)));
  set('enableVerticalSpread', 1);
  for (const [name, limit] of Object.entries({
    staffUpperBorder: 4, staffLowerBorder: 4, frameSystemDistance: 4, systemFrameDistance: 4,
    staffDistance: 5, akkoladeDistance: 5, minStaffSpread: 3.5,
    minSystemDistance: 7, minSystemSpread: 7, maxSystemSpread: 18,
  })) set(name, Math.min(read(name, limit), limit));
}

// Staff directions anchored to the last note can run off the paper. Reflow
// long directions inside their formatting tags and give late, unpositioned
// cues a small left offset, in staff spaces. The source file stays unmodified.
export function fitEdgeDirections(score: Element, ends: number[], preserveStaffs: boolean) {
  function moveLeft(cue: Element, spaces: number) {
    const offset = cue.ownerDocument.createElement('offset');
    offset.setAttribute('x', String(-spaces));
    offset.setAttribute('y', '0');
    cue.insertBefore(offset, cue.querySelector('text'));
  }
  for (const [index, staff] of score.querySelectorAll(':scope > Staff').entries()) {
    const bars = staff.querySelectorAll(':scope > Measure');
    for (const [i, end] of ends.entries()) {
      const bar = bars[end];
      if (!bar) continue;
      const cues = [...bar.querySelectorAll('voice > StaffText, voice > SystemText')];
      if (end - 1 > (ends[i - 1] ?? -1)) {
        cues.push(...bars[end - 1].querySelectorAll('voice > SystemText'));
      }
      for (const cue of cues) {
        let text: Element | null = cue.querySelector('text');
        while (text?.children.length === 1 && text.childNodes.length === 1) text = text.firstElementChild;
        if (!text || [...text.children].some(el => el.tagName !== 'br')) continue;
        const value = [...text.childNodes].map(el => el.nodeName === 'br' ? '\n' : el.textContent).join('').trim();
        const originalLines = value.split('\n');
        if (originalLines.some(line => line.length > 36)) {
          // Existing one-system notes are anchored to the old staff heights.
          // A short direction over the penultimate bar can use the margin
          // to its left without adding a line to the system header.
          const placed = cue.querySelector('offset');
          if (preserveStaffs && !placed && cue.tagName === 'SystemText' &&
            value.length <= 56 && end > 0 && bars[end - 1].contains(cue)) {
            moveLeft(cue, 10);
            continue;
          }
          const lines = [''];
          for (const word of value.split(/\s+/)) {
            const last = lines.length - 1;
            if (lines[last] && lines[last].length + word.length >= 28) lines.push(word);
            else lines[last] += (lines[last] ? ' ' : '') + word;
          }
          // Wrap a hand-positioned top-staff direction upward into the
          // one-system page's free header instead of shifting the music.
          const extra = lines.length - originalLines.length;
          const y = Number(placed?.getAttribute('y'));
          if (preserveStaffs && !index && placed && y <= -4 && y >= -6 && extra > 0 && extra <= 3 &&
            !cue.querySelector('autoplace') && cue.tagName === 'StaffText') {
            const flag = cue.ownerDocument.createElement('autoplace');
            flag.textContent = '0';
            cue.insertBefore(flag, placed);
            placed.setAttribute('y', String(y - 2.4 * extra));
          }
          text.replaceChildren(...lines.flatMap((line, i) =>
            i ? [cue.ownerDocument.createElement('br'), line] : [line]));
        } else if (cue.tagName === 'StaffText' && value.length > 8 && !cue.querySelector('offset')) {
          const beats = [...cue.parentElement!.querySelectorAll(':scope > Chord, :scope > Rest')];
          if (beats.length < 2 || cue.compareDocumentPosition(beats.at(-2)!) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
          moveLeft(cue, 3.5);
        }
      }
    }
  }
}
