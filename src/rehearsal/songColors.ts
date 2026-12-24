// The palette comes from the site's blues and the season photos. `deep` is dark
// enough for white text and tints the practice room for the open song.
const palette = [
  { paper: '#2e4c6d', shape: '#91a8c6', ink: '#ffffff', deep: '#223b57' },
  { paper: '#b4452a', shape: '#ee9c76', ink: '#ffffff', deep: '#74291a' },
  { paper: '#efb23e', shape: '#fbe0a0', ink: '#3a2604', deep: '#223b57' },
  { paper: '#2f5d4a', shape: '#8fbb9c', ink: '#ffffff', deep: '#214537' },
  { paper: '#91a8c6', shape: '#dfe8f3', ink: '#14263a', deep: '#2e4c6d' },
  { paper: '#5c3558', shape: '#cba0c4', ink: '#ffffff', deep: '#45273f' },
  { paper: '#f0b3a1', shape: '#fbddd3', ink: '#4a1a10', deep: '#7a3426' },
  { paper: '#1f6372', shape: '#8bc3cc', ink: '#ffffff', deep: '#174b57' },
] as const;

const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '');
const assigned = new Map<string, { color: number; pattern: number }>();
export const patterns = 6;

export function songSeed(title: string) {
  let value = 2166136261;
  for (const letter of slug(title)) value = Math.imul(value ^ letter.charCodeAt(0), 16777619);
  value ^= value >>> 15;
  return Math.imul(value, 2246822519) >>> 0;
}

// A song starts from the color its title gives it and only moves on when its set
// already uses that color, so covers beside each other stay easy to tell apart.
export function assignSongArt(songs: { title: string; collection: string }[]) {
  const sets = new Map<string, Set<string>>();
  for (const { title, collection } of songs) {
    if (!sets.has(collection)) sets.set(collection, new Set());
    sets.get(collection)!.add(slug(title));
  }
  assigned.clear();
  for (const titles of sets.values()) {
    const colors = palette.map(() => 0);
    const shapes = Array.from({ length: patterns }, () => 0);
    const pick = (counts: number[], start: number) => {
      const least = Math.min(...counts);
      let index = start % counts.length;
      while (counts[index] > least) index = (index + 1) % counts.length;
      counts[index]++;
      return index;
    };
    for (const title of [...titles].sort()) {
      const seed = songSeed(title);
      const art = { color: pick(colors, seed >>> 3), pattern: pick(shapes, seed >>> 11) };
      if (!assigned.has(title)) assigned.set(title, art);
    }
  }
}

export function songArt(title: string) {
  const seed = songSeed(title);
  const art = assigned.get(slug(title));
  return { seed, colors: palette[art?.color ?? (seed >>> 3) % palette.length], pattern: art?.pattern ?? (seed >>> 11) % patterns };
}
