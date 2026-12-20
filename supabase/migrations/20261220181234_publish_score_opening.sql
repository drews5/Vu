-- Keep first-page reads small as the library grows. The last song comes
-- first, then new editions. Existing entries share the initial timestamp.
alter table vu_hub.score_openings add column published_at timestamptz not null default now();

create or replace function vu_hub.open_reader(p_token text, p_view text, p_openings integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  payload jsonb := vu_hub.entry_snapshot(p_token, p_view, false);
  last_song text := payload #>> '{practice,settings,last-song}';
  pages jsonb;
begin
  if p_view <> 'practice' or p_openings is null or p_openings not in (1, 2) then
    raise sqlstate 'PT400' using message = 'Select a practice layout.';
  end if;
  select coalesce(jsonb_object_agg(file_key || ':' || layout::text, replace(encode(image,'base64'), E'\n','')), '{}'::jsonb)
    into pages from (
      select o.file_key, o.layout, o.image, sum(octet_length(o.image)) over (
        order by (split_part(o.file_key, '/', 1) = last_song) desc nulls last,
          o.published_at desc, o.file_key, o.layout
      ) as extent
      from vu_hub.score_openings o
      where o.layout in (0, p_openings) and not exists(
        select 1 from vu_hub.removed_practice_songs r where r.song_id=split_part(o.file_key, '/', 1))
    ) bounded where extent <= 180000;
  return payload || jsonb_build_object('openings', pages);
end;
$$;

-- Counting changed rows in score_openings would miss repeated replacements.
-- One private counter per UTC day serializes the short replace transaction.
create table vu_hub.opening_writes (
  day date primary key,
  writes integer not null check (writes between 1 and 120)
);
alter table vu_hub.opening_writes enable row level security;
revoke all on table vu_hub.opening_writes from public, anon, authenticated;

create function vu_hub.publish_opening(p_token text, p_source text, p_layout int, p_image text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  song text := split_part(p_source, '/', 1);
  png bytea;
  size int;
  pos int := 33;
  chunk_size int;
begin
  if actor.role <> 'officer' or actor.member_view then
    raise sqlstate 'PT403' using message = 'Officer access required.';
  end if;
  if p_source is null or length(p_source) > 78 or
     p_source !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(msc[xz]|pdf)$'
     or p_layout is null or p_layout not in (0,1,2) or (p_layout = 0) <> (right(p_source,4) = '.pdf') then
    raise sqlstate 'PT400' using message = 'Invalid score or layout.';
  end if;
  if exists(select 1 from vu_hub.removed_practice_songs where song_id = song) then return null; end if;
  if p_layout <> 0 and not exists(select 1 from vu_hub.score_editions
      where source_key = p_source and layout = p_layout and version = 1) then
    raise sqlstate 'PT400' using message = 'Prepare this edition first.';
  end if;

  if p_image is null or octet_length(p_image) > 53336 then
    raise sqlstate 'PT400' using message = 'Invalid preview size.';
  end if;
  begin
    png := decode(p_image,'base64');
  exception when invalid_parameter_value then
    raise sqlstate 'PT400' using message = 'Invalid preview encoding.';
  end;
  size := octet_length(png);
  if size not between 64 and 40000 then
    raise sqlstate 'PT400' using message = 'Invalid preview size.';
  end if;
  -- Non-interlaced, 1-bit grayscale PNG with no ancillary metadata. Decode
  -- only fixed-width headers. The database never decompresses uploaded data.
  if substring(png from 1 for 16) <> decode('89504e470d0a1a0a0000000d49484452','hex')
     or get_byte(png,16) + get_byte(png,17) + get_byte(png,20) + get_byte(png,21) <> 0
     or get_byte(png,18)*256 + get_byte(png,19) not between 200 and 1024
     or get_byte(png,22)*256 + get_byte(png,23) not between 100 and 2048
     or substring(png from 25 for 5) <> decode('0100000000','hex')
     or substring(png from size-11) <> decode('0000000049454e44ae426082','hex') then
    raise sqlstate 'PT400' using message = 'Invalid preview format.';
  end if;
  while pos < size - 12 loop
    if pos + 12 >= size - 12 or get_byte(png,pos) + get_byte(png,pos+1) <> 0
       or substring(png from pos+5 for 4) <> decode('49444154','hex') then
      raise sqlstate 'PT400' using message = 'Invalid preview chunk.';
    end if;
    chunk_size := get_byte(png,pos+2)*256 + get_byte(png,pos+3);
    pos := pos + chunk_size + 12;
  end loop;
  if pos <> size - 12 then raise sqlstate 'PT400' using message = 'Invalid preview length.'; end if;

  insert into vu_hub.opening_writes as w(day,writes)
    values ((now() at time zone 'UTC')::date,1)
    on conflict(day) do update set writes=w.writes+1 where w.writes < 120;
  if not found then raise sqlstate 'PT429' using message = 'Preview preparation limit reached.'; end if;
  delete from vu_hub.score_openings where split_part(file_key,'/',1) = song and file_key <> p_source;
  insert into vu_hub.score_openings(file_key,layout,image,published_at)
    values (p_source,p_layout,png,clock_timestamp())
    on conflict(file_key,layout) do update set image=excluded.image, published_at=excluded.published_at;
  return 'ready';
end;
$$;

create function public.vu_hub_publish_opening(p_token text, p_source text, p_layout int, p_image text)
returns text language sql security invoker set search_path = ''
return vu_hub.publish_opening(p_token,p_source,p_layout,p_image);
revoke all on function public.vu_hub_publish_opening(text,text,int,text), vu_hub.publish_opening(text,text,int,text)
  from public, anon, authenticated;
grant execute on function public.vu_hub_publish_opening(text,text,int,text), vu_hub.publish_opening(text,text,int,text)
  to anon, authenticated;
notify pgrst, 'reload schema';
