import memberDetails from '../data/memberDetails.json';
import memberGroups from '../data/memberGroups.json';

type MemberDetail = { label?: string };
const details = memberDetails as Record<string, MemberDetail>;

const groupToPart: Record<string, string> = {
  Sopranos: 'Soprano',
  Mezzos: 'Mezzo',
  Altos: 'Alto',
  Tenors: 'Tenor',
  'Baritone/Basses': 'Bass',
};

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
