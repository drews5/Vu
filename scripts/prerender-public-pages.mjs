import 'dotenv/config';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { createServer } from 'vite';

const siteUrl = 'https://www.vocalu.org';
const buildDir = resolve('build');
const baseHtml = await readFile(resolve(buildDir, 'index.html'), 'utf8');
const memberGroups = JSON.parse(await readFile(resolve('src/data/memberGroups.json'), 'utf8'));
const memberDetails = JSON.parse(await readFile(resolve('src/data/memberDetails.json'), 'utf8'));
const siteContent = JSON.parse(await readFile(resolve('src/data/siteContent.json'), 'utf8'));
const sing = JSON.parse(await readFile(resolve('src/data/sing.json'), 'utf8'));
const repertoire = JSON.parse(await readFile(resolve('src/data/repertoire.json'), 'utf8'));
const showcase = JSON.parse(await readFile(resolve('src/data/currentShowcase.json'), 'utf8'));

// Every event gets its own HTML file so shared links show the event itself.
// The live list is used when the build can reach it, with a saved copy as backup.
async function loadEvents() {
  const snapshot = JSON.parse(await readFile(resolve('scripts/event-snapshot.json'), 'utf8'));
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key } = process.env;
  if (!url || !key) return snapshot;
  try {
    const response = await fetch(
      `${url}/rest/v1/events?select=slug,title,date,display_time,location,address,description&slug=not.is.null&order=date.asc`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8_000) },
    );
    if (!response.ok) throw new Error(`Supabase returned ${response.status}`);
    const rows = await response.json();
    return rows.length ? rows : snapshot;
  } catch (error) {
    console.warn(`Using saved events because live fetch failed: ${String(error)}`);
    return snapshot;
  }
}

// Reuse the site's own date, time and wording rules.
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const eventRules = await vite.ssrLoadModule('/src/utils/eventRoutes.ts');
await vite.close();
const events = eventRules.mergeWithLocalEvents(await loadEvents())
  // The current showcase, auditions and spring showcase have pages of their own.
  .filter(({ slug }) => /^[a-z0-9-]+$/.test(slug)
    && eventRules.getEventPath(slug) === `/event/${slug}`
    && slug !== eventRules.springShowcaseSlug);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function link(path, label) {
  return `<a href="${escapeHtml(path)}">${escapeHtml(label)}</a>`;
}

const faqHtml = `<section><h2>FAQs</h2>${siteContent.faqs.map(({ question, answer, path, linkText, includeMembers }) =>
  `<details><summary>${escapeHtml(question)}</summary><p>${escapeHtml(answer)}</p>${includeMembers ? `<dl>${memberGroups.map(({ part, members }) => `<dt>${escapeHtml(part)}</dt><dd>${escapeHtml(members.join(', '))}</dd>`).join('')}</dl>` : ''}<p>${link(path, linkText)}</p></details>`
).join('')}</section>`;
const bookingHtml = `<section id="booking"><h2>${escapeHtml(siteContent.booking.heading)}</h2><p>${escapeHtml(siteContent.booking.description)}</p><p>${escapeHtml(siteContent.booking.details)}</p><p>${link('mailto:vocalu@umn.edu?subject=Booking%20Vocal%20U', 'Email Us')}</p></section>`;
const showcaseSchedule = `<p><time datetime="${escapeHtml(showcase.date)}">${escapeHtml(showcase.dateLabel)}</time> · ${escapeHtml(showcase.display_time)} CT<br>${escapeHtml(showcase.location)}</p>`;

const eventImageSizes = {
  'icca-quarterfinal-2025': [1200, 630],
  'icca-quarterfinal-2026': [1200, 630],
  'icca-quarterfinal-2027': [1200, 630],
  'ichsa-quarterfinal-4-2026': [1200, 630],
  'minnesota-state-fair-2026': [482, 253],
  'night-songs': [720, 378],
  'umn-homecoming-2026': [607, 319],
  'winter-showcase-2025': [1200, 630],
};

const pages = [
  {
    path: '/s',
    noindex: true,
    image: null,
    title: 'Member Hub | Vocal U',
    description: 'Practice tracks, rehearsal schedule, forms, and member links for Vocal U.',
    heading: 'Member Hub',
    content: '<p>Enable JavaScript to open the Member Hub.</p><p><a href="/rehearsal">Rehearsal room</a></p>',
  },
  {
    path: '/merch',
    noindex: true,
    title: 'Merch interest | Vocal U',
    description: 'Vocal U 15th anniversary T-shirt and navy hoodie merch interest archive.',
    heading: 'Vocal U merch interest is closed',
    content: '<p>The merch interest form closed on November 12, 2026. Items will be available at our Winter Showcase on December 5, or through a Vocal U member.</p>',
  },
  {
    path: '/alumni/all-for-us',
    noindex: true,
    title: 'All For Us | Vocal U Alumni Practice',
    description: 'Vocal U alumni rehearsals with All For Us audio tracks and scores.',
    heading: 'All For Us',
    content: '<p>Enable JavaScript to practice with the All For Us tracks and score.</p>',
  },
  {
    path: '/rehearsal',
    noindex: true,
    title: 'Rehearsal | Vocal U',
    description: 'Vocal U rehearsal tracks and sheet music.',
    heading: 'Rehearsal',
    content: '<p>Enable JavaScript to open the rehearsal room.</p>',
  },
  {
    path: '/sing',
    noindex: true,
    title: 'Send a singing telegram | Vocal U',
    description: sing.description,
    heading: sing.headline,
    content: `<p>${escapeHtml(sing.intro)}</p><p>${escapeHtml(sing.support)}</p><h2>Request a song</h2><p>Happy Birthday is $5 by video or $50 in person. We’ll confirm availability and pricing by email.</p><p>Happy Birthday, Birthday Sex, ${repertoire.map(song => escapeHtml(song.title + " · " + song.solo)).join(", ")}</p>`,
  },
  {
    path: '/',
    title: 'Vocal U A Cappella | University of Minnesota A Cappella Group',
    description: 'Vocal U is an all-gender a cappella group at the University of Minnesota performing throughout Minneapolis and the Twin Cities.',
    heading: 'Vocal U A Cappella',
    content: `<h2>We Are Vocal U</h2><p>Music rooted in friendship.</p><p>Vocal U is an all-gender a cappella group at the University of Minnesota, established in 2011. We are a registered student organization dedicated to spreading our music across the Twin Cities and beyond, and having a great time while doing it.</p>
      <p>We come from all different majors and backgrounds, but we're all a part of VU because we love music and the arts. More than an a cappella group, Vocal U is a community of friends who support and push each other to be the best performers we can be, which translates to the stage.</p>
      ${faqHtml}<h2>Get in Touch</h2><p>Reach out about booking and audition information, collaborations, or general inquiries.</p><p>${link('mailto:vocalu@umn.edu', 'vocalu@umn.edu')}</p>`,
  },
  {
    path: '/about',
    title: 'About Vocal U | Vocal U A Cappella',
    description: 'Learn about Vocal U, the University of Minnesota all-gender a cappella group, including our mission, repertoire, and Twin Cities performances.',
    heading: 'About Vocal U',
    content: `<p>Music rooted in friendship.</p><h2>Our Mission</h2><p>Founded in 2011, Vocal U A Cappella is dedicated to fostering musical growth within our group while sharing our passion for the arts with the community.</p>
      <p>We embrace our diversity of voices and backgrounds to perform at charity events that resonate with our members, seek to build the University community at U of M events, and spread our harmonies in the surrounding communities, especially the University District and greater Twin Cities area. Our mission is to share the universal language of music through the unique form of a cappella, reaching as many people as we can.</p>
      <blockquote>A cappella is a way to unify a huge world of culture with the human voice. By arranging, practicing and performing, we are able to pay unique homage to some of today's greatest hits and yesterday's greatest memories.</blockquote>
      <p>Winner of the 2026 Tony Diggs Excellence Award for Event Planning.</p>
      <h2>Our Repertoire</h2><p>${repertoire.map(song => escapeHtml(song.title)).join(", ")}.</p>`,
  },
  {
    path: '/members',
    title: 'Vocal U Members | Vocal U A Cappella',
    description: 'Meet the current singers of Vocal U, the University of Minnesota all-gender a cappella group.',
    heading: 'Our members',
    content: memberGroups.map(({ part, members }) =>
      `<section><h2>${escapeHtml(part)}</h2><ul>${members.map((name) => {
        const details = memberDetails[name];
        const label = details?.officer || details?.label;
        return `<li><h3>${escapeHtml(name)}</h3>${details ? `${label ? `<p>${escapeHtml(label)}</p>` : ''}<p>${escapeHtml(details.major)}</p><p>${escapeHtml(details.year)}</p>` : ''}</li>`;
      }).join('')}</ul></section>`
    ).join('\n'),
    schema: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Vocal U Members',
      itemListElement: memberGroups.flatMap(({ part, members }) => members.map((name) => ({ name, part })))
        .map(({ name, part }, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          item: { '@type': 'Person', name, jobTitle: memberDetails[name]?.officer || memberDetails[name]?.label || part },
        })),
    },
  },
  {
    path: '/media',
    title: 'Vocal U Media | Vocal U A Cappella',
    description: 'Watch Vocal U performances on YouTube and browse recent Instagram posts from the University of Minnesota all-gender a cappella group.',
    heading: 'Vocal U media',
    content: `<p>Watch Vocal U performances and follow recent updates from the group.</p><p>${link('https://www.youtube.com/@vocal-u', 'Vocal U on YouTube')} · ${link('https://www.instagram.com/vocal_u', 'Vocal U on Instagram')}</p>`,
  },
  {
    path: '/events',
    title: 'Vocal U Events | Vocal U A Cappella',
    description: 'See upcoming Vocal U performances, showcases, competitions, and past events from the University of Minnesota a cappella group.',
    heading: 'Vocal U events',
    content: `<section><h2>${link(showcase.path, showcase.title)}</h2>${showcaseSchedule}<p>${escapeHtml(showcase.description)}</p></section><section><h2>${link('/event/icca-quarterfinal-2027', '2027 ICCA Great Lakes Quarterfinal 3')}</h2><p><time datetime="2027-02-13T19:00:00-06:00">Saturday, February 13, 2027</time> · 7:00 PM CT<br>Wisconsin Union Theater · Shannon Hall, Madison, WI</p></section><p>Vocal U performs at campus and community events, showcases, and competitions. ${link('/contact', 'Contact us')} about a booking.</p>`,
  },
  {
    path: showcase.path,
    title: showcase.title,
    description: showcase.description,
    heading: showcase.title,
    content: `${showcaseSchedule}<p>${escapeHtml(showcase.address)}</p><p>${escapeHtml(showcase.description)}</p><img src="${escapeHtml(showcase.image_url)}" width="1080" height="1350" style="width:min(100%,480px);height:auto" alt="${escapeHtml(showcase.title)} poster with the Vocal U group photo">`,
    image: showcase.image_url,
    imageWidth: 1080,
    imageHeight: 1350,
    schema: {
      '@context': 'https://schema.org',
      '@type': 'MusicEvent',
      name: showcase.title,
      description: showcase.description,
      url: new URL(showcase.path, siteUrl).href,
      image: new URL(showcase.image_url, siteUrl).href,
      startDate: showcase.date,
      endDate: showcase.endDate,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: {
        '@type': 'Place',
        name: showcase.location,
        address: showcase.address,
      },
      performer: [
        { '@id': `${siteUrl}/#organization` },
        { '@type': 'PerformingGroup', name: showcase.guest },
      ],
      organizer: { '@id': `${siteUrl}/#organization` },
    },
  },
  {
    path: '/contact',
    title: 'Contact Vocal U | Vocal U A Cappella',
    description: 'Contact Vocal U for bookings, collaboration requests, general questions, or audition information through email, social media, or the site contact form.',
    heading: 'Contact Vocal U',
    content: `<p>Reach out about booking and audition information, collaborations, or general inquiries.</p>
      <h2>Contact Information</h2><p>${link('mailto:vocalu@umn.edu', 'vocalu@umn.edu')}</p><p>University of Minnesota<br>Minneapolis, MN</p>
      <h2>Follow Us</h2><p>${link('https://www.instagram.com/vocal_u', 'Instagram')} · ${link('https://www.facebook.com/vocaluacappella/', 'Facebook')} · ${link('https://www.youtube.com/@vocal-u', 'YouTube')} · ${link('https://www.tiktok.com/@vocalumn', 'TikTok')}</p>${bookingHtml}`,
  },
  {
    path: '/donate',
    title: 'Support Vocal U | Vocal U A Cappella',
    description: 'Support Vocal U with a secure donation to help cover travel, showcase costs, and competition fees for the University of Minnesota a cappella group.',
    heading: 'Support Vocal U',
    content: `<p>Vocal U is a self-funded student organization. Donations help cover travel, event costs, and competition fees.</p><p>${link('https://givebutter.com/vu', 'Donate through Givebutter')} or ${link('https://venmo.com/u/vocal_u', 'support us on Venmo')}.</p>`,
  },
  {
    path: '/auditions',
    title: 'Auditions | Vocal U A Cappella',
    description: 'Fall 2026 auditions have concluded and Vocal U welcomed 9 new members. Fall 2027 auditions open in August at the University of Minnesota.',
    heading: 'Auditions',
    content: `<p>Fall 2026 auditions have wrapped up and we welcomed 9 new voices to our 2026–27 ensemble! Auditions for Fall 2027 will open in August at the University of Minnesota.</p><p>${link('/contact', 'Contact Vocal U')} or follow ${link('https://www.instagram.com/vocal_u', '@vocal_u on Instagram')} for updates.</p>`,
  },
  {
    path: '/program',
    hideFromNav: true,
    title: 'Winter Showcase Program | Vocal U A Cappella',
    description: 'Read the Vocal U Winter Showcase 2026 program.',
    heading: 'Winter Showcase Program',
    content: `<p>${link('/program.pdf', 'Open the program PDF')}</p>`,
  },
  ...events.map((event) => {
    const date = eventRules.getEventDatePresentation(event.slug, new Date(event.date)).full;
    const time = eventRules.getEventDisplayTime(event.slug, event.display_time || '');
    const description = eventRules.getEventDescription(event.slug, event.description || '').replace(/\s+/g, ' ').trim();
    const summary = `${date} at ${event.location}. ${description}`;
    const image = `/og/${event.slug}.jpg`;
    const size = eventImageSizes[event.slug];
    return {
      path: `/event/${event.slug}`,
      hideFromNav: true,
      title: `${event.title} | Vocal U Events`,
      description: summary.length > 200 ? `${summary.slice(0, 197).trimEnd()}...` : summary,
      heading: event.title,
      content: `<p>${escapeHtml(date)} · ${escapeHtml(time)}<br>${escapeHtml(event.location)}<br>${escapeHtml(event.address || '')}</p><p>${escapeHtml(description)}</p>`,
      ...(size && existsSync(resolve(buildDir, image.slice(1))) ? { image, imageWidth: size[0], imageHeight: size[1] } : {}),
    };
  }),
  // Events added after the last build still open. The page fills in its own details.
  {
    path: '/event-details',
    file: 'event-details.html',
    hideFromNav: true,
    template: true,
    title: 'Event | Vocal U A Cappella',
    description: 'Details for a Vocal U performance, showcase, or appearance.',
    heading: 'Vocal U event',
    content: `<p>${link('/events', 'See all events')}</p>`,
  },
  // Vercel sends this file with a real 404 status when nothing else matches.
  {
    path: '/404',
    file: '404.html',
    hideFromNav: true,
    template: true,
    noindex: true,
    title: 'Page Not Found | Vocal U A Cappella',
    description: 'The page you requested could not be found on the Vocal U website.',
    heading: 'Page not found',
    content: `<p>${link('/', 'Back to home')}</p>`,
  },
];

const navigation = pages.filter((page) => !page.noindex && !page.hideFromNav && page.path !== showcase.path).map(({ path, heading }) => link(path, heading)).join(' · ');
const fallbackStyles = `<style>
  [data-vu-prerender] { display: none; color: #fff; }
  .vu-prerender-visible [data-vu-prerender] { display: block; color: #2B4C6F; }
</style>
<noscript><style>[data-vu-prerender] { display: block; color: #2B4C6F; }</style></noscript>`;

// Start only the route and the shared modules it imports on every visit.
// The full Supabase SDK is loaded on demand for realtime features.
const assets = await readdir(resolve(buildDir, 'assets'));
// Matches the <source> in src/pages/Home.tsx.
const PHONE_HERO = '(max-width: 767px) and (max-aspect-ratio: 1/1)';
const memberModules = ['usage', 'supabaseConfig'];
function preloadEntries(path) {
  const alumni = path === '/alumni/all-for-us';
  const names = path === '/s' ? ['MemberHub', ...memberModules]
    : path === '/rehearsal' ? ['Rehearsal', ...memberModules]
    : alumni ? ['Rehearsal', 'Player', ...memberModules]
    : path === '/merch' ? [] : ['PublicLayout'];
  // Vite requests lazy styles with anonymous CORS. The preload must match
  // that credentials mode, otherwise Chromium fetches the stylesheet twice.
  const entries = names.flatMap(name => assets
    .filter(file => file.startsWith(name + '-') && (file.endsWith('.js') || file.endsWith('.css')))
    .map(file => file.endsWith('.js')
      ? `<link rel="modulepreload" crossorigin href="/assets/${file}" />`
      : `<link rel="preload" as="style" crossorigin href="/assets/${file}" />`)
  );
  if (path === '/') {
    // Start the main photo with the page instead of after the code has run.
    for (const [name, media] of [['hero-mobile', PHONE_HERO], ['hero-desktop', `not all and ${PHONE_HERO}`]]) {
      const file = assets.find(asset => asset.startsWith(`${name}-`));
      if (!file) throw new Error(`Missing ${name} photo in the build`);
      entries.push(`<link rel="preload" as="image" href="/assets/${file}" media="${media}" fetchpriority="high" />`);
    }
  }
  if (alumni) entries.push('<link rel="preload" as="image" href="/practice/all-for-us/opening-v1.png" fetchpriority="high" />');
  return entries.join('\n');
}

for (const page of pages) {
  const canonical = new URL(page.path, siteUrl).toString();
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const fallback = `<div id="root"><div data-vu-prerender style="max-width:960px;margin:0 auto;padding:2rem;font:18px/1.6 system-ui,sans-serif"><header><nav aria-label="Site pages">${navigation}</nav></header><main><h1>${escapeHtml(page.heading)}</h1>${page.content}</main><footer><p>Vocal U A Cappella · University of Minnesota · ${link('mailto:vocalu@umn.edu', 'vocalu@umn.edu')}</p></footer></div></div>`;
  const privateTools = ['/s', '/rehearsal', '/alumni/all-for-us'].includes(page.path);
  const template = privateTools
    ? baseHtml.replace(/<link[^>]+href="\/fonts\/yearbook-solid\.woff"[^>]*>/g, '')
    : baseHtml;
  let html = template
    .replace('</title>', `</title>\n${preloadEntries(page.path)}`)
    .replace('</head>', `${fallbackStyles}\n</head>`)
    .replace('<script type="module"', `<script type="module" onerror="document.documentElement.classList.add('vu-prerender-visible')"`)
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${description}" />`)
    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${title}" />`)
    .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${description}" />`)
    .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${canonical}" />`)
    .replace(/<meta property="twitter:title" content="[^"]*" \/>/, `<meta property="twitter:title" content="${title}" />`)
    .replace(/<meta property="twitter:description" content="[^"]*" \/>/, `<meta property="twitter:description" content="${description}" />`)
    .replace(/<meta property="twitter:url" content="[^"]*" \/>/, `<meta property="twitter:url" content="${canonical}" />`)
    .replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${canonical}" />`)
    .replace('<div id="root"></div>', fallback);
  if (!html.includes(fallback)) throw new Error(`Could not add initial content for ${page.path}`);
  if (page.noindex) {
    html = html.replace(/<meta name="robots" content="[^"]*" \/>/, '<meta name="robots" content="noindex, nofollow" />');
  }
  if (page.image === null) {
    html = html
      .replace(/^[ \t]*<meta property="(?:og:image(?::[^"]+)?|twitter:image)" content="[^"]*" \/>\n/gm, '')
      .replace('property="twitter:card" content="summary_large_image"', 'property="twitter:card" content="summary"');
  } else if (page.image) {
    const imageUrl = escapeHtml(new URL(page.image, siteUrl).href);
    html = html
      .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${imageUrl}" />`)
      .replace(/<meta property="og:image:width" content="[^"]*" \/>/, `<meta property="og:image:width" content="${page.imageWidth}" />`)
      .replace(/<meta property="og:image:height" content="[^"]*" \/>/, `<meta property="og:image:height" content="${page.imageHeight}" />`)
      .replace(/<meta property="twitter:image" content="[^"]*" \/>/, `<meta property="twitter:image" content="${imageUrl}" />`);
  }
  if (page.template) {
    // One file answers for many addresses, so it can't claim to be any of them.
    html = html
      .replace(/<link rel="canonical" href="[^"]*" \/>\n?/, '')
      .replace(/<meta property="(?:og|twitter):url" content="[^"]*" \/>\n?/g, '');
    if (!page.noindex) html = html.replace(/<meta name="robots" content="[^"]*" \/>\n?/, '');
  }
  if (page.schema) {
    const schema = JSON.stringify(page.schema).replace(/</g, '\\u003c');
    html = html.replace('</head>', `<script type="application/ld+json">${schema}</script>\n</head>`);
  }
  const output = page.file ? resolve(buildDir, page.file) : page.path === '/' ? resolve(buildDir, 'index.html') : resolve(buildDir, page.path.slice(1), 'index.html');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, 'utf8');
}

console.log(`Prepared ${pages.length} public pages with crawlable HTML.`);
