-- Reconcile deployments with just the November 28 member APIs as well as
-- databases that already include the November 30 tables. No schedule edits,
-- default recommendations, historical imports, or new activity logs.
-- All access uses the existing member session, including officer preview mode.

-- Allow officers to delete/remove form banners in vu_hub_forms
create or replace function vu_hub.manage_forms(p_token text, p_action text default 'list', p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  can_edit boolean := actor.role = 'officer' and not actor.member_view;
  banner_id uuid;
begin
  if p_action = 'save' then
    if not can_edit then raise sqlstate 'PT403' using message = 'Only officers can update forms.'; end if;
    banner_id := (p_data->>'id')::uuid;
    if banner_id is null then
      insert into vu_hub.form_banners(label, url, is_open)
      values (btrim(p_data->>'label'), btrim(p_data->>'url'), coalesce((p_data->>'open')::boolean, true));
    else
      update vu_hub.form_banners
      set label = btrim(p_data->>'label'),
          url = btrim(p_data->>'url'),
          is_open = coalesce((p_data->>'open')::boolean, false)
      where id = banner_id;
      if not found then raise sqlstate 'PT404' using message = 'That form could not be found.'; end if;
    end if;
  elsif p_action = 'remove' then
    if not can_edit then raise sqlstate 'PT403' using message = 'Only officers can remove forms.'; end if;
    banner_id := (p_data->>'id')::uuid;
    delete from vu_hub.form_banners where id = banner_id;
    if not found then raise sqlstate 'PT404' using message = 'That form could not be found.'; end if;
  elsif p_action is distinct from 'list' then
    raise sqlstate 'PT400' using message = 'Unknown form action.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'url', url, 'open', is_open) order by created_at, id)
    from vu_hub.form_banners
    where is_open or can_edit
  ), '[]'::jsonb);
exception when check_violation or not_null_violation or invalid_text_representation then
  raise sqlstate 'PT400' using message = 'Enter a form name and its HTTPS link.';
end;
$$;

-- Old clients receive the whole profile. New ones can request just what the
-- server accepted, so moving a mixer slider doesn't download every score.
create or replace function vu_hub.sync_practice(p_token text, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  accepted jsonb;
begin
  -- The dashboard needs no ink, bookmarks, per-song mixer or usage payloads.
  if p_changes = '{"__hubOnly":true}'::jsonb then
    return jsonb_build_object('memberId', actor.id, 'settings', coalesce((
      select jsonb_object_agg(s.key, s.value)
      from vu_hub.practice_settings s where s.member_id = actor.id
        and (s.key in ('part','last-song','recent-songs','score-part:recent-songs') or s.key like 'star:%')
    ), '{}'::jsonb));
  end if;

  if p_changes is not null then
    if jsonb_typeof(p_changes) <> 'object' or octet_length(p_changes::text) > 220000 then
      raise sqlstate 'PT400' using message = 'Practice changes are too large.';
    end if;
    select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) into accepted
    from jsonb_each(p_changes) e
    where (e.key in ('part','speed','last-song','recent-songs','music-on','follow-score',
                     'highlight-part','count-in','volume-boost','measure-slider')
      or e.key ~ '^(bookmarks|score-part|sync|cues|offset|star|loop|drawings|note-spots):.+$')
      and char_length(e.key) <= 480 and octet_length(e.value::text) <= 30000;

    -- Keep a consistent lock order across tabs. Skip no-op rewrites.
    insert into vu_hub.practice_settings as saved (member_id, key, value)
      select actor.id, e.key, e.value from jsonb_each(accepted) e order by e.key
      on conflict (member_id, key) do update set value = excluded.value
      where saved.value is distinct from excluded.value;

    if p_changes->'__ackOnly' = 'true'::jsonb then
      return jsonb_build_object('memberId', actor.id, 'settings', accepted);
    end if;
  end if;
  return jsonb_build_object('memberId', actor.id, 'settings', coalesce((
    select jsonb_object_agg(s.key, s.value)
    from vu_hub.practice_settings s where s.member_id = actor.id
  ), '{}'::jsonb));
end;
$$;

-- Append on the server so an old player tab can't roll back an edited date,
-- room or rehearsal plan. Reject removed dates and oversized notes intact.
create or replace function vu_hub.append_recap(p_token text, p_id uuid, p_text text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
begin
  if actor.role <> 'officer' or actor.member_view then
    raise sqlstate 'PT403' using message = 'Only officers can post recaps.';
  end if;
  if nullif(btrim(p_text), '') is null then
    raise sqlstate 'PT400' using message = 'Enter a rehearsal recap.';
  end if;
  update vu_hub.rehearsals
  set targets = concat_ws(E'\n\n', nullif(btrim(targets), ''), 'MD Recap: ' || btrim(p_text))
  where id = p_id and not removed;
  if not found then raise sqlstate 'PT404' using message = 'That rehearsal is no longer available.'; end if;
exception when check_violation then
  raise sqlstate 'PT400' using message = 'Shorten the recap or edit the notes in Schedule.';
end;
$$;

create or replace function public.vu_hub_append_recap(p_token text, p_id uuid, p_text text)
returns void language sql security invoker set search_path = ''
return vu_hub.append_recap(p_token, p_id, p_text);

revoke all on function vu_hub.append_recap(text, uuid, text), public.vu_hub_append_recap(text, uuid, text) from public;
grant execute on function vu_hub.append_recap(text, uuid, text), public.vu_hub_append_recap(text, uuid, text) to anon, authenticated;

-- Shared MD recommended song & song notes/marks persistence across all members
create table if not exists vu_hub.hub_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists vu_hub.md_songs (
  song_id text primary key check (char_length(song_id) between 1 and 120),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) <= 60000),
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table vu_hub.hub_config enable row level security;
alter table vu_hub.md_songs enable row level security;
revoke all on vu_hub.hub_config, vu_hub.md_songs from public, anon, authenticated;

create or replace function vu_hub.director_song(
  p_token text,
  p_action text default 'get',
  p_song text default null,
  p_data jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  can_edit boolean := actor.role = 'officer' and not actor.member_view;
  rec_val jsonb;
  song_val jsonb;
begin
  if char_length(btrim(p_song)) > 120 or jsonb_typeof(p_data) is distinct from 'object'
     or octet_length(p_data::text) > 60000 then
    raise sqlstate 'PT400' using message = 'Check the song ID and the length of your notes.';
  end if;

  if p_action = 'recommend' then
    if not can_edit then raise sqlstate 'PT403' using message = 'Only officers or directors can set the recommended song.'; end if;
    if p_song is null or btrim(p_song) = '' then
      delete from vu_hub.hub_config where key = 'recommended_song';
    else
      insert into vu_hub.hub_config(key, value, updated_at)
      values (
        'recommended_song',
        jsonb_build_object(
          'songId', btrim(p_song),
          'songTitle', coalesce(nullif(btrim(p_data->>'songTitle'), ''), ''),
          'note', coalesce(nullif(btrim(p_data->>'note'), ''), ''),
          'updatedBy', actor.name
        ),
        now()
      )
      on conflict (key) do update set value = excluded.value, updated_at = now();
    end if;
  elsif p_action = 'saveSong' then
    if not can_edit then raise sqlstate 'PT403' using message = 'Only officers or directors can save shared MD notes.'; end if;
    if p_song is null or btrim(p_song) = '' then raise sqlstate 'PT400' using message = 'Song ID is required.'; end if;
    insert into vu_hub.md_songs(song_id, data, updated_by, updated_at)
    values (btrim(p_song), p_data, actor.name, now())
    on conflict (song_id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = now();
  elsif p_action is distinct from 'get' then
    raise sqlstate 'PT400' using message = 'Unknown MD action.';
  end if;

  select value into rec_val from vu_hub.hub_config where key = 'recommended_song';
  if p_song is not null and btrim(p_song) <> '' then
    select data into song_val from vu_hub.md_songs where song_id = btrim(p_song);
  end if;

  return jsonb_build_object(
    'recommendedSong', rec_val,
    'mdData', song_val
  );
end;
$$;

-- Per-member reads use the existing (member_id, key) primary key. Officer
-- queries filter by setting key across the whole active roster.
create index if not exists vu_practice_key_member on vu_hub.practice_settings (key, member_id);

-- Use the account copy of note circles when present (including an empty
-- list after a deletion). Older profiles only have the note-spots key.
create or replace function vu_hub.problem_areas(p_token text, p_song text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  song text := btrim(p_song);
  result jsonb;
begin
  if actor.role <> 'officer' or actor.member_view then
    raise sqlstate 'PT403' using message = 'Only officers can see problem areas.';
  end if;

  with settings as (
    select s.member_id, s.key, s.value, s.key = 'bookmarks:' || song as flag
    from vu_hub.practice_settings s
    join vu_hub.members m on m.id = s.member_id and m.active
    where s.key in ('bookmarks:' || song, 'offset:' || song, 'note-spots:' || song)
      and jsonb_typeof(s.value) = 'array'
  ), chosen as (
    select distinct on (member_id, flag) member_id, flag, value
    from settings
    order by member_id, flag, (key = 'offset:' || song) desc
  ), points as (
    select member_id, flag,
      case when entry->>'measure' ~ '^[1-9][0-9]{0,5}$' then (entry->>'measure')::int end as measure,
      case when entry->>'page' ~ '^[1-9][0-9]{0,4}$' then (entry->>'page')::int end as page,
      case when jsonb_typeof(entry->'x') = 'number' then (entry->>'x')::numeric end as x,
      case when jsonb_typeof(entry->'y') = 'number' then (entry->>'y')::numeric end as y
    from chosen cross join lateral jsonb_array_elements(value) as a(entry)
  ), marks as (
    select * from points
    where (flag and measure is not null)
       or (not flag and page is not null and x between 0 and 1 and y between 0 and 1)
  ), counts as (
    select measure, count(*) filter (where flag) as flags,
      count(*) filter (where not flag) as circles, count(*) as total
    from marks where measure is not null group by measure
  )
  select jsonb_build_object(
    'memberCount', (select count(distinct member_id) from marks),
    'measures', coalesce((select jsonb_agg(to_jsonb(c) order by c.total desc, c.measure) from counts c), '[]'::jsonb),
    'spots', coalesce((select jsonb_agg(jsonb_build_object(
      'page', page, 'x', round(x, 4), 'y', round(y, 4), 'measure', measure
    ) order by page, y, x) from marks where not flag), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- Summarize existing synced counters in one pass. Do not record another
-- stream of usage events. Older device-wide caches with another member's
-- name are ignored. Only the roster supplies identity and access rights.
create or replace function vu_hub.practice_summary(p_token text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  result jsonb;
begin
  -- Keep in sync with the president and music directors in memberDetails.
  if actor.member_view or actor.role <> 'officer'
     or lower(btrim(actor.name)) not in ('maddie olsen', 'gabriel juenemann', 'drew scheid') then
    raise sqlstate 'PT403' using message = 'Only the president and music directors can see usage stats.';
  end if;

  with roster as (
    select id, name from vu_hub.members where active
  ), counters as (
    select s.member_id, song.key as song_id,
      case when song.value->>'audioSeconds' ~ '^[0-9]{1,9}$' then (song.value->>'audioSeconds')::int else 0 end as audio,
      case when song.value->>'scrollSeconds' ~ '^[0-9]{1,9}$' then (song.value->>'scrollSeconds')::int else 0 end as silent,
      case when song.value->>'sessions' ~ '^[0-9]{1,9}$' then (song.value->>'sessions')::int else 0 end as sessions,
      case when song.value->>'lastAt' ~ '^[0-9]{13}$' then to_timestamp((song.value->>'lastAt')::bigint / 1000.0) end as seen,
      case when jsonb_typeof(song.value->'lastPart') = 'string' then left(song.value->>'lastPart', 60) end as part
    from vu_hub.practice_settings s join roster r on r.id = s.member_id
    cross join lateral jsonb_each(case when jsonb_typeof(s.value->'songs') = 'object'
      then s.value->'songs' else '{}'::jsonb end) song
    where s.key = 'score-part:usage-v1' and char_length(song.key) between 1 and 200
      and lower(btrim(s.value->>'memberName')) = lower(btrim(r.name))
  ), stats as (
    select *, audio + silent as seconds,
      case when seen <= now() + interval '5 minutes' then seen end as last_at
    from counters where audio + silent > 0 or sessions > 0
  ), songs as (
    select song_id as "songId", sum(seconds) as "totalSeconds", sum(audio) as "audioSeconds",
      sum(silent) as "scrollSeconds", sum(sessions) as sessions,
      count(*) as "memberCount", max(last_at) as "lastPracticedAt"
    from stats group by song_id
  ), people as (
    select r.id as "memberId", r.name as "memberName",
      coalesce(sum(seconds), 0) as "totalSeconds", coalesce(sum(audio), 0) as "audioSeconds",
      coalesce(sum(silent), 0) as "scrollSeconds", coalesce(sum(sessions), 0) as sessions,
      (array_agg(part order by last_at desc nulls last, song_id) filter (where part is not null))[1] as "lastPart",
      (array_agg(song_id order by last_at desc nulls last, song_id))[1] as "lastSongId",
      max(last_at) as "lastPracticedAt"
    from roster r left join stats on r.id = member_id group by r.id, r.name
  )
  select jsonb_build_object(
    'totalSeconds', coalesce(sum(seconds), 0), 'audioSeconds', coalesce(sum(audio), 0),
    'scrollSeconds', coalesce(sum(silent), 0), 'totalSessions', coalesce(sum(sessions), 0),
    'activeMembers', count(distinct member_id),
    'activeThisWeek', count(distinct member_id) filter (where last_at >= now() - interval '7 days'),
    'bySong', coalesce((select jsonb_agg(to_jsonb(s) order by s."totalSeconds" desc, s."songId") from songs s), '[]'::jsonb),
    'byMember', coalesce((select jsonb_agg(to_jsonb(p) order by p."totalSeconds" desc, p."memberName") from people p), '[]'::jsonb)
  ) into result from stats;
  return result;
end;
$$;

-- Keep privileged logic in the private schema. SQL-standard RETURN binds
-- each function at creation time, so callers need no schema or table access.
create or replace function public.vu_hub_forms(p_token text, p_action text default 'list', p_data jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = ''
return vu_hub.manage_forms(p_token, p_action, p_data);

create or replace function public.vu_hub_practice(p_token text, p_changes jsonb default null)
returns jsonb language sql security invoker set search_path = ''
return vu_hub.sync_practice(p_token, p_changes);

create or replace function public.vu_hub_md_song(p_token text, p_action text default 'get', p_song text default null, p_data jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = ''
return vu_hub.director_song(p_token, p_action, p_song, p_data);

create or replace function public.vu_hub_problem_areas(p_token text, p_song text)
returns jsonb language sql stable security invoker set search_path = ''
return vu_hub.problem_areas(p_token, p_song);

create or replace function public.vu_hub_usage_report(p_token text)
returns jsonb language sql stable security invoker set search_path = ''
return vu_hub.practice_summary(p_token);

revoke all on function
  vu_hub.manage_forms(text, text, jsonb), public.vu_hub_forms(text, text, jsonb),
  vu_hub.sync_practice(text, jsonb), public.vu_hub_practice(text, jsonb),
  vu_hub.director_song(text, text, text, jsonb), public.vu_hub_md_song(text, text, text, jsonb),
  vu_hub.problem_areas(text, text), public.vu_hub_problem_areas(text, text),
  vu_hub.practice_summary(text), public.vu_hub_usage_report(text)
from public, anon, authenticated;

grant execute on function
  vu_hub.manage_forms(text, text, jsonb), public.vu_hub_forms(text, text, jsonb),
  vu_hub.sync_practice(text, jsonb), public.vu_hub_practice(text, jsonb),
  vu_hub.director_song(text, text, text, jsonb), public.vu_hub_md_song(text, text, text, jsonb),
  vu_hub.problem_areas(text, text), public.vu_hub_problem_areas(text, text),
  vu_hub.practice_summary(text), public.vu_hub_usage_report(text)
to anon, authenticated;

notify pgrst, 'reload schema';
