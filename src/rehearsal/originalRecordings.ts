type OriginalRecording = {
  title: string;
  artist: string;
  videoId: string;
};

const shutUpAndDrive = { title: 'Shut Up and Drive', artist: 'Rihanna', videoId: 'up7pvPqNkuU' };
const teeth = { title: 'Teeth', artist: '5 Seconds of Summer', videoId: 'JWeJHN5P-E8' };
const greenLight = { title: 'Green Light', artist: 'Lorde', videoId: 'dMK_npDG12Q' };
const ribs = { title: 'Ribs', artist: 'Lorde', videoId: 'oogu13bu1V0' };

const originals = new Map<string, readonly OriginalRecording[]>([
  ['all for us', [{ title: 'All For Us', artist: 'Labrinth & Zendaya', videoId: 'Z5jWsM07fuI' }]],
  ['back to black', [{ title: 'Back to Black', artist: 'Amy Winehouse', videoId: 'TJAfLE39ZZ8' }]],
  ['body', [{ title: 'Body', artist: 'SYML', videoId: 'HF9CbNO8PRI' }]],
  ['crazy', [{ title: 'Crazy', artist: 'Gnarls Barkley', videoId: '-N4jf6rtyuw' }]],
  ['cure for me', [{ title: 'Cure for Me', artist: 'AURORA', videoId: 'K17df81RL9Y' }]],
  ['disease', [{ title: 'Disease', artist: 'Lady Gaga', videoId: 'zzBNaI_ya6Q' }]],
  ['dive', [{ title: 'Dive', artist: 'Olivia Dean', videoId: 'NM4e606yFJg' }]],
  ['ego death', [{ title: 'Ego Death', artist: 'John K', videoId: 'aQn8Pm9BRxI' }]],
  ['green light', [greenLight]],
  ['green light ribs', [greenLight, ribs]],
  ['hypotheticals', [{ title: 'Hypotheticals', artist: 'Lake Street Dive', videoId: 'BGQWnWgr8Nk' }]],
  ['ribs', [ribs]],
  ['shut up and drive', [shutUpAndDrive]],
  ['shut up and teeth', [shutUpAndDrive, teeth]],
  ['situations', [{ title: 'Situations', artist: 'Nicolina', videoId: 'scVoEfyA18Y' }]],
  ['teeth', [teeth]],
  ['underneath the tree', [{ title: 'Underneath the Tree', artist: 'Kelly Clarkson', videoId: 'YfF10ow4YEo' }]],
  ['wings', [{ title: 'Wings', artist: 'Little Mix', videoId: 'cOQDsmEqVt8' }]],
]);

export function originalRecordings(title: string): readonly OriginalRecording[] {
  const key = title.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  return originals.get(key) ?? [];
}
