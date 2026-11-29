const upcomingEvents = [
  {
    slug: 'winter-showcase-2026',
    title: 'Vocal U Winter Showcase',
    date: '2026-12-05T19:00:00-06:00',
    display_time: '7–9 PM',
    location: 'Coffman Theater, Coffman Memorial Union',
    address: '300 Washington Ave SE, Minneapolis, MN 55455',
    description:
      'Join Vocal U A Cappella for our Winter Showcase, featuring Basses Wild A Cappella at the University of Minnesota.',
    image_url: '/og/winter-showcase-2026.jpg',
    tag: 'UPCOMING',
    status: 'Upcoming',
    is_featured: true,
    ticket_link: null,
  },
  {
    slug: 'icca-quarterfinal-2027',
    title: '2027 ICCA Great Lakes Quarterfinal 3',
    date: '2027-02-13T19:00:00-06:00',
    display_time: '7:00 PM CT',
    location: 'Wisconsin Union Theater · Shannon Hall',
    address: '800 Langdon St, Madison, WI 53706',
    description:
      'Vocal U travels to Madison to compete in the 2027 International Championship of Collegiate A Cappella (ICCA) Great Lakes Quarterfinal 3 alongside fellow collegiate groups from across the Midwest.',
    image_url: '/og-image.jpg',
    tag: 'ICCA 2027',
    status: 'Upcoming',
    is_featured: true,
    ticket_link: 'https://www.varsityvocals.com/events/2027-icca-gl-qf3-wisconsin',
  },
];

module.exports = upcomingEvents;

if (require.main === module) {
  require('dotenv').config();
  const { createClient } = require('@jsr/supabase__supabase-js');

  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  supabase
    .from('events')
    .upsert(upcomingEvents, { onConflict: 'slug' })
    .select('slug,title,date,display_time,location,status')
    .then(({ data, error }) => {
      if (error) {
        throw error;
      }

      console.log(`Upserted ${data.length} upcoming events.`);
      for (const event of data) {
        console.log(`- ${event.title}`);
      }
    })
    .catch((error) => {
      console.error(`Could not upsert upcoming events: ${error.message}`);
      process.exitCode = 1;
    });
}
