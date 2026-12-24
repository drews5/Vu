// How a member feels about a song, from 1 to 5. The key sits under star:
// because the hub's first request already returns that group of settings.
export const ratingKey = (songId: string) => 'star:feel:' + songId;
export type Rating = 0 | 1 | 2 | 3 | 4 | 5;
export const ratings = [1, 2, 3, 4, 5] as const;
export function readRating(value: unknown): Rating {
  return ratings.find(item => item === value) ?? 0;
}
