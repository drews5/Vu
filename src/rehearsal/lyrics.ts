import type { Chart } from './chart';

export type LyricLine = {
  id: string;
  text: string;
  startMeasure: number;
  endMeasure: number;
  startTime: number;
  endTime: number;
};

export type LyricSection = {
  startMeasure: number;
  name: string;
  lines: LyricLine[];
};

const VOCABLE = /^(?:o+h*w*|a+h+|m+h*m*|h+m+|d[ma]+(?:\s+d[ma]+)*|sh+|la+|ba+|da+|oo+|uh+|mm+|hm+|wah+|eh+|ey+|oh+|ah+)(?:\s+(?:o+h*w*|a+h+|m+h*m*|h+m+|d[ma]+|sh+|la+|ba+|da+|oo+|uh+|mm+|hm+|wah+|eh+|ey+|oh+|ah+))*$/i;

const syllableFixes: [RegExp, string][] = [
  [/\blo\s+o+\s*ve\b/gi, 'love'],
  [/\bye\s*a+\s*h\b/gi, 'yeah'],
  [/\byea\s+ah\b/gi, 'yeah'],
  [/\bo\s+nly\b/gi, 'only'],
  [/\bon\s+ly\b/gi, 'only'],
  [/\bwith\s+out\b/gi, 'without'],
  [/\bre\s+gret\b/gi, 'regret'],
  [/\be\s+nough\b/gi, 'enough'],
  [/\bbe\s+come\b/gi, 'become'],
  [/\bto\s+day\b/gi, 'today'],
  [/\bto\s+night\b/gi, 'tonight'],
  [/\bre\s+mem\s*ber\b/gi, 'remember'],
  [/\bsome\s+thing\b/gi, 'something'],
  [/\bplea\s+sant\b/gi, 'pleasant'],
  [/\ba\s+bout\b/gi, 'about'],
  [/\be\s+mo\s*tions\b/gi, 'emotions'],
  [/\be\s+cho\b/gi, 'echo'],
  [/\bcra\s+zy\b/gi, 'crazy'],
  [/\bpos\s+si\s*bly\b/gi, 'possibly'],
  [/\bpro\s+ba\s*bly\b/gi, 'probably'],
  [/\bha\s+ving\b/gi, 'having'],
  [/\bad\s+vice\b/gi, 'advice'],
  [/\bhe\s+roes\b/gi, 'heroes'],
  [/\blit\s+tle\b/gi, 'little'],
  [/\bev\s+er\b/gi, 'ever'],
  [/\bti\s+dal\b/gi, 'tidal'],
  [/\bques\s+tion\b/gi, 'question'],
  [/\bun\s+der\s*stand\b/gi, 'understand'],
  [/\bfee\s+lings\b/gi, 'feelings'],
  [/\bfeel\s+ings\b/gi, 'feelings'],
  [/\bcap\s+a\s*ble\b/gi, 'capable'],
  [/\bbeau\s+ti\s*fied\b/gi, 'beautified'],
  [/\blov\s+in\b/gi, 'lovin'],
  [/\bmag\s+ic\b/gi, 'magic'],
  [/\bdi\s+vin\b/gi, 'divin'],
  [/\bcom\s+ing\b/gi, 'coming'],
  [/\bal\s+rig\s*ht\b/gi, 'alright'],
  [/\bmo\s+ney\b/gi, 'money'],
  [/\bma\s+ma\b/gi, 'mama'],
  [/\bma\s+king\b/gi, 'making'],
  [/\bme\s+et\b/gi, 'meet'],
  [/\bmo\s+na\b/gi, 'mona'],
  [/\bli\s+sa\b/gi, 'lisa'],
  [/\btwen\s+ty\b/gi, 'twenty'],
  [/\bfig\s+ured\b/gi, 'figured'],
  [/\be\s+quated\b/gi, 'equated'],
  [/\bdrea\s+mers\b/gi, 'dreamers'],
  [/\bsel\s+fish\b/gi, 'selfish'],
  [/\bev\s+ery\s*thing\b/gi, 'everything'],
  [/\bun\s+der\s*neath\b/gi, 'underneath'],
  [/\bcar\s+ol\s*ers\b/gi, 'carolers'],
  [/\bcom\s+ple\s+tely\b/gi, 'completely'],
  [/\bfal\s+lin\b/gi, 'fallin'],
  [/\bfall\s+in\b/gi, 'fallin'],
  [/\bloo\s+kin\b/gi, 'lookin'],
  [/\bob\s+vi\s+ous\s+ly\b/gi, 'obviously'],
  [/\bbe\s+gin\s*nin\b/gi, 'beginnin'],
  [/\bsome\s+thin\b/gi, 'somethin'],
  [/\bex\s+pect\b/gi, 'expect'],
  [/\bgon\s+na\b/gi, 'gonna'],
  [/\bbe\s+lieve\b/gi, 'believe'],
  [/\bwan\s+na\b/gi, 'wanna'],
  [/\bgro\s+u\s+nd\b/gi, 'ground'],
  [/\bho\s+ld\b/gi, 'hold'],
];

function preserveCase(match: string, replacement: string) {
  return /^[A-Z]/.test(match) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
}

function cleanPiece(raw: string) {
  let s = raw
    .replace(/[’‘]/g, "'")
    .replace(/[=_]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [pattern, replacement] of syllableFixes) {
    s = s.replace(pattern, match => preserveCase(match, replacement));
  }
  return s;
}

function joinTokens(prev: string, next: string) {
  if (/[–-]$/.test(prev) || /^[–-]/.test(next)) {
    return prev.replace(/[–-]+$/, '') + next.replace(/^[–-]+/, '');
  }
  return prev + ' ' + next;
}

export function buildSongLyrics(chart: Chart): LyricSection[] {
  const soloParts = chart.parts.filter(part => /solo/i.test(part) && Object.keys(chart.lyrics[part] ?? {}).length > 0);
  const sources = soloParts.length
    ? soloParts
    : [chart.parts.find(part => Object.keys(chart.lyrics[part] ?? {}).length > 0)].filter((p): p is string => Boolean(p));

  if (!sources.length) return [];

  const totalMeasures = chart.times.length - 1;
  const sections: LyricSection[] = [];

  chart.sections.forEach(([start, name], idx) => {
    const end = (chart.sections[idx + 1]?.[0] ?? totalMeasures + 1) - 1;
    const rawLines: { startMeasure: number; endMeasure: number; text: string }[] = [];
    let current: { startMeasure: number; endMeasure: number; text: string } | null = null;

    for (let m = start; m <= end; m++) {
      const pieces = sources
        .map(part => chart.lyrics[part]?.[m])
        .filter((value): value is string => Boolean(value))
        .map(cleanPiece);
      const piece = pieces.find(text => text && !VOCABLE.test(text));
      if (!piece) {
        if (current) {
          rawLines.push(current);
          current = null;
        }
        continue;
      }
      if (!current) {
        current = { startMeasure: m, endMeasure: m, text: piece };
      } else {
        const words = current.text.split(/\s+/).length;
        const hyphenSplit = /[–-]$/.test(current.text) || /^[–-]/.test(piece);
        const endsSentence = /[.!?]$/.test(current.text);
        const startsNewPhrase = /^[A-Z]/.test(piece) && words >= 3;
        if (!hyphenSplit && (endsSentence || startsNewPhrase || words >= 9)) {
          rawLines.push(current);
          current = { startMeasure: m, endMeasure: m, text: piece };
        } else {
          current.text = joinTokens(current.text, piece);
          current.endMeasure = m;
        }
      }
    }
    if (current) rawLines.push(current);

    if (!rawLines.length) return;
    sections.push({
      startMeasure: start,
      name,
      lines: rawLines.map(line => ({
        id: `${start}-${line.startMeasure}-${line.endMeasure}`,
        text: line.text.replace(/[–-]/g, ''),
        startMeasure: line.startMeasure,
        endMeasure: line.endMeasure,
        startTime: chart.times[line.startMeasure - 1] ?? 0,
        endTime: chart.times[line.endMeasure] ?? (chart.times[line.startMeasure - 1] ?? 0) + 2,
      })),
    });
  });

  return sections;
}
