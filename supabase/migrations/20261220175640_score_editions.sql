-- Private, disposable output of the native engraver. Each uploaded source
-- receives a new UUID path, so replacing a file cannot reuse its old layout.
create table vu_hub.score_editions (
  source_key text not null check (source_key ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.msc[xz]$'),
  layout smallint not null check (layout in (1,2)),
  version smallint not null check (version = 1),
  payload bytea not null check (octet_length(payload) between 32 and 3145728 and
    substring(payload from 1 for 4) = decode('56554531','hex')),
  prepared_at timestamptz not null default now(),
  primary key (source_key, layout, version)
);
alter table vu_hub.score_editions enable row level security;
revoke all on table vu_hub.score_editions from public, anon, authenticated;

-- The public API accepts only an exact path. No listing, member IDs, ink
-- or personal rehearsal data in this cache. Only officers may prime it.
create function vu_hub.score_edition(p_token text, p_source text, p_layout int, p_version int, p_data text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  result text;
begin
  if p_source is null or p_source !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.msc[xz]$'
     or p_layout is null or p_layout not in (1,2) or p_version is distinct from 1 then
    raise sqlstate 'PT400' using message = 'Invalid score version.';
  end if;
  if exists(select 1 from vu_hub.removed_practice_songs s where s.song_id = split_part(p_source, '/', 1))
    then return null; end if;
  if p_data is not null then
    if actor.role <> 'officer' or actor.member_view then
      raise sqlstate 'PT403' using message = 'Officer access required.';
    end if;
    if octet_length(p_data) > 4194304 then raise sqlstate 'PT400' using message = 'Score too large.'; end if;
    if (select count(*) from vu_hub.score_editions where prepared_at > now() - interval '1 day') > 120 then
      raise sqlstate 'PT429' using message = 'Score preparation limit reached.';
    end if;
    insert into vu_hub.score_editions(source_key, layout, version, payload)
      values (p_source,p_layout,p_version,decode(p_data,'base64')) on conflict do nothing;
    return 'ready';
  end if;
  select replace(encode(e.payload,'base64'), E'\n', '') into result
    from vu_hub.score_editions e where e.source_key=p_source and e.layout=p_layout and e.version=p_version;
  return result;
end;
$$;

create function public.vu_hub_score_edition(p_token text, p_source text, p_layout int, p_version int, p_data text default null)
returns text language sql security invoker set search_path = ''
return vu_hub.score_edition(p_token, p_source, p_layout, p_version, p_data);
revoke all on function public.vu_hub_score_edition(text,text,int,int,text), vu_hub.score_edition(text,text,int,int,text)
  from public, anon, authenticated;
grant execute on function public.vu_hub_score_edition(text,text,int,int,text), vu_hub.score_edition(text,text,int,int,text)
  to anon, authenticated;
notify pgrst, 'reload schema';
