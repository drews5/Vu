begin;

-- Ensure Wednesday rehearsals are in Ferguson 105
update vu_hub.rehearsals
set room = 'Ferguson 105'
where extract(dow from day) = 3
  and day >= '2026-11-30'
  and not removed
  and room = 'Ferguson 123';

-- Default Music Director Hub pick to Body if not yet configured
insert into vu_hub.hub_config(key, value, updated_at)
values (
  'recommended_song',
  jsonb_build_object(
    'songId', '2acf9ac9-23b6-4bad-86fe-fb1f70c96a1e',
    'songTitle', 'Body',
    'note', '',
    'updatedBy', 'Music Director'
  ),
  now()
)
on conflict (key) do nothing;

-- Expand allowed practice_settings keys to include recent-songs and music-on
create or replace function public.vu_hub_practice(p_token text, p_changes jsonb default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  member_record vu_hub.members := vu_hub.require_member(p_token);
begin
  if p_changes is not null then
    if jsonb_typeof(p_changes) <> 'object' or octet_length(p_changes::text) > 220000 then
      raise sqlstate 'PT400' using message = 'Practice changes are too large.';
    end if;
    insert into vu_hub.practice_settings(member_id, key, value)
    select member_record.id, entry.key, entry.value
    from jsonb_each(p_changes) as entry
    where (entry.key ~ '^(part|speed|last-song|recent-songs|music-on|follow-score|highlight-part|count-in|volume-boost|measure-slider)$'
      or entry.key ~ '^(bookmarks|score-part|sync|cues|offset|star|loop|drawings|note-spots):.+$')
      and char_length(entry.key) <= 480 and octet_length(entry.value::text) <= 30000
    on conflict (member_id, key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('memberId', member_record.id, 'settings', coalesce((
    select jsonb_object_agg(s.key, s.value) from vu_hub.practice_settings s where s.member_id = member_record.id
  ), '{}'::jsonb));
end;
$$;

-- Rehearsal Room usage statistics per member & song
create table if not exists vu_hub.practice_usage (
  member_id uuid not null references vu_hub.members(id) on delete cascade,
  song_id text not null check (char_length(song_id) between 1 and 120),
  total_seconds integer not null default 0 check (total_seconds >= 0),
  audio_seconds integer not null default 0 check (audio_seconds >= 0),
  scroll_seconds integer not null default 0 check (scroll_seconds >= 0),
  sessions integer not null default 0 check (sessions >= 0),
  last_part text,
  last_practiced_at timestamptz not null default now(),
  primary key (member_id, song_id)
);

alter table vu_hub.practice_usage enable row level security;
revoke all on vu_hub.practice_usage from public, anon, authenticated;

create or replace function public.vu_hub_usage_log(
  p_token text,
  p_song text,
  p_seconds integer default 0,
  p_mode text default 'audio',
  p_part text default null,
  p_session boolean default false
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  clean_song text := nullif(btrim(p_song), '');
  clean_seconds integer := greatest(0, least(coalesce(p_seconds, 0), 600));
  add_audio integer := case when coalesce(p_mode, 'audio') = 'audio' then clean_seconds else 0 end;
  add_scroll integer := case when p_mode = 'scroll' then clean_seconds else 0 end;
  add_session integer := case when coalesce(p_session, false) then 1 else 0 end;
  clean_part text := nullif(left(btrim(coalesce(p_part, '')), 60), '');
begin
  if clean_song is null then return; end if;

  insert into vu_hub.practice_usage(
    member_id, song_id, total_seconds, audio_seconds, scroll_seconds, sessions, last_part, last_practiced_at
  )
  values (
    actor.id, clean_song, clean_seconds, add_audio, add_scroll, greatest(1, add_session), clean_part, now()
  )
  on conflict (member_id, song_id) do update set
    total_seconds = vu_hub.practice_usage.total_seconds + clean_seconds,
    audio_seconds = vu_hub.practice_usage.audio_seconds + add_audio,
    scroll_seconds = vu_hub.practice_usage.scroll_seconds + add_scroll,
    sessions = vu_hub.practice_usage.sessions + add_session,
    last_part = coalesce(clean_part, vu_hub.practice_usage.last_part),
    last_practiced_at = now();
end;
$$;

create or replace function public.vu_hub_usage_report(p_token text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  can_view boolean := not actor.member_view and (
    actor.can_manage_roster
    or lower(btrim(actor.name)) in ('maddie olsen', 'gabriel juenemann', 'drew scheid')
  );
  total_secs bigint;
  audio_secs bigint;
  scroll_secs bigint;
  total_sess bigint;
  active_members int;
  week_members int;
  songs_json jsonb;
  members_json jsonb;
begin
  if not can_view then
    raise sqlstate 'PT403' using message = 'Usage stats are restricted to the Music Director and President.';
  end if;

  select
    coalesce(sum(u.total_seconds), 0),
    coalesce(sum(u.audio_seconds), 0),
    coalesce(sum(u.scroll_seconds), 0),
    coalesce(sum(u.sessions), 0),
    count(distinct u.member_id)::int,
    count(distinct u.member_id) filter (where u.last_practiced_at >= now() - interval '7 days')::int
  into total_secs, audio_secs, scroll_secs, total_sess, active_members, week_members
  from vu_hub.practice_usage u
  join vu_hub.members m on m.id = u.member_id and m.active;

  select coalesce(jsonb_agg(row_obj order by (row_obj->>'totalSeconds')::bigint desc), '[]'::jsonb)
  into songs_json
  from (
    select jsonb_build_object(
      'songId', u.song_id,
      'totalSeconds', sum(u.total_seconds),
      'audioSeconds', sum(u.audio_seconds),
      'scrollSeconds', sum(u.scroll_seconds),
      'sessions', sum(u.sessions),
      'memberCount', count(distinct u.member_id),
      'lastPracticedAt', max(u.last_practiced_at)
    ) as row_obj
    from vu_hub.practice_usage u
    join vu_hub.members m on m.id = u.member_id and m.active
    group by u.song_id
  ) s;

  select coalesce(jsonb_agg(row_obj order by (row_obj->>'totalSeconds')::bigint desc, row_obj->>'memberName'), '[]'::jsonb)
  into members_json
  from (
    select jsonb_build_object(
      'memberId', m.id,
      'memberName', m.name,
      'totalSeconds', coalesce(sum(u.total_seconds), 0),
      'audioSeconds', coalesce(sum(u.audio_seconds), 0),
      'scrollSeconds', coalesce(sum(u.scroll_seconds), 0),
      'sessions', coalesce(sum(u.sessions), 0),
      'lastPart', (
        select u2.last_part from vu_hub.practice_usage u2
        where u2.member_id = m.id and u2.last_part is not null
        order by u2.last_practiced_at desc limit 1
      ),
      'lastSongId', (
        select u2.song_id from vu_hub.practice_usage u2
        where u2.member_id = m.id
        order by u2.last_practiced_at desc limit 1
      ),
      'lastPracticedAt', max(u.last_practiced_at)
    ) as row_obj
    from vu_hub.members m
    left join vu_hub.practice_usage u on u.member_id = m.id
    where m.active
    group by m.id, m.name
  ) r;

  return jsonb_build_object(
    'totalSeconds', total_secs,
    'audioSeconds', audio_secs,
    'scrollSeconds', scroll_secs,
    'totalSessions', total_sess,
    'activeMembers', active_members,
    'activeThisWeek', week_members,
    'bySong', songs_json,
    'byMember', members_json
  );
end;
$$;

revoke all on function public.vu_hub_usage_log(text, text, integer, text, text, boolean), public.vu_hub_usage_report(text)
  from public, anon, authenticated;
grant execute on function public.vu_hub_usage_log(text, text, integer, text, text, boolean), public.vu_hub_usage_report(text)
  to anon, authenticated;

notify pgrst, 'reload schema';
commit;
