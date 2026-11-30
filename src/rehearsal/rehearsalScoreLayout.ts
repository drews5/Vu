import type { Chart, ScoreSystem } from './chart';

export const rehearsalScoreSuffix = ' - Rehearsal score.pdf';
export const scoreWidth = 792;
export const staffHeight = 60;
export const leftEdge = 108;
export const rightEdge = scoreWidth - 28;
const topEdge = 82;
const barsPerSystem = 4;
const systemGap = 19;

export function rehearsalScoreLayout(chart: Chart) {
  const parts = chart.parts.filter(part => chart.notes[part]?.length);
  const height = Math.max(612, topEdge + parts.length * staffHeight + 36);
  const systemHeight = parts.length * staffHeight + systemGap;
  const systemsPerPage = Math.max(1, Math.floor((height - topEdge - 18) / systemHeight));
  const systems: ScoreSystem[] = [];
  for (let first = 1; first < chart.times.length; first += barsPerSystem) {
    const index = systems.length;
    const top = topEdge + index % systemsPerPage * systemHeight;
    const count = Math.min(barsPerSystem, chart.times.length - first);
    const width = (rightEdge - leftEdge) / barsPerSystem;
    const staffs: ScoreSystem['staffs'] = {};
    for (const [staff, part] of parts.entries()) {
      const y = top + staff * staffHeight;
      staffs[part] = [(y - 8) / height, (y + 51) / height];
    }
    systems.push({
      page: Math.floor(index / systemsPerPage) + 1,
      first,
      x: Array.from({ length: count + 1 }, (_, bar) => (leftEdge + bar * width) / scoreWidth),
      y: [(top - 15) / height, (top + parts.length * staffHeight) / height],
      staffs,
    });
  }
  return { height, parts, systems };
}
