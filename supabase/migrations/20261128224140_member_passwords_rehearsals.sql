begin;

alter table vu_hub.members
  add column password_hash text,
  add column login_failures integer not null default 0,
  add column locked_until timestamptz;

create table vu_hub.sessions (
  token_hash bytea primary key,
  member_id uuid not null references vu_hub.members (id),
  expires_at timestamptz not null
);
create index vu_hub_sessions_member on vu_hub.sessions (member_id);
create unique index vu_hub_roster_unique_name on vu_hub.members (lower(name));

create function vu_hub.clear_revoked_sessions()
returns trigger language plpgsql set search_path = ''
as $$
begin
  delete from vu_hub.sessions where member_id = new.id;
  return new;
end;
$$;
revoke all on function vu_hub.clear_revoked_sessions() from public, anon, authenticated;
create trigger vu_hub_revoke_sessions
  after update of active on vu_hub.members
  for each row when (old.active and not new.active)
  execute function vu_hub.clear_revoked_sessions();

create table vu_hub.rehearsals (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  time_label text not null default '' check (char_length(time_label) <= 80),
  room text not null default '' check (char_length(room) <= 100),
  targets text not null default '' check (char_length(targets) <= 3500),
  removed boolean not null default false
);
create index vu_hub_rehearsals_by_day on vu_hub.rehearsals (day) where not removed;

alter table vu_hub.sessions enable row level security;
alter table vu_hub.rehearsals enable row level security;
revoke all on vu_hub.sessions, vu_hub.rehearsals from public, anon, authenticated;

create or replace function vu_hub.require_member(p_code text)
returns vu_hub.members
language plpgsql
set search_path = ''
as $$
declare
  member_record vu_hub.members;
  submitted_hash bytea;
begin
  if p_code is not null and p_code ~ '^[0-9a-f]{32}$' then
    submitted_hash := sha256(convert_to(p_code, 'UTF8'));
    select m.* into member_record from vu_hub.sessions s
    join vu_hub.members m on m.id = s.member_id
    where s.token_hash = submitted_hash and m.active and s.expires_at > now();

    -- Officers may use their original code until they set a password.
    if member_record.id is null then
      select * into member_record from vu_hub.members
      where active and role = 'officer' and password_hash is null and code_hash = submitted_hash;
    end if;
  end if;
  if member_record.id is null then
    raise sqlstate 'PT401' using message = 'Sign in again to continue.';
  end if;
  return member_record;
end;
$$;

create function public.vu_hub_roster()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'name', m.name,
    'claimed', m.password_hash is not null, 'officer', m.role = 'officer'
  ) order by lower(m.name), m.id), '[]'::jsonb)
  from vu_hub.members m where m.active
$$;

create function public.vu_hub_sign_in(p_member uuid, p_password text, p_create boolean, p_setup text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  account vu_hub.members;
  token text;
  accepted boolean;
begin
  if p_password is null or char_length(p_password) < 8 or octet_length(p_password) > 72 then
    return jsonb_build_object('error', 'Use a password with at least 8 characters and at most 72 bytes.');
  end if;

  select m.* into account from vu_hub.members m where m.id = p_member and m.active for update;
  if account.id is null then return jsonb_build_object('error', 'That member isn’t on the list.'); end if;
  if account.locked_until > now() then
    return jsonb_build_object('error', 'Too many tries. Wait 15 minutes and try again.');
  end if;

  if p_create is true and account.password_hash is not null then
    return jsonb_build_object('error', 'This name already has a password. Sign in or ask an officer to reset it.');
  end if;
  if p_create is not true and account.password_hash is null then
    return jsonb_build_object('error', 'Set a password first.');
  end if;

  if p_create is true then
    accepted := account.role = 'member' or coalesce(
      p_setup ~ '^[0-9a-fA-F]{12}([0-9a-fA-F]{20})?$' and account.code_hash = sha256(convert_to(lower(p_setup), 'UTF8')), false
    );
    if accepted then
      update vu_hub.members set password_hash = extensions.crypt(p_password, extensions.gen_salt('bf', 10))
      where id = account.id;
    end if;
  else
    accepted := extensions.crypt(p_password, account.password_hash) = account.password_hash;
  end if;

  if accepted is not true then
    update vu_hub.members set
      login_failures = case when account.locked_until is not null then 1 else account.login_failures + 1 end,
      locked_until = case when account.locked_until is null and account.login_failures >= 7
        then now() + interval '15 minutes' else null end
    where id = account.id;
    return jsonb_build_object('error', case when p_create then 'That officer setup code didn’t match.' else 'That password didn’t match.' end);
  end if;

  update vu_hub.members set login_failures = 0, locked_until = null where id = account.id;
  delete from vu_hub.sessions where member_id = account.id and expires_at <= now();
  token := replace(gen_random_uuid()::text, '-', '');
  insert into vu_hub.sessions (token_hash, member_id, expires_at)
  values (sha256(convert_to(token, 'UTF8')), account.id, 'infinity'::timestamptz);
  return jsonb_build_object('token', token);
end;
$$;

create function public.vu_hub_sign_out(p_token text)
returns void language sql security definer set search_path = ''
as $$
  delete from vu_hub.sessions where token_hash = sha256(convert_to(p_token, 'UTF8'));
$$;

create function public.vu_hub_reset_password(p_token text, p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  officer vu_hub.members := vu_hub.require_member(p_token);
begin
  if officer.role <> 'officer' then raise sqlstate 'PT403' using message = 'This action is for officers.'; end if;
  update vu_hub.members set password_hash = null, login_failures = 0, locked_until = null
  where id = p_id and role = 'member' and active;
  if not found then raise sqlstate 'PT404' using message = 'That active member could not be found.'; end if;
  delete from vu_hub.sessions where member_id = p_id;
end;
$$;

create function public.vu_hub_rehearsals(p_token text, p_action text default 'list', p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  member_record vu_hub.members := vu_hub.require_member(p_token);
  rehearsal_id uuid;
begin
  if p_action <> 'list' then
    if member_record.role <> 'officer' then raise sqlstate 'PT403' using message = 'This action is for officers.'; end if;
    rehearsal_id := (p_data->>'id')::uuid;
    case p_action
      when 'save' then
        if rehearsal_id is null then
          insert into vu_hub.rehearsals(day, time_label, room, targets)
          values ((p_data->>'day')::date, btrim(p_data->>'time'), btrim(p_data->>'room'), btrim(p_data->>'targets'));
        else
          update vu_hub.rehearsals set day = (p_data->>'day')::date,
            time_label = btrim(p_data->>'time'), room = btrim(p_data->>'room'), targets = btrim(p_data->>'targets')
          where id = rehearsal_id and not removed;
          if not found then raise sqlstate 'PT404' using message = 'That rehearsal could not be found.'; end if;
        end if;
      when 'remove' then
        update vu_hub.rehearsals set removed = true where id = rehearsal_id;
      else
        raise sqlstate 'PT400' using message = 'Unknown schedule action.';
    end case;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'day', r.day, 'time', r.time_label, 'room', r.room, 'targets', r.targets)
      order by r.day, r.id)
    from vu_hub.rehearsals r where not r.removed
  ), '[]'::jsonb);
exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  raise sqlstate 'PT400' using message = 'Check the rehearsal date and fields.';
end;
$$;

revoke all on function public.vu_hub_roster(), public.vu_hub_sign_in(uuid, text, boolean, text),
  public.vu_hub_sign_out(text), public.vu_hub_reset_password(text, uuid), public.vu_hub_rehearsals(text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.vu_hub_roster(), public.vu_hub_sign_in(uuid, text, boolean, text),
  public.vu_hub_sign_out(text), public.vu_hub_reset_password(text, uuid), public.vu_hub_rehearsals(text, text, jsonb)
  to anon, authenticated;

-- Initial roster from the public Vocal U roster. Preserve existing member IDs and ballots.
insert into vu_hub.members(name, code_hash)
select roster.name, sha256(convert_to(replace(gen_random_uuid()::text, '-', ''), 'UTF8'))
from unnest(array[
  'Maddie Olsen', 'Erin Moore', 'Sophia Lancaster', 'Audrey Sternberg',
  'Elise Clay', 'Vivian Kahn', 'Fiona Meaney', 'Drew Scheid', 'Gabriel Juenemann',
  'Alex Nault', 'Dominic Geryol', 'Alex Buhl', 'Logan Cox', 'Hunter Farris',
  'Dominic Dennis', 'Ayden Chew'
]) as roster(name)
where not exists (select 1 from vu_hub.members m where lower(m.name) = lower(roster.name));

create table vu_hub.practice_settings (
  member_id uuid not null references vu_hub.members (id),
  key text not null check (char_length(key) between 1 and 480),
  value jsonb not null check (octet_length(value::text) <= 30000),
  primary key (member_id, key)
);
alter table vu_hub.practice_settings enable row level security;
revoke all on vu_hub.practice_settings from public, anon, authenticated;

create function public.vu_hub_practice(p_token text, p_changes jsonb default null)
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
    where (entry.key ~ '^(part|speed|last-song|follow-score|highlight-part|count-in)$'
      or entry.key ~ '^(bookmarks|score-part|sync|cues|offset|star|loop):.+$')
      and char_length(entry.key) <= 480 and octet_length(entry.value::text) <= 30000
    on conflict (member_id, key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('memberId', member_record.id, 'settings', coalesce((
    select jsonb_object_agg(s.key, s.value) from vu_hub.practice_settings s where s.member_id = member_record.id
  ), '{}'::jsonb));
end;
$$;
revoke all on function public.vu_hub_practice(text, jsonb) from public, anon, authenticated;
grant execute on function public.vu_hub_practice(text, jsonb) to anon, authenticated;

-- Dates with targets from VU Calendar 26-27. Blank targets follow the usual schedule.
insert into vu_hub.rehearsals(day, time_label, room, targets) values
  ('2026-09-30', '7–9 PM', 'Ferguson 123', 'Music theory workshop

Range check!!

Ego Death 
(m. 28 - 48)

Back to Black (m. 1 - 32)'),
  ('2026-10-04', '6–8 PM', 'Ferguson 105', 'Back to Black (m. 1 - 32)

Ego Death 
(m. 1 - 48)
Ego Death
(m. 48 - 68)

Dive
(m.1 - 23/C)

Crazy
(m. 1 - 31)'),
  ('2026-10-07', '7–9 PM', 'Ferguson 123', 'AutUMN Gig
Ego Death 
(full song)

Back to Black (m. 1 - 32)
Back to Black
(m. 32 - end)

Dive 
(m. 1 - 23/C)

Crazy
(m. 1 - 31)'),
  ('2026-10-11', '6–8 PM', 'Ferguson 105', 'Ego Death
(full song)

Back to Black
(full song)

Crazy
(m. 31 - end)

Dive
(m. 23 - 50/F)'),
  ('2026-10-14', '7–9 PM', 'Ferguson 123', 'Ego Death
(full song)

Back to Black
(full song)

Crazy
(full song)

Dive
(m. 50 - end)

Situations
(m. 1 - 28/D)

SUAT
(m. 1 - 35/D)'),
  ('2026-10-18', '6–8 PM', 'Ferguson 105', 'Intro recording assignment for:
Dive
(full song)


Crazy
(full song)
- focus on m.10, 40-43, 64-67

Situations
(m. 28-end)

SUAT
(m. 35-54/F)'),
  ('2026-10-21', '7–9 PM', 'Ferguson 123', 'Dive
(full song)

Crazy
(full song)
- focus on m.10, 40-43, 64-67

Situations
(full song)

SUAT
(m. 54-80/H)'),
  ('2026-10-28', '7–9 PM', 'Ferguson 123', 'Situations music video + introduce solo (audion: D-F)

Situations
(full song)

SUAT
(full song)
- refine ending

All For Us
(full song)'),
  ('2026-11-01', '6–8 PM', 'Ferguson 105', 'Hypotheticals
(m.1-24/C)

All For Us
(full song)

Situations
(full song)

SUAT
(full song)'),
  ('2026-11-04', '7–9 PM', 'Ferguson 123', 'Situations Auditions!

Intro Crazy recording assignment

Hypotheticals
(m.24 - 41/E)

All For US
(full song)'),
  ('2026-11-08', '6–8 PM', 'Ferguson 105', 'Introduce Schedule

Hypotheticals
(m.41 - 56/G)

Underneath the Tree
(full song)

SUAT
(full song)

Crazy
(full song)

ICCA vid'),
  ('2026-11-11', '7–9 PM', 'Ferguson 123', 'All For Us Auditions!
(m. 48 - 63)

Hypotheticals
(m.56-end)

Body
(m. 1-33)

Underneath
(full song)

+ practice song of choice

ICCA vid?'),
  ('2026-11-15', '6–8 PM', 'Ferguson 105', 'Disease
(m. 1-25)

Body
(m. 1-33)

Hypotheticals
(full song)

Underneath
(full song)

+ practice song of choice'),
  ('2026-11-18', '7–9 PM', 'Ferguson 123', 'Underneath (m.58-80) & Hypothetical (B-D) Auditions!

Disease
(m. 25-41)

Body
(m. 33-64)

Hypotheticals
(full song)

+ practice song of choice'),
  ('2026-11-22', '6–8 PM', 'Ferguson 105', 'Disease
(m. 41-end)

Body
(m. 64-end)

Body
(full song)

Disease
(full song)

Hypotheticals
(full song)

+ practice song of choice'),
  ('2026-11-29', '6–8 PM', 'Ferguson 105', 'Disease (m.18-34)& Body (m.17-48)
Auditions!

Disease
(full song)

Hypotheticals
(full song)

Body
(full song)

+ practice song(s) of choice?'),
  ('2026-12-02', '7–9 PM', 'Ferguson 123', 'Full set run-through'),
  ('2026-12-03', '', '', 'Dress rehearsal

Full set run-through'),
  ('2026-12-06', '', '', 'Tentative rehearsal'),
  ('2026-12-09', '7–9 PM', 'Ferguson 123', 'Cure for Me (measures TBD)');

insert into vu_hub.rehearsals(day, time_label, room)
select d::date,
  case when extract(dow from d) = 3 then '7–9 PM' else '6–8 PM' end,
  case when extract(dow from d) = 3 then 'Ferguson 123' else 'Ferguson 105' end
from generate_series('2026-11-29'::timestamp, '2027-05-03'::timestamp, interval '1 day') as days(d)
where extract(dow from d) in (0, 3)
  and (d::date <= '2026-12-16' or d::date >= '2027-01-19')
  and d::date not between '2027-03-07' and '2027-03-14'
  and not exists (select 1 from vu_hub.rehearsals r where r.day = d::date);


notify pgrst, 'reload schema';
commit;
