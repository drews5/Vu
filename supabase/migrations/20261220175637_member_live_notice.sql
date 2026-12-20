-- Hub startup and reminder polling only need to know if a session is active.
-- Never read or send song submissions, clip text, choices or archived rounds
-- just to show a link to Forms. Full voting remains on the existing endpoints.
create or replace function vu_hub.entry_snapshot(p_token text, p_view text, p_notice_only boolean)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  payload jsonb;
begin
  if p_notice_only then
    perform vu_hub.require_member(p_token);
    payload := '{}'::jsonb;
  else
    -- The existing function validates membership and the view before reading.
    payload := vu_hub.member_bootstrap(p_token, p_view);
    if p_view = 'practice' then return payload; end if;
  end if;

  -- vu_hub_live_only_one guarantees at most one non-finished session.
  return payload || jsonb_build_object('liveNotice', (
    select jsonb_build_object('id', s.id, 'phase', s.phase)
      from vu_hub.live_sessions s where s.phase <> 'finished'
  ));
end;
$$;

create or replace function public.vu_hub_bootstrap(p_token text, p_view text default 'hub')
returns jsonb language sql stable security invoker set search_path = ''
return vu_hub.entry_snapshot(p_token, p_view, false);

create or replace function public.vu_hub_live_notice(p_token text)
returns jsonb language sql stable security invoker set search_path = ''
return vu_hub.entry_snapshot(p_token, 'hub', true);

revoke all on function public.vu_hub_bootstrap(text, text), public.vu_hub_live_notice(text),
  vu_hub.entry_snapshot(text, text, boolean) from public, anon, authenticated;
grant execute on function public.vu_hub_bootstrap(text, text), public.vu_hub_live_notice(text),
  vu_hub.entry_snapshot(text, text, boolean) to anon, authenticated;

notify pgrst, 'reload schema';
