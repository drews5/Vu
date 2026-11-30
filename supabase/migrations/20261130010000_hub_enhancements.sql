begin;

-- Move upcoming Wednesday rehearsals from Ferguson 123 to Ferguson 105
update vu_hub.rehearsals
set room = 'Ferguson 105'
where extract(dow from day) = 3
  and day >= '2026-11-30'
  and not removed
  and room = 'Ferguson 123';

-- Ensure core quick links exist in vu_hub.resources for officers to manage
insert into vu_hub.resources (label, detail, url)
select v.label, '', v.url
from (values
  ('Main site', 'https://www.vocalu.org'),
  ('Vocal U Drive', 'https://drive.google.com/drive/folders/1whktwFavjbr8B3g6mcBTUxl_olFeNT3x'),
  ('GopherLink', 'https://gopherlink.umn.edu/organization/vocalu'),
  ('Anonymous feedback form', 'https://docs.google.com/forms/d/e/1FAIpQLSdAybxoPSKkR7z3fq6JLU3IhciXOwM54ozL5Bg8lh2EwhE2Ww/viewform?usp=sharing&ouid=118017240614601886398')
) as v(label, url)
where not exists (
  select 1 from vu_hub.resources r
  where r.active and r.url = v.url
);

-- Allow officers to delete/remove form banners in vu_hub_forms
create or replace function public.vu_hub_forms(p_token text, p_action text default 'list', p_data jsonb default '{}'::jsonb)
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
  elsif p_action <> 'list' then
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

-- Expand allowed practice_settings keys for drawings, spots, volume, and measure slider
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
    where (entry.key ~ '^(part|speed|last-song|follow-score|highlight-part|count-in|volume-boost|measure-slider)$'
      or entry.key ~ '^(bookmarks|score-part|sync|cues|offset|star|loop|drawings|note-spots):.+$')
      and char_length(entry.key) <= 480 and octet_length(entry.value::text) <= 30000
    on conflict (member_id, key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('memberId', member_record.id, 'settings', coalesce((
    select jsonb_object_agg(s.key, s.value) from vu_hub.practice_settings s where s.member_id = member_record.id
  ), '{}'::jsonb));
end;
$$;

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

create or replace function public.vu_hub_md_song(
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
    values (btrim(p_song), coalesce(p_data, '{}'::jsonb), actor.name, now())
    on conflict (song_id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = now();
  elsif p_action <> 'get' then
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

-- Aggregated anonymized problem-area heatmap (flags + circles) for Music Directors & Officers
create or replace function public.vu_hub_problem_areas(p_token text, p_song text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  can_view boolean := actor.role = 'officer' and not actor.member_view;
  measures_json jsonb;
  spots_json jsonb;
  member_count int;
begin
  if not can_view then
    raise sqlstate 'PT403' using message = 'Problem area heatmap is only available to music directors and officers.';
  end if;
  if p_song is null or btrim(p_song) = '' then
    return jsonb_build_object('measures', '[]'::jsonb, 'spots', '[]'::jsonb, 'memberCount', 0);
  end if;

  with active_members as (
    select id from vu_hub.members where active
  ),
  flag_rows as (
    select
      ps.member_id,
      (elem->>'measure')::int as measure
    from vu_hub.practice_settings ps
    join active_members am on am.id = ps.member_id
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(ps.value) = 'array' then ps.value else '[]'::jsonb end
    ) as elem
    where ps.key = 'bookmarks:' || btrim(p_song)
      and (elem->>'measure') ~ '^\d+$'
      and (elem->>'measure')::int > 0
  ),
  spot_rows as (
    select
      ps.member_id,
      case when (elem->>'measure') ~ '^\d+$' then (elem->>'measure')::int else null end as measure,
      case when (elem->>'page') ~ '^\d+$' then (elem->>'page')::int else 1 end as page,
      case when (elem->>'x') ~ '^[0-9.]+$' then (elem->>'x')::double precision else null end as x,
      case when (elem->>'y') ~ '^[0-9.]+$' then (elem->>'y')::double precision else null end as y
    from vu_hub.practice_settings ps
    join active_members am on am.id = ps.member_id
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(ps.value) = 'array' then ps.value else '[]'::jsonb end
    ) as elem
    where ps.key in ('offset:' || btrim(p_song), 'note-spots:' || btrim(p_song))
  ),
  measure_counts as (
    select
      m.measure,
      coalesce(sum(m.flag_hit), 0)::int as flags,
      coalesce(sum(m.circle_hit), 0)::int as circles,
      (coalesce(sum(m.flag_hit), 0) + coalesce(sum(m.circle_hit), 0))::int as total
    from (
      select measure, 1 as flag_hit, 0 as circle_hit from flag_rows
      union all
      select measure, 0 as flag_hit, 1 as circle_hit from spot_rows where measure is not null
    ) m
    group by m.measure
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object('measure', measure, 'flags', flags, 'circles', circles, 'total', total) order by total desc, measure)
      from measure_counts
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('page', page, 'x', round(x::numeric, 4), 'y', round(y::numeric, 4), 'measure', measure))
      from spot_rows where x is not null and y is not null
    ), '[]'::jsonb),
    (select count(distinct member_id)::int from (
      select member_id from flag_rows
      union
      select member_id from spot_rows
    ) u)
  into measures_json, spots_json, member_count;

  return jsonb_build_object(
    'measures', coalesce(measures_json, '[]'::jsonb),
    'spots', coalesce(spots_json, '[]'::jsonb),
    'memberCount', coalesce(member_count, 0)
  );
end;
$$;

revoke all on function public.vu_hub_md_song(text, text, text, jsonb), public.vu_hub_problem_areas(text, text)
  from public, anon, authenticated;
grant execute on function public.vu_hub_md_song(text, text, text, jsonb), public.vu_hub_problem_areas(text, text)
  to anon, authenticated;

notify pgrst, 'reload schema';
commit;
