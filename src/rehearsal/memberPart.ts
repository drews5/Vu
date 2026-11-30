import memberDetails from '../data/memberDetails.json';
import memberGroups from '../data/memberGroups.json';

type MemberDetail = { label?: string; officer?: string };
const details = memberDetails as Record<string, MemberDetail>;

const groupToPart: Record<string, string> = {
  Sopranos: 'Soprano',
  Mezzos: 'Mezzo',
  Altos: 'Alto',
  Tenors: 'Tenor',
  'Baritone/Basses': 'Bass',
};

export function officerTitleForMember(name?: string): string | undefined {
  if (!name) return undefined;
  return details[name]?.officer;
}

export function isMusicDirectorRole(name?: string): boolean {
  const title = officerTitleForMember(name);
  return Boolean(title && /music director/i.test(title));
}

export function isUsageStatsRole(name?: string): boolean {
  const title = officerTitleForMember(name);
  return Boolean(title && (/music director/i.test(title) || /^\s*president\s*$/i.test(title)));
}

export function defaultPartForMember(name?: string): string | undefined {
  if (!name) return undefined;
  const clean = name.trim().toLowerCase();
  if (details[name]?.label && /vocal percussion/i.test(details[name].label!)) {
    return 'Vocal percussion';
  }
  for (const group of memberGroups) {
    if (group.members.some(member => member.toLowerCase() === clean)) {
      return groupToPart[group.part];
    }
  }
  return undefined;
}
