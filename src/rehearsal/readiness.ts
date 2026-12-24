// A member's own answer to "do I know this song yet?". Keys sit under star:
// because the hub's first request already returns that group of settings, so
// Home can show progress without another round trip.
export const readyKey = (songId: string) => 'star:ready:' + songId;
export const readyLevels = [
  { value: 1, label: 'Learning' },
  { value: 2, label: 'Got it' },
  { value: 3, label: 'Off book' },
] as const;

export function readyLevel(value: unknown): 0 | 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3 ? value : 0;
}
export const readyLabel = (level: number) => readyLevels.find(item => item.value === level)?.label ?? 'Not started';
