# Vocal U website

The official website for Vocal U A Cappella at the University of Minnesota.

## Stack

- React and TypeScript
- Vite and Tailwind CSS
- Supabase for members, events, and audition slots
- Vercel for hosting and analytics

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and add the public Supabase project values.
3. Start the site with `npm run dev`.

Never commit `.env` or a Supabase service-role key. The service-role key is only for trusted server-side maintenance and is not used by the website.

## Checks

- `npm run typecheck` checks TypeScript.
- `npm run build` generates the sitemap and creates a production build in `build/`.

## Audition signup notifications

Audition signup and cancellation emails are sent from the Supabase Edge Function at
`supabase/functions/audition-notify`. The database trigger in
`supabase/migrations/20260908010000_audition_email_notifications.sql` calls that
function only after a reservation actually changes in `public.auditions`.

Set these Supabase Edge Function secrets:

```bash
supabase secrets set RESEND_API_KEY=re_...
supabase secrets set AUDITION_NOTIFY_TO=you@example.com
supabase secrets set AUDITION_NOTIFY_FROM="Vocal U Auditions <auditions@vocalu.org>"
supabase secrets set AUDITION_WEBHOOK_SECRET=<long-random-secret>
```

Deploy the function without JWT verification because the database trigger
authenticates with `AUDITION_WEBHOOK_SECRET`:

```bash
supabase functions deploy audition-notify --no-verify-jwt
```

After the function is deployed, configure the database trigger:

```sql
alter database postgres set app.audition_notify_url = 'https://<project-ref>.supabase.co/functions/v1/audition-notify';
alter database postgres set app.audition_webhook_secret = '<same long-random-secret>';
select pg_reload_conf();
```

Resend requires `AUDITION_NOTIFY_FROM` to use a verified sending domain before
production delivery. For quick testing, use the sender address Resend allows on
your account.

## Content

Update the roster in `src/data/memberGroups.json` and roles, majors, and school years in `src/data/memberDetails.json`. The season label and audition copy live in `src/data/siteContent.json`. Season photos used in page headers are in `src/assets/season-2026-27`, and the Media gallery uses `public/photos/2026-27`.

Events come from Supabase, with the current showcase in `src/data/currentShowcase.json`. Local images in `src/assets` are used when an event has a matching optimized asset.

Static page metadata lives in each page's `Seo` component. The canonical production origin is `https://www.vocalu.org`.

Birthday songs live in the native React page at `src/pages/Birthday.tsx`, with offer copy in `src/data/birthday.json`. It shares the site fonts, navigation shell, and transitions. The page is unlisted: open `/birthday` directly. It is excluded from menus, page promotions, the sitemap, and public page listings, and carries `noindex` metadata in both initial HTML and React. Requests submit through FormSubmit on the site and require a reply from Vocal U to confirm availability and payment. `/birthdays` and the former `/birthday.html` address redirect to `/birthday`.

`npm run build` also prepares readable initial HTML for the main public routes. Keep the page summaries in `scripts/prerender-public-pages.mjs` aligned with visible site copy when these pages change.

## Contact and birthday forms

The homepage contact form, contact page, and birthday request form share `submitContactMessage` in `src/utils/contact.ts`. They POST JSON to `https://formsubmit.co/ajax/vocalu@umn.edu` and show success only when both the HTTP response and FormSubmit success flag confirm acceptance. Sender email is included as Reply-To. Failed submissions preserve the visitor's inputs.

FormSubmit may send an activation link to `vocalu@umn.edu` on first submission. Confirm that email to enable delivery. TypeScript, production build, and mocked submission checks do not prove inbox delivery or activation.

## Merch interest

`/merch` is unlisted and noindex, with no links in menus, the footer, sitemap, or public page listings. It collects name, email, and quantities per size and submits to Formspark without leaving the page. The endpoint, deadline, and pickup details are in `src/data/merch.json`. Responses are available in the Formspark dashboard and can be exported for size totals. Failed requests preserve the entered values and success appears after Formspark accepts the request. No payment is collected.

## Member Hub

The public site links to `/s` in the footer. The hub uses the existing site's Supabase project and does not require Vercel environment changes. Apply the member hub migrations before issuing the first officer setup code. From the Supabase SQL Editor, a project owner can run the following once to issue the first officer code. Replace the name with the officer's name before running it.

```sql
with new_code as (
  select replace(gen_random_uuid()::text, '-', '') as code
), officer as (
  insert into vu_hub.members (name, role, code_hash)
  select 'First Officer', 'officer', sha256(convert_to(code, 'UTF8')) from new_code
  where not exists (select 1 from vu_hub.members)
  returning id
)
select new_code.code from new_code cross join officer;
```

The code is a sign-in credential. Give it to that officer privately. Drew selects his name at `/s`, enters the initial roster-admin setup code if starting from a fresh database, and chooses a password. Members and other officers select their names and set a password. Officers can manage voting, rehearsals, and resource links. Only the roster admin can change roster entries or reset passwords. **Demos** gives officers local practice versions of voting and rehearsal editing. Keep the destination's own permissions in place. **New code** replaces an old code without creating a second ballot for the same member.

Officers set the submission limit and voting time. Members submit a YouTube link and two start times for each song, with optional notes and lyric excerpts. At rehearsal one host starts the live vote. Each song uses two 15-second clips followed by a timed Yes / No / Maybe vote. The host reviews the tally and chooses a pile. Later rounds start with Maybe selected, and the host can select other songs or add a new one. YouTube captions are enabled when available. The live player has manual playback and voting controls for videos that are blocked from embedding or autoplay.

**Member view** is stored on the officer account. It displays the same rehearsal voting screen used by members. The overview keeps the rehearsal room and schedule in the two-button menu. Open song submissions, active merch interest, and officer-added forms appear above the page heading.

Sessions stay signed in on the same browser until sign-out or an officer password reset. From the rehearsal room, starred songs, bookmarks, loops, score settings, and practice preferences are saved to the member account. Existing local settings are imported once when a member first opens the rehearsal room on that browser. Playback position is saved on the device.
