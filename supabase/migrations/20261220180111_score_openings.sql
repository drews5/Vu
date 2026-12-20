-- Bounded first-page previews for fast opening on cold devices. Keep the
-- normal hub and legacy practice bootstrap unchanged. The 3-argument call
-- explicitly requests one layout, and only on a signed-in practice launch.
create table vu_hub.score_openings (
  file_key text not null check (file_key ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(msc[xz]|pdf)$'),
  layout smallint not null check (layout in (0,1,2)),
  image bytea not null check (octet_length(image) between 64 and 40000 and
    substring(image from 1 for 8) = decode('89504e470d0a1a0a','hex')),
  primary key(file_key, layout)
);
alter table vu_hub.score_openings enable row level security;
revoke all on table vu_hub.score_openings from public, anon, authenticated;

create function vu_hub.open_reader(p_token text, p_view text, p_openings integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  payload jsonb := vu_hub.entry_snapshot(p_token, p_view, false);
  pages jsonb;
begin
  if p_view <> 'practice' or p_openings is null or p_openings not in (1, 2) then
    raise sqlstate 'PT400' using message = 'Select a practice layout.';
  end if;
  select coalesce(jsonb_object_agg(file_key || ':' || layout::text, replace(encode(image,'base64'), E'\n','')), '{}'::jsonb)
    into pages from (
      select o.*, sum(octet_length(o.image)) over(order by o.file_key, o.layout) as extent
      from vu_hub.score_openings o
      where o.layout in (0, p_openings) and not exists(
        select 1 from vu_hub.removed_practice_songs r where r.song_id=split_part(o.file_key, '/', 1))
    ) bounded where extent <= 180000;
  return payload || jsonb_build_object('openings', pages);
end;
$$;
create function public.vu_hub_bootstrap(p_token text, p_view text, p_openings integer)
returns jsonb language sql stable security invoker set search_path = ''
return vu_hub.open_reader(p_token, p_view, p_openings);
revoke all on function public.vu_hub_bootstrap(text,text,int), vu_hub.open_reader(text,text,int)
  from public, anon, authenticated;
grant execute on function public.vu_hub_bootstrap(text,text,int), vu_hub.open_reader(text,text,int)
  to anon, authenticated;
notify pgrst, 'reload schema';
