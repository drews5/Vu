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
- `npm run test:members` runs offline checks for rehearsal targets, dates, song matching, practice history, loops and sync.
- `npm run check` runs TypeScript, the member tests and a full production build.

## Rehearsal release checks

Run the following from a checkout with dependencies installed. The integration tools are optional and don't need production credentials.

```bash
npm install --no-save --package-lock=false playwright@1.57.0 @electric-sql/pglite@0.3.16
npx playwright install chromium
npm run check
npm run test:database
npm run test:engraving
ROOM_EXTENDED=1 npm run test:browser
npm run test:playback
```

- The browser suite uses synthetic accounts, audio, forms and score pages. Set `CHROMIUM_PATH` for an existing Chromium binary, `SHOTS` to capture screenshots or `IDLE_SECONDS=61` to count requests after one minute. Use `EDITION_ONLY=1 node tests/member-smoke.cjs phone` for the cold-open and layout cache tests.
- The playback suite records the piano's real output while the page is made to stall, then fails if any note is missing or more than 6 ms off, including across loops and speed changes.
- The database suite creates disposable PostgreSQL instances and checks member, officer, preview and expired sessions. The engraving suite runs the pinned local engine against a seven-voice fixture. To validate more scores, supply their paths after `npm run test:engraving --`. Keep member media outside the repository.
- The room requests a signed-in snapshot, then uses the selected upload's immutable key and layout to retrieve matching score pages, measure coordinates and piano tracks. The database stores rendered editions privately. An officer publishing a new source starts preparation of both layouts in the background. Keep the tab open while it finishes. Missing caches fall back to the original and the in-browser engine.
- First-page images for the existing catalog are private, optional, and bounded per cold session. Images are matched to the upload key and layout. Data Saver skips them. A replacement upload cannot reuse the old image. Personal annotations have separate storage for each layout, including the original two-system version.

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

The member roster lives in `src/data/memberGroups.json`. Events come from Supabase. Local images in `src/assets` are used when an event has a matching optimized asset.

Static page metadata lives in each page's `Seo` component. The canonical production origin is `https://www.vocalu.org`.

The unlisted `/sing` page handles birthdays and singing telegrams. Former birthday links redirect here. Edit `src/data/repertoire.json` to update both the request form and About page.

`npm run build` also prepares readable initial HTML for the main public routes. Keep the page summaries in `scripts/prerender-public-pages.mjs` aligned with visible site copy when these pages change.

## Contact and song forms

The homepage, contact and song forms use `submitContactMessage` with Formspark. Failed submissions preserve the visitor’s inputs.

FormSubmit may send an activation link to `vocalu@umn.edu` on first submission. Confirm that email to enable delivery. TypeScript, production build, and mocked submission checks do not prove inbox delivery or activation.

## Merch interest

`/merch` is unlisted and noindex, with no links in menus, the footer, sitemap, or public page listings. It collects name, email, and quantities per size and submits to Formspark without leaving the page. The form endpoint is in `src/data/merch.json`. Responses are available in the Formspark dashboard and can be exported for size totals. Failed requests preserve the entered values; success appears only after Formspark accepts the request. No payment is collected. Update the November 11 deadline and December 5 pickup date for future runs.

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

The code is a sign-in credential. Give it to that officer privately. At `/s`, everyone picks their name from the unclaimed list and chooses a password. After that, the name and password are all they use. Passwords are stored as bcrypt hashes, never as text. The database still requires the setup code to claim the roster admin’s own account, and the site has no field for it, so on a fresh database claim that account with `vu_hub_sign_in` in the SQL Editor. Officers can manage voting, rehearsals, and resource links. Only the roster admin can change roster entries or reset passwords. **Demos** gives officers local practice versions of voting and rehearsal editing. Keep the destination's own permissions in place. **New code** replaces an old code without creating a second ballot for the same member.

Officers set the submission limit and voting time. Members submit a YouTube link and two start times for each song, with optional notes and lyric excerpts. At rehearsal one host starts the live vote. Each song uses two 15-second clips followed by a timed Yes / No / Maybe vote. The host reviews the tally and chooses a pile. Later rounds start with Maybe selected, and the host can select other songs or add a new one. YouTube captions are enabled when available. The live player has manual playback and voting controls for videos that are blocked from embedding or autoplay.

**Member view** is stored on the officer account. It displays the same rehearsal voting screen used by members. Home shows the month, the next rehearsal and its songs. Open song submissions, active merch interest and officer-added reminders appear at the top until the member marks them done.

Sessions stay signed in on the same browser until sign-out or an officer password reset. Favorites, 1 to 5 song ratings, finished reminders, bookmarks, saved loop ranges, score settings, and practice preferences are saved to the member account. Existing local settings are imported once when a member first opens the rehearsal room on that browser. Songs always open at the beginning.

### Practice piano

- `src/rehearsal/pianoEngine.ts` plays the score's notes on one `AudioContext` clock, scheduled 1.5 seconds ahead. Notes, loop turns, count-in and metronome share that timeline. Don't move any of them to timers or animation frames, and don't sync the piano to an `<audio>` element.
- The recordings in `public/practice/piano-ms1` are MuseScore's own grand piano (MS Basic). Recreate them with `scripts/render-musescore-piano.py`. They are cached for a year, so a changed set needs a new folder name.
- `partBalance` in `practiceAudio.ts` holds the group's mix for part tracks: own part +10 dB, soloist -5, everyone else -10. The full mix is flat with the solo at +5. The room's default mix and the tracks made at upload both use it.

- Hairpins come from the `.mscz` file (`readHairpins` in `museScore.ts`) and are applied by `swells.ts`, including to tracks rendered at upload. `tests/piano-dynamics.cjs` measures the sound and `tests/score-follow.cjs` compares both hairpins and the playhead with MuseScore’s own engine.
- `noteColumns.ts` reads where the notes are drawn on the page, and the playhead moves between those points.

### Rehearsal tools

- Include song titles and ranges in schedule notes, e.g. `Body m. 3–5 + Cure for Me mm. 16–32`. The song link opens the marked range as a loop. Bookmarks and hand-drawn circles stay separate from shared director notes.
- The schedule uses Minneapolis time and opens on the month.
- The media catalog is held in memory for up to 30 seconds per session. Publishing, deleting and signing out invalidate it. The dashboard requests a limited settings projection. The practice room requests the full account profile.
- The `repair_hub_practice` migration works with the deployed member schema and the November 30 migrations. It adds shared director data, an atomic recap append, form removal, role-checked rehearsal reports and smaller practice sync responses. It does not seed a pick or rewrite rehearsal dates. Keep the usage report’s officer allowlist aligned with the president and music director roles in `src/data/memberDetails.json` when leadership changes. The report summarizes existing synced practice counters, which may be incomplete for offline members.
- After changing any of these tools, run `npm run check`. Test a member account and officer preview, return to the hub after changing songs, and verify both score rendering and loop endpoints on a phone.
