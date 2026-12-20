import type { Resource } from './api';

export const DEFAULT_QUICK_LINKS: Omit<Resource, 'id'>[] = [
  { label: 'Main site', detail: '', url: 'https://www.vocalu.org' },
  { label: 'Vocal U Drive', detail: '', url: 'https://drive.google.com/drive/folders/1whktwFavjbr8B3g6mcBTUxl_olFeNT3x' },
  { label: 'GopherLink', detail: '', url: 'https://gopherlink.umn.edu/organization/vocalu' },
  {
    label: 'Anonymous feedback form',
    detail: '',
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSdAybxoPSKkR7z3fq6JLU3IhciXOwM54ozL5Bg8lh2EwhE2Ww/viewform?usp=sharing&ouid=118017240614601886398',
  },
];

export type QuickLinkEntry = Resource & { isDefault?: boolean; replaces?: string };

function normalizeResourceUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.hostname.replace(/^www\./i, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return raw.trim().toLowerCase();
  }
}

// Some installations have no seeded links. An officer can replace a
// built-in destination by keeping its name, or rename it by keeping its URL.
export function mergeQuickLinks(resources: Resource[]): QuickLinkEntry[] {
  const links: QuickLinkEntry[] = resources.map(resource => ({ ...resource }));
  const defaults: QuickLinkEntry[] = [];
  DEFAULT_QUICK_LINKS.forEach((preset, index) => {
    const url = normalizeResourceUrl(preset.url);
    const match = links.find(link => normalizeResourceUrl(link.url) === url)
      ?? links.find(link => link.label.trim().toLowerCase() === preset.label.toLowerCase());
    if (match) match.replaces = preset.label;
    else defaults.push({ ...preset, id: 'default-' + index, isDefault: true });
  });
  return [...defaults, ...links];
}
