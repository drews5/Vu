-- One authenticated snapshot for either entry point. Existing RPCs stay
-- available to older clients and for individual reads, writes and voting.
-- The live project already has this table from the Dec 2 removal migration.
-- Ensure the same shape on installations built from the older checked-in SQL.
do $setup$
begin
  if to_regclass('vu_hub.removed_practice_songs') is null then
    create table vu_hub.removed_practice_songs (
      song_id text primary key check (length(song_id) between 1 and 200),
      removed_at timestamptz not null default now()
    );
    alter table vu_hub.removed_practice_songs enable row level security;
    revoke all on vu_hub.removed_practice_songs from public, anon, authenticated;
  end if;
end;
$setup$;

-- The schema is private. Verify the opaque member session before any data
-- access and project public fields explicitly, never the underlying rows.
create or replace function vu_hub.member_bootstrap(p_token text, p_view text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  dashboard boolean := p_view = 'hub';
  staff boolean := actor.role = 'officer' and not actor.member_view;
  profile jsonb;
  bookmarks jsonb;
begin
  if p_view is null or p_view not in ('hub', 'practice') then
    raise sqlstate 'PT400' using message = 'Choose the member hub or practice room.';
  end if;

  select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb)
  into profile
  from vu_hub.practice_settings s
  where s.member_id = actor.id and (
    not dashboard or s.key in ('part', 'last-song', 'recent-songs', 'score-part:recent-songs', 'score-part:queue', 'score-part:queue-active')
    or s.key like 'star:%'
  );

  if dashboard then
    -- Use the existing per-member index to pick up to three recent songs.
    -- Send compact cues only. Personal notes, ink and mixer data stay in the reader.
    with history as (
      select id, min(ord) as rank
      from jsonb_array_elements_text(
        jsonb_build_array(profile->>'last-song') ||
        case when jsonb_typeof(profile->'recent-songs') = 'array' then profile->'recent-songs' else '[]'::jsonb end ||
        case when jsonb_typeof(profile->'score-part:recent-songs') = 'array' then profile->'score-part:recent-songs' else '[]'::jsonb end
      ) with ordinality as recent(id, ord)
      where ord <= 25 and length(id) between 1 and 200
      group by id
    ), recent_songs as (
      select s.key, s.value
      from history h join vu_hub.practice_settings s
        on s.member_id = actor.id and s.key = 'bookmarks:' || h.id
      where jsonb_typeof(s.value) = 'array' and s.value <> '[]'::jsonb
      order by h.rank limit 3
    )
    select coalesce(jsonb_object_agg(r.key, cues.items), '{}'::jsonb)
    into bookmarks
    from recent_songs r cross join lateral (
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'time', b.item->'time',
        'label', left(b.item->>'label', 120),
        'measure', case when b.item->>'measure' ~ '^[1-9][0-9]{0,5}$' then (b.item->>'measure')::int end
      )) order by b.ord) as items
      from jsonb_array_elements(r.value) with ordinality as b(item, ord)
      where b.ord <= 8 and jsonb_typeof(b.item->'time') = 'number'
    ) cues
    where cues.items is not null;
    profile := profile || bookmarks;
  end if;

  return jsonb_build_object(
    'hub', jsonb_build_object(
      'member', jsonb_build_object('id', actor.id, 'name', actor.name, 'role', actor.role,
        'canManageRoster', actor.can_manage_roster, 'memberView', actor.member_view),
      'resources', case when dashboard then coalesce((
        select jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'detail', r.detail, 'url', r.url)
          order by r.created_at, r.id)
        from vu_hub.resources r where r.active
      ), '[]'::jsonb) else '[]'::jsonb end,
      'people', case when dashboard and staff and actor.can_manage_roster then coalesce((
        select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'active', m.active)
          order by m.active desc, lower(m.name), m.id) from vu_hub.members m
      ), '[]'::jsonb) end
    ),
    'practice', jsonb_build_object('memberId', actor.id, 'settings', profile),
    'rehearsals', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'day', r.day, 'time', r.time_label,
        'room', r.room, 'targets', r.targets) order by r.day, r.id)
      from vu_hub.rehearsals r where not r.removed
    ), '[]'::jsonb),
    'forms', case when dashboard then coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'label', f.label, 'url', f.url, 'open', f.is_open)
        order by f.created_at, f.id)
      from vu_hub.form_banners f where f.is_open or staff
    ), '[]'::jsonb) else '[]'::jsonb end,
    'recommended', (select c.value from vu_hub.hub_config c where c.key = 'recommended_song'),
    'removedSongIds', coalesce((
      select jsonb_agg(d.song_id order by d.song_id) from vu_hub.removed_practice_songs d
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.vu_hub_bootstrap(p_token text, p_view text default 'hub')
returns jsonb language sql stable security invoker set search_path = ''
return vu_hub.member_bootstrap(p_token, p_view);

revoke all on function public.vu_hub_bootstrap(text, text), vu_hub.member_bootstrap(text, text)
  from public, anon, authenticated;
grant execute on function public.vu_hub_bootstrap(text, text), vu_hub.member_bootstrap(text, text)
  to anon, authenticated;

-- Keep existing small-setting and batch limits. Only structured ink can
-- exceed 30 KB, so a dense marked score need not lose its oldest strokes.
create or replace function vu_hub.sync_practice(p_token text, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  accepted jsonb;
begin
  -- Keep the legacy small dashboard response and allow queued songs.
  if p_changes = '{"__hubOnly":true}'::jsonb then
    return jsonb_build_object('memberId', actor.id, 'settings', coalesce((
      select jsonb_object_agg(s.key, s.value)
      from vu_hub.practice_settings s where s.member_id = actor.id
        and (s.key in ('part','last-song','recent-songs','score-part:recent-songs','score-part:queue', 'score-part:queue-active') or s.key like 'star:%')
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
      and char_length(e.key) <= 480
      and octet_length(e.value::text) <= case
        when e.key like 'cues:_%' and jsonb_typeof(e.value->'strokes') = 'array' then 180000
        else 30000 end;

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

-- Keep the short constraint replacement last. The new rule is strictly
-- wider, and a busy writer should cause a retry instead of a long wait.
set local lock_timeout = '2s';
alter table vu_hub.practice_settings
  drop constraint practice_settings_value_check,
  add constraint practice_settings_value_check check (
    octet_length(value::text) <= case
      when key like 'cues:_%' and jsonb_typeof(value->'strokes') = 'array' then 180000
      else 30000 end
  );

notify pgrst, 'reload schema';
