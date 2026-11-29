import bridgeSmall from '../assets/season-2026-27/bridge-720.avif';
import bridgeMedium from '../assets/season-2026-27/bridge-1120.avif';
import bridgeLarge from '../assets/season-2026-27/bridge-1920.avif';
import bridgeFallback from '../assets/season-2026-27/bridge-1280.webp';
import groupSmall from '../assets/season-2026-27/group-640.webp';
import groupLarge from '../assets/season-2026-27/group-1200.webp';
import bridgeWalk from '../assets/season-2026-27/bridge-walk-1120.webp';
import newMembers from '../assets/season-2026-27/new-members-640.webp';

export type SitePhoto = {
  src: string;
  alt: string;
  width: number;
  height: number;
  srcSet?: string;
};

export const bridgePhoto: SitePhoto = {
  src: bridgeFallback,
  alt: 'Vocal U together on an iron bridge among fall trees',
  width: 1280,
  height: 853,
};

export const bridgeAvifSources = `${bridgeSmall} 720w, ${bridgeMedium} 1120w, ${bridgeLarge} 1920w`;

export const groupPhoto: SitePhoto = {
  src: groupSmall,
  srcSet: `${groupSmall} 640w, ${groupLarge} 1200w`,
  alt: 'The 2026–27 Vocal U group in concert black on a sunlit brick plaza',
  width: 1200,
  height: 801,
};

export const bridgeWalkPhoto: SitePhoto = {
  src: bridgeWalk,
  alt: 'Vocal U walking side by side across an iron bridge',
  width: 1120,
  height: 748,
};

export const newMembersPhoto: SitePhoto = {
  src: newMembers,
  alt: 'New Vocal U members gathered on an outdoor staircase',
  width: 640,
  height: 960,
};
