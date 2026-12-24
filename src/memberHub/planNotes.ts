import type { RehearsalTargetItem } from '../rehearsal/targets';

// Only omit notes already shown verbatim by the linked passages. Keep custom
// instructions, alternate titles and the director's recap intact.
export function planNotes(text: string, targets: RehearsalTargetItem[]) {
  if (!targets.length) return text;
  const normalize = (line: string) => line.toLowerCase().replace(/[–—]/g, '-')
    .replace(/[·+,;\s]+/g, ' ').trim();
  const lines = targets.map(t => normalize(t.songLabel + (t.label === 'Rehearse' ? '' : ' ' + t.label)));
  const recap = text.search(/(?:^|\n)\s*MD Recap:/i);
  const prefix = recap < 0 ? text : text.slice(0, recap);
  const rest = normalize(prefix) === lines.join(' ') ? ''
    : prefix.split('\n').filter(line => !lines.includes(normalize(line))).join('\n');
  return [rest, recap < 0 ? '' : text.slice(recap)].join('\n').trim();
}
