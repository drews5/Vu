# Vocal U web design

The site should feel like a real student music group: polished enough for bookings and donors, but warm, direct, and recognizably collegiate.

## Identity

- Vocal blue: `#91A8C6`
- Navy: `#2E4C6D`
- Menu blue: `#486488`, behind the white text in the site menu. Vocal blue is too light for white text that small.
- White: `#FFFFFF`
- Yearbook Solid for page and section headings on the public site
- DM Sans for body copy, navigation, forms, and controls

Use title or sentence case. Yearbook Solid should stay at its regular weight.

## Interface

- Let group photography carry the visual personality of the public pages.
- Prefer solid color, spacing, and typography over decorative gradients.
- Use rounded corners consistently, usually 12 to 16 pixels.
- Keep shadows light and limited to overlays or hover feedback.
- Use motion only when it clarifies a state change.
- Write specific, conversational copy and avoid generic marketing language.

## Member hub and practice room

Members open these on a phone between classes. White surfaces, navy for the one main action, light blue for the current thing, and nothing that is only decoration.

- Yearbook Solid is for the logo only. Headings are bold DM Sans.
- No photos and no song covers, icons or colors. "Visual" here means a calendar.
- `MonthGrid` is the one calendar, on Home and Schedule. Blue is a rehearsal, coral is a deadline, amber is an event. Schedule opens on the month. Members already subscribe to the group calendar, so there are no add-to-calendar buttons.
- `PlanSongs` is the one way to list what a rehearsal needs. A listed passage opens looping.
- Members rate how a song feels from 1 to 5 with `RatingPicker`. The star is for favorites, and favorites take the place of a queue.
- Songs always open at the beginning. Don't store or show practice positions.
- The song title in the room lists every other song. There is one menu, on the right.
- The player bar holds play, progress, loop, volume, settings and fullscreen. Volume starts at 100%, goes down to 0 and up to 300%. Speed is in settings.
- One blue bar follows the music and lines up with the notes. Add no other bars to the score.
- Reminders leave the page the moment they're marked done. Done reminders, ratings and favorites belong to the account, never one device.
- Signing in is a name and a password. A name nobody has claimed makes the account with the password typed.
- Director tools, including the pitch button, show only while Director tools is on.
- Fullscreen is a music stand. Nothing but the page shows until a tap in the middle. Taps at the sides, arrow keys and page-turn pedals turn it. Controls lie over the page and never move the music.

## Accessibility

- Maintain visible keyboard focus.
- Keep body text at 16 pixels when space allows.
- Give icon-only controls an accessible label.
- Respect reduced-motion preferences.
- Do not place buttons or links inside other interactive elements.
