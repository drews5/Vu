import { memo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Instagram, Facebook, Youtube } from 'lucide-react';
import footerLogo from '../assets/logo-full.webp';
import { fontBody, fontYearbook } from '../styles/fonts';
import { copyText } from '../utils/clipboard';
import { isListedEventUpcoming } from '../utils/eventDate';
import currentShowcase from '../data/currentShowcase.json';

const TikTokIcon = memo(function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24">
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  );
});
const resourceLinks = [
  { to: '/auditions', label: 'Auditions', external: false },
  { to: '/s', label: 'Member Hub', external: false },
  { to: '/media', label: 'Media', external: false },
  { href: 'https://gopherlink.umn.edu/organization/vocalu', label: 'GopherLink', external: true },
];
const socialIcons = [
  { href: 'https://www.instagram.com/vocal_u', label: 'Instagram', Icon: Instagram },
  { href: 'https://www.facebook.com/vocaluacappella/', label: 'Facebook', Icon: Facebook },
  { href: 'https://www.youtube.com/@vocal-u', label: 'YouTube', Icon: Youtube },
  { href: 'https://www.tiktok.com/@vocalumn', label: 'TikTok', Icon: TikTokIcon },
];
const linkClass = 'inline-flex min-h-11 items-center text-white/85 hover:text-[#A3B8D3] transition-colors duration-300 md:min-h-8';
export const Footer = memo(function Footer() {
  const showcaseIsUpcoming = isListedEventUpcoming(currentShowcase.slug, new Date(currentShowcase.date));
  const links = [
    ...resourceLinks,
    showcaseIsUpcoming
      ? { to: currentShowcase.path, label: 'Showcase', external: false }
      : { to: '/events', label: 'Events', external: false },
  ];
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    if (await copyText('vocalu@umn.edu')) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <footer className="bg-[#2B4C6F] text-white py-6 md:py-12 px-6 md:px-12 border border-white/5 mx-3 md:mx-0 mb-24 md:mb-0" style={{ borderRadius: '16px', marginTop: '48px' }}>
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-1 md:grid-cols-[4fr_3fr_3fr] gap-6 md:gap-12 mb-6 md:mb-12 text-left">
          <div className="flex flex-col items-start pr-2 md:pr-4">
            <img src={footerLogo} alt="Vocal U" className="h-9 md:h-16 w-auto mb-3 md:mb-4" loading="lazy" />
            <p className="text-white/85 text-xs md:text-sm leading-relaxed max-w-sm">
              All-gender a cappella at the University of Minnesota, established in 2011.
            </p>
          </div>
          <div className="flex flex-col items-start">
            <h3 className="mb-2 md:mb-4" style={{ ...fontYearbook, fontSize: 'clamp(15px, 2vw, 18px)' }}>
              RESOURCES
            </h3>
            <ul className="grid grid-cols-2 md:grid-cols-1 gap-x-4 w-full" style={{ ...fontBody, fontSize: 'clamp(13px, 1.5vw, 14px)' }}>
              {links.map((link) => (
                <li key={link.label}>
                  {link.external ? (
                    <a href={link.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                      {link.label}
                    </a>
                  ) : (
                    <Link to={link.to || ''} className={linkClass}>
                      {link.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col items-start overflow-hidden">
            <h3 className="mb-2 md:mb-4" style={{ ...fontYearbook, fontSize: 'clamp(15px, 2vw, 18px)' }}>
              CONNECT
            </h3>
            <div className="flex flex-col items-start gap-1 md:gap-0 w-full">
              <div className="mb-1 md:mb-4 relative max-w-full">
                <button onClick={handleCopy} className="text-white/85 hover:text-white transition-colors truncate block min-h-11 md:min-h-8 w-full text-left cursor-pointer group relative" style={{ ...fontBody, fontSize: 'clamp(13px, 1.5vw, 14px)' }}>
                  vocalu@umn.edu
                  <span className={`absolute -top-8 left-0 bg-white text-[#2B4C6F] text-[10px] px-2 py-1 rounded transition-opacity pointer-events-none font-bold ${copied ? 'opacity-100' : 'opacity-0'}`}>
                    COPIED!
                  </span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {socialIcons.map((s) => (
                  <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" className="flex size-10 shrink-0 aspect-square items-center justify-center rounded-full bg-white/15 transition-colors duration-200 hover:bg-[#8FA8C8]/30 hover:text-white cursor-pointer md:size-11" aria-label={s.label}>
                    <s.Icon className="size-4 md:size-[18px]" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="pt-4 md:pt-8 border-t border-white/15">
          <p className="text-white/75 text-xs md:text-sm text-center" style={fontBody}>
            &copy; {new Date().getFullYear()} Vocal U A Cappella. This group is a Registered Student Organization and is independent of the University of Minnesota.
          </p>
        </div>
      </div>
    </footer>
  );
});
