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

function findMemberDetail(name?: string): MemberDetail | undefined {
  if (!name) return undefined;
  if (details[name]) return details[name];
  const clean = name.trim().toLowerCase();
  const match = Object.entries(details).find(([key]) => key.trim().toLowerCase() === clean);
  return match?.[1];
}

export function officerTitleForMember(name?: string): string | undefined {
  return findMemberDetail(name)?.officer;
}

export function isMusicDirectorRole(name?: string): boolean {
  const title = officerTitleForMember(name);
  return Boolean(title && /music director/i.test(title));
}

export function isPresidentRole(name?: string): boolean {
  const title = officerTitleForMember(name);
  return Boolean(title && /^\s*president\s*$/i.test(title));
}

export function isUsageStatsRole(name?: string): boolean {
  return isMusicDirectorRole(name) || isPresidentRole(name);
}

export function defaultPartForMember(name?: string): string | undefined {
  if (!name) return undefined;
  const clean = name.trim().toLowerCase();
  const detail = findMemberDetail(name);
  if (detail?.label && /vocal percussion/i.test(detail.label)) {
    return 'Vocal percussion';
  }
  for (const group of memberGroups) {
    if (group.members.some(member => member.toLowerCase() === clean)) {
      return groupToPart[group.part];
    }
  }
  return undefined;
}
