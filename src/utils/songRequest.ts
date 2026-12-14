export type SongRequest = {
  package: 'video' | 'live';
  occasion: string;
  song: string;
  recipient: string;
  date: string;
  plans: string;
  notes: string;
};

export function songPrice(request: SongRequest) {
  if (request.package === 'live' && ['Happy Birthday', 'Birthday Sex'].includes(request.song)) return '$50';
  return request.song === 'Happy Birthday' ? '$5' : '';
}

export function songRequestText(request: SongRequest) {
  const live = request.package === 'live';
  return [
    'Hi Vocal U!',
    '',
    `I'd like to request ${live ? 'an in-person song' : 'a personalized video'} (${songPrice(request) || 'please confirm pricing'}).`,
    '',
    `Recipient: ${request.recipient.trim()}`,
    `${live ? 'Day' : 'Video needed by'}: ${request.date}`,
    `Occasion: ${request.occasion.trim()}`,
    `Song: ${request.song}`,
    ...(live && request.plans.trim() ? [`Where and about what time: ${request.plans.trim()}`] : []),
    ...(request.notes.trim() ? ['', request.notes.trim()] : []),
  ].join('\n');
}

export function songRequestSubject(request: SongRequest) {
  return `Song request for ${request.recipient.trim()} | ${request.song}`;
}
