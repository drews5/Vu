begin;

alter table vu_hub.members add column can_manage_roster boolean not null default false;
create unique index vu_hub_one_roster_admin on vu_hub.members ((true)) where can_manage_roster;

update vu_hub.members set role = 'officer' where name in (
  'Drew Scheid', 'Sophia Lancaster', 'Gabriel Juenemann', 'Maddie Olsen', 'Elise Clay'
);
update vu_hub.members set can_manage_roster = true where name = 'Drew Scheid';

create or replace function public.vu_hub_roster()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'name', m.name, 'claimed', m.password_hash is not null,
    'officer', m.can_manage_roster, 'requiresSetup', m.can_manage_roster
  ) order by lower(m.name), m.id), '[]'::jsonb)
  from vu_hub.members m where m.active
$$;

create or replace function public.vu_hub_sign_in(p_member uuid, p_password text, p_create boolean, p_setup text default null)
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
    accepted := not account.can_manage_roster or coalesce(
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

create or replace function public.vu_hub_reset_password(p_token text, p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
begin
  if not actor.can_manage_roster then
    raise sqlstate 'PT403' using message = 'Only the roster admin can reset passwords.';
  end if;
  update vu_hub.members set password_hash = null, login_failures = 0, locked_until = null
  where id = p_id and not can_manage_roster and active;
  if not found then raise sqlstate 'PT404' using message = 'That member cannot be reset here.'; end if;
  delete from vu_hub.sessions where member_id = p_id;
end;
$$;

alter function public.vu_hub_action(text, text, jsonb) set schema vu_hub;
alter function vu_hub.vu_hub_action(text, text, jsonb) rename to member_action;
revoke all on function vu_hub.member_action(text, text, jsonb) from public, anon, authenticated;

create function public.vu_hub_action(p_code text, p_action text, p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members;
begin
  if p_action in ('invite', 'rotate', 'revoke', 'editMember') then
    actor := vu_hub.require_member(p_code);
    if not actor.can_manage_roster then
      raise sqlstate 'PT403' using message = 'Only the roster admin can change members.';
    end if;
    if p_action = 'editMember' then
      update vu_hub.members set name = btrim(p_data->>'name'), role = p_data->>'role'
      where id = (p_data->>'id')::uuid and not can_manage_roster;
      if not found then raise sqlstate 'PT404' using message = 'That member cannot be edited here.'; end if;
    else
      perform vu_hub.member_action(p_code, p_action, p_data);
    end if;
    return jsonb_build_object('issuedCode', null);
  end if;
  return vu_hub.member_action(p_code, p_action, p_data);
exception when check_violation or not_null_violation or invalid_text_representation then
  raise sqlstate 'PT400' using message = 'Check the required fields and their format.';
end;
$$;

alter function public.vu_hub_state(text, uuid) set schema vu_hub;
alter function vu_hub.vu_hub_state(text, uuid) rename to member_state;
revoke all on function vu_hub.member_state(text, uuid) from public, anon, authenticated;

create function public.vu_hub_state(p_code text, p_round uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  hub jsonb := vu_hub.member_state(p_code, p_round);
  actor vu_hub.members := vu_hub.require_member(p_code);
begin
  return jsonb_set(hub, '{member,canManageRoster}', to_jsonb(actor.can_manage_roster));
end;
$$;

revoke all on function public.vu_hub_action(text,text,jsonb), public.vu_hub_state(text,uuid)
from public, anon, authenticated;
grant execute on function public.vu_hub_action(text,text,jsonb), public.vu_hub_state(text,uuid)
to anon, authenticated;

notify pgrst, 'reload schema';
commit;
