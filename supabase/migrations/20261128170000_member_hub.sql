begin;

create schema if not exists vu_hub;
revoke all on schema vu_hub from public, anon, authenticated;

create table vu_hub.members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  role text not null default 'member' check (role in ('member', 'officer')),
  code_hash bytea unique not null,
  active boolean not null default true
);

create table vu_hub.rounds (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  max_picks integer not null check (max_picks between 1 and 10),
  phase text not null default 'suggestions' check (phase in ('suggestions', 'voting', 'closed', 'published', 'cancelled')),
  created_at timestamptz not null default now()
);

create unique index vu_hub_one_current_round on vu_hub.rounds ((true))
  where phase in ('suggestions', 'voting', 'closed');

create table vu_hub.songs (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references vu_hub.rounds (id),
  suggested_by uuid not null references vu_hub.members (id),
  title text not null check (char_length(title) between 1 and 100),
  artist text not null check (char_length(artist) between 1 and 100),
  url text check (url is null or (char_length(url) <= 1000 and url ~ '^https://[^/[:space:]]')),
  accepted boolean,
  created_at timestamptz not null default now(),
  unique (round_id, id)
);

create unique index vu_hub_song_title_artist on vu_hub.songs (round_id, lower(title), lower(artist));

create table vu_hub.ballots (
  round_id uuid not null,
  member_id uuid not null references vu_hub.members (id),
  song_id uuid not null,
  primary key (round_id, member_id, song_id),
  foreign key (round_id, song_id) references vu_hub.songs (round_id, id)
);

create table vu_hub.resources (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 80),
  detail text not null default '' check (char_length(detail) <= 160),
  url text not null check (char_length(url) <= 1000 and url ~ '^https://[^/[:space:]]'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table vu_hub.members enable row level security;
alter table vu_hub.rounds enable row level security;
alter table vu_hub.songs enable row level security;
alter table vu_hub.ballots enable row level security;
alter table vu_hub.resources enable row level security;
revoke all on all tables in schema vu_hub from public, anon, authenticated;

create function vu_hub.require_member(p_code text)
returns vu_hub.members
language plpgsql
set search_path = ''
as $$
declare
  member_record vu_hub.members;
begin
  if p_code is not null and p_code ~ '^[0-9a-f]{32}$' then
    select * into member_record from vu_hub.members
    where active and code_hash = sha256(convert_to(p_code, 'UTF8'));
  end if;
  if member_record.id is null then
    raise sqlstate 'PT401' using message = 'That member code is invalid or has been turned off.';
  end if;
  return member_record;
end;
$$;

revoke all on function vu_hub.require_member(text) from public, anon, authenticated;

create function public.vu_hub_state(p_code text, p_round uuid default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  member_record vu_hub.members := vu_hub.require_member(p_code);
  round_record vu_hub.rounds;
  is_officer boolean := member_record.role = 'officer';
  show_results boolean;
begin
  select * into round_record from vu_hub.rounds
  where (p_round is null and phase <> 'cancelled') or (id = p_round and phase = 'published')
  order by (phase <> 'published') desc, created_at desc
  limit 1;
  show_results := round_record.phase = 'published' or (is_officer and round_record.phase = 'closed');

  return jsonb_build_object(
    'member', jsonb_build_object('id', member_record.id, 'name', member_record.name, 'role', member_record.role),
    'resources', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'label', r.label, 'detail', r.detail, 'url', r.url)
        order by r.created_at, r.id)
      from vu_hub.resources r where r.active
    ), '[]'::jsonb),
    'people', case when is_officer then coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'role', m.role, 'active', m.active)
        order by m.active desc, lower(m.name), m.id)
      from vu_hub.members m
    ), '[]'::jsonb) end,
    'archive', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title) order by r.created_at desc, r.id)
      from vu_hub.rounds r where r.phase = 'published' and r.id is distinct from round_record.id
    ), '[]'::jsonb),
    'round', case when round_record.id is not null then jsonb_build_object(
      'id', round_record.id, 'title', round_record.title, 'phase', round_record.phase, 'maxPicks', round_record.max_picks,
      'ballotCount', case when is_officer or round_record.phase = 'published' then (
        select count(distinct b.member_id) from vu_hub.ballots b where b.round_id = round_record.id
      ) end,
      'picks', coalesce((
        select jsonb_agg(b.song_id) from vu_hub.ballots b
        where b.round_id = round_record.id and b.member_id = member_record.id
      ), '[]'::jsonb),
      'songs', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id, 'title', s.title, 'artist', s.artist, 'url', s.url, 'accepted', s.accepted,
          'votes', case when show_results then tally.total end,
          'suggestedBy', case when is_officer and round_record.phase = 'suggestions' then m.name end
        ) order by tally.total desc nulls last, lower(s.title), lower(s.artist), s.id)
        from vu_hub.songs s
        join vu_hub.members m on s.suggested_by = m.id
        left join lateral (
          select count(*) as total from vu_hub.ballots b where b.round_id = s.round_id and b.song_id = s.id
        ) tally on show_results
        where s.round_id = round_record.id and (
          (round_record.phase = 'suggestions' and (is_officer or s.suggested_by = member_record.id or s.accepted is true))
          or (round_record.phase <> 'suggestions' and s.accepted is true)
        )
      ), '[]'::jsonb)
    ) end
  );
end;
$$;

create function public.vu_hub_action(p_code text, p_action text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  member_record vu_hub.members := vu_hub.require_member(p_code);
  round_record vu_hub.rounds;
  record_id uuid;
  issued_code text;
  picks uuid[];
  next_phase text;
begin
  if p_data is null or pg_column_size(p_data) > 16000 then
    raise sqlstate 'PT400' using message = 'That submission is too large.';
  end if;
  if p_action not in ('suggest', 'vote') and member_record.role <> 'officer' then
    raise sqlstate 'PT403' using message = 'This action is for officers.';
  end if;

  if p_action in ('suggest', 'vote', 'review', 'phase') then
    select * into round_record from vu_hub.rounds r where r.id = (p_data->>'roundId')::uuid for update;
    if round_record.id is null then
      raise sqlstate 'PT404' using message = 'That round could not be found.';
    end if;
  end if;

  case p_action
    when 'suggest' then
      if round_record.phase <> 'suggestions' then
        raise sqlstate 'PT409' using message = 'This round has stopped taking suggestions.';
      end if;
      if (select count(*) from vu_hub.songs s where s.round_id = round_record.id and s.suggested_by = member_record.id) >= 12 then
        raise sqlstate 'PT400' using message = 'You’ve reached the limit of 12 suggestions for this round.';
      end if;
      insert into vu_hub.songs (round_id, suggested_by, title, artist, url)
      values (round_record.id, member_record.id, btrim(p_data->>'title'), btrim(p_data->>'artist'), nullif(btrim(p_data->>'url'), ''))
      on conflict do nothing;
      if not found then
        raise sqlstate 'PT409' using message = 'That song has already been suggested.';
      end if;
    when 'vote' then
      if round_record.phase <> 'voting' then
        raise sqlstate 'PT409' using message = 'This ballot is closed.';
      end if;
      select array(select distinct unnest.id::uuid from jsonb_array_elements_text(p_data->'picks') as unnest(id))
        into picks;
      if jsonb_typeof(p_data->'picks') is distinct from 'array'
        or cardinality(picks) > round_record.max_picks
        or cardinality(picks) <> (
          select count(*) from vu_hub.songs s where s.round_id = round_record.id and s.accepted and s.id = any(picks)
        ) then
        raise sqlstate 'PT400' using message = 'Choose songs from the ballot within the pick limit.';
      end if;
      delete from vu_hub.ballots b where b.round_id = round_record.id and b.member_id = member_record.id;
      insert into vu_hub.ballots (round_id, member_id, song_id)
        select round_record.id, member_record.id, song_id from unnest(picks) as selections(song_id);
    when 'createRound' then
      insert into vu_hub.rounds (title, max_picks) values (btrim(p_data->>'title'), (p_data->>'maxPicks')::integer)
      on conflict do nothing;
      if not found then
        raise sqlstate 'PT409' using message = 'Finish the current round first.';
      end if;
    when 'review' then
      if round_record.phase <> 'suggestions' then
        raise sqlstate 'PT409' using message = 'The ballot is already set.';
      end if;
      update vu_hub.songs set accepted = (p_data->>'accepted')::boolean
      where id = (p_data->>'id')::uuid and round_id = round_record.id;
      if not found then
        raise sqlstate 'PT404' using message = 'That suggestion could not be found.';
      end if;
    when 'phase' then
      next_phase := p_data->>'phase';
      if next_phase is null or not (
        (round_record.phase = 'suggestions' and next_phase in ('voting', 'cancelled')) or
        (round_record.phase = 'voting' and next_phase = 'closed') or
        (round_record.phase = 'closed' and next_phase = 'published')
      ) then
        raise sqlstate 'PT409' using message = 'The round has already moved to another stage.';
      end if;
      if next_phase = 'voting' and not exists (
        select 1 from vu_hub.songs where round_id = round_record.id and accepted
      ) then
        raise sqlstate 'PT400' using message = 'Approve at least one song before opening the ballot.';
      end if;
      update vu_hub.rounds set phase = next_phase where id = round_record.id;
    when 'addResource' then
      insert into vu_hub.resources (label, detail, url)
      values (btrim(p_data->>'label'), coalesce(btrim(p_data->>'detail'), ''), btrim(p_data->>'url'));
    when 'editResource' then
      update vu_hub.resources set label = btrim(p_data->>'label'),
        detail = coalesce(btrim(p_data->>'detail'), ''), url = btrim(p_data->>'url')
      where id = (p_data->>'id')::uuid and active;
    when 'removeResource' then
      update vu_hub.resources set active = false where id = (p_data->>'id')::uuid;
    when 'invite' then
      issued_code := replace(gen_random_uuid()::text, '-', '');
      insert into vu_hub.members (name, role, code_hash)
      values (btrim(p_data->>'name'), coalesce(p_data->>'role', 'member'), sha256(convert_to(issued_code, 'UTF8')));
    when 'rotate', 'revoke' then
      record_id := (p_data->>'id')::uuid;
      if record_id = member_record.id then
        raise sqlstate 'PT400' using message = 'Ask another officer to manage your code.';
      end if;
      if p_action = 'rotate' then
        issued_code := replace(gen_random_uuid()::text, '-', '');
        update vu_hub.members set active = true, code_hash = sha256(convert_to(issued_code, 'UTF8')) where id = record_id;
      else
        update vu_hub.members set active = false where id = record_id;
      end if;
      if not found then
        raise sqlstate 'PT404' using message = 'That member could not be found.';
      end if;
    else
      raise sqlstate 'PT400' using message = 'Unknown member hub action.';
  end case;

  return jsonb_build_object('issuedCode', issued_code);
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise sqlstate 'PT400' using message = 'Check the required fields and their format.';
end;
$$;

revoke all on function public.vu_hub_state(text, uuid), public.vu_hub_action(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.vu_hub_state(text, uuid), public.vu_hub_action(text, text, jsonb)
  to anon, authenticated;
notify pgrst, 'reload schema';

commit;
