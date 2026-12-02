import type { Chart } from './chart';
export function inferSongSections(chart: Pick<Chart, 'times' | 'parts' | 'lyrics' | 'notes' | 'tempos'>, explicit?: Chart['sections']): Chart['sections'];
