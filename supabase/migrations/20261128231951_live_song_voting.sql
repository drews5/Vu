begin;

alter table vu_hub.members add column member_view boolean not null default false;

create or replace function public.vu_hub_state(p_code text, p_round uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  hub jsonb := vu_hub.member_state(p_code, p_round);
  actor vu_hub.members := vu_hub.require_member(p_code);
begin
  return hub || jsonb_build_object('member',
    (hub->'member') || jsonb_build_object('canManageRoster', actor.can_manage_roster, 'memberView', actor.member_view));
end;
$$;

create function public.vu_hub_set_member_view(p_token text, p_enabled boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
begin
  if actor.role <> 'officer' then raise sqlstate 'PT403' using message = 'This setting is for officers.'; end if;
  update vu_hub.members set member_view = coalesce(p_enabled, false) where id = actor.id;
end;
$$;

create table vu_hub.live_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 100),
  submission_limit int not null check (submission_limit between 1 and 20),
  voting_seconds int not null check (voting_seconds between 5 and 90),
  phase text not null default 'submissions' check (phase in ('submissions', 'live', 'finished')),
  host_id uuid references vu_hub.members(id),
  round_no int not null default 0,
  current_item uuid,
  created_at timestamptz not null default clock_timestamp()
);
create unique index vu_hub_live_only_one on vu_hub.live_sessions ((true)) where phase <> 'finished';

create table vu_hub.live_songs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references vu_hub.live_sessions(id),
  submitter_id uuid not null references vu_hub.members(id),
  title text not null check (char_length(title) between 1 and 100),
  artist text not null check (char_length(artist) between 1 and 100),
  video_id text not null check (video_id ~ '^[a-zA-Z0-9_-]{11}$'),
  clip_one int not null check (clip_one between 0 and 86385),
  clip_two int not null check (clip_two between 0 and 86385 and clip_two <> clip_one),
  pitch text not null default '' check (char_length(pitch) <= 400),
  lyrics_one text not null default '' check (char_length(lyrics_one) <= 500),
  lyrics_two text not null default '' check (char_length(lyrics_two) <= 500),
  pile text check (pile in ('yes','no','maybe')),
  withdrawn boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  unique (session_id,id)
);
create index vu_hub_live_songs_submitter on vu_hub.live_songs(session_id,submitter_id) where not withdrawn;

create table vu_hub.live_items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  song_id uuid not null,
  round_no int not null check (round_no > 0),
  position int not null check (position > 0),
  phase text not null default 'queued' check (phase in ('queued','listening','voting','tallied')),
  vote_until timestamptz,
  decision text check (decision in ('yes','no','maybe')),
  foreign key (session_id,song_id) references vu_hub.live_songs(session_id,id),
  unique (session_id,round_no,position),
  unique (session_id,round_no,song_id),
  unique (session_id,id)
);

alter table vu_hub.live_sessions add foreign key (id,current_item) references vu_hub.live_items(session_id,id);

create table vu_hub.live_votes (
  item_id uuid not null references vu_hub.live_items(id),
  member_id uuid not null references vu_hub.members(id),
  choice text not null check (choice in ('yes','no','maybe')),
  primary key (item_id,member_id)
);

alter table vu_hub.live_sessions enable row level security;
alter table vu_hub.live_songs enable row level security;
alter table vu_hub.live_items enable row level security;
alter table vu_hub.live_votes enable row level security;
revoke all on vu_hub.live_sessions, vu_hub.live_songs, vu_hub.live_items, vu_hub.live_votes from public, anon, authenticated;

create function vu_hub.live_song_json(song vu_hub.live_songs)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id',song.id,'title',song.title,'artist',song.artist,'videoId',song.video_id,
    'clipOne',song.clip_one,'clipTwo',song.clip_two,'pitch',song.pitch,
    'lyricsOne',song.lyrics_one,'lyricsTwo',song.lyrics_two,'pile',song.pile);
$$;

create function vu_hub.live_totals(p_item uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('yes',count(*) filter (where choice='yes'),'no',count(*) filter (where choice='no'),
    'maybe',count(*) filter (where choice='maybe')) from vu_hub.live_votes where item_id=p_item;
$$;

create function vu_hub.live_phase(item vu_hub.live_items, as_of timestamptz)
returns text language sql immutable set search_path = ''
as $$
  select case when item.phase='voting' and item.vote_until <= as_of then 'tallied' else item.phase end;
$$;

create function vu_hub.live_snapshot(actor vu_hub.members)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  session_row vu_hub.live_sessions;
  item_row vu_hub.live_items;
  item_phase text;
  seen_at timestamptz := statement_timestamp();
  controls boolean := actor.role = 'officer' and not actor.member_view;
begin
  select * into session_row from vu_hub.live_sessions
  order by (phase <> 'finished') desc,created_at desc,id desc limit 1;
  if session_row.id is null then return jsonb_build_object('session',null); end if;

  select * into item_row from vu_hub.live_items where id=session_row.current_item;
  item_phase := vu_hub.live_phase(item_row,seen_at);
  return jsonb_build_object(
    'session',jsonb_build_object(
      'id',session_row.id,'title',session_row.title,'phase',session_row.phase,
      'limit',session_row.submission_limit,'votingSeconds',session_row.voting_seconds,'round',session_row.round_no,
      'isHost',controls and coalesce(session_row.host_id=actor.id,false),
      'submitted', (select count(*) from vu_hub.live_songs s where s.session_id=session_row.id and not s.withdrawn),
      'submitters', (select count(distinct s.submitter_id) from vu_hub.live_songs s where s.session_id=session_row.id and not s.withdrawn)
    ),
    'serverNow',seen_at,
    'songs',case when controls then coalesce((
      select jsonb_agg(vu_hub.live_song_json(s) order by s.created_at,s.id) from vu_hub.live_songs s
      where s.session_id=session_row.id and not s.withdrawn
    ),'[]'::jsonb) else '[]'::jsonb end,
    'mine',case when session_row.phase='submissions' then coalesce((
      select jsonb_agg(vu_hub.live_song_json(s) order by s.created_at,s.id) from vu_hub.live_songs s
      where s.session_id=session_row.id and s.submitter_id=actor.id and not s.withdrawn
    ),'[]'::jsonb) else '[]'::jsonb end,
    'item',case when item_row.id is not null then jsonb_build_object(
      'id',item_row.id,'phase',item_phase,'position',item_row.position,'decision',item_row.decision,
      'queueSize',(select count(*) from vu_hub.live_items i where i.session_id=session_row.id and i.round_no=item_row.round_no),
      'closesAt',item_row.vote_until,
      'song',(select vu_hub.live_song_json(s) from vu_hub.live_songs s where s.id=item_row.song_id),
      'choice',(select v.choice from vu_hub.live_votes v where v.item_id=item_row.id and v.member_id=actor.id),
      'totals',case when controls and item_phase='tallied' then vu_hub.live_totals(item_row.id) end,
      'previous',case when controls then coalesce((
        select jsonb_agg(jsonb_build_object('round',i.round_no,'totals',vu_hub.live_totals(i.id),'decision',i.decision) order by i.round_no)
        from vu_hub.live_items i where i.session_id=session_row.id and i.song_id=item_row.song_id and i.round_no<item_row.round_no
      ),'[]'::jsonb) else '[]'::jsonb end
    ) end
  );
end;
$$;

create function public.vu_hub_live_state(p_token text)
returns jsonb language sql stable security definer set search_path = ''
as $$ select vu_hub.live_snapshot(vu_hub.require_member(p_token)); $$;

create function public.vu_hub_live_action(p_token text,p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  session_row vu_hub.live_sessions;
  item_row vu_hub.live_items;
  song_id uuid;
  next_id uuid;
  ids uuid[];
  selected text;
  host_access boolean := actor.role='officer' and not actor.member_view;
begin
  if p_data is null or octet_length(p_data::text)>30000 then
    raise sqlstate 'PT400' using message='That submission is too large.';
  end if;
  if p_action not in ('submit','withdraw','vote') and not host_access then
    raise sqlstate 'PT403' using message='This action is for officers.';
  end if;

  if p_action='create' then
    insert into vu_hub.live_sessions(title,submission_limit,voting_seconds)
    values (btrim(p_data->>'title'),(p_data->>'limit')::int,(p_data->>'votingSeconds')::int)
    on conflict do nothing;
    if not found then raise sqlstate 'PT409' using message='Finish the existing session first.'; end if;
    return vu_hub.live_snapshot(actor);
  end if;

  select * into session_row from vu_hub.live_sessions where id=(p_data->>'sessionId')::uuid for update;
  if session_row.id is null or session_row.phase='finished' then
    raise sqlstate 'PT409' using message='That voting session has already ended.';
  end if;

  if p_action in ('play','open','close','assign','advance','vote') then
    if session_row.phase <> 'live' or session_row.current_item is null
      or (p_data->>'itemId')::uuid is distinct from session_row.current_item then
      raise sqlstate 'PT409' using message='The host has moved to a different song.';
    end if;
    select * into item_row from vu_hub.live_items where id=session_row.current_item;
  end if;

  if p_action in ('play','open','close','assign','advance','round','finish','add') and session_row.phase='live'
    and session_row.host_id is distinct from actor.id then
    raise sqlstate 'PT403' using message='The host runs this screen. Take over if you need to switch hosts.';
  end if;

  case p_action
    when 'submit', 'add' then
      if p_action='submit' and session_row.phase<>'submissions' then
        raise sqlstate 'PT409' using message='Song submissions are closed.';
      end if;
      if p_action='add' and (session_row.phase<>'live' or session_row.current_item is not null) then
        raise sqlstate 'PT409' using message='Add new songs between rounds.';
      end if;
      song_id := (p_data->>'id')::uuid;
      if p_action='add' then song_id := null; end if;
      if song_id is null and p_action='submit' and session_row.submission_limit <= (
        select count(*) from vu_hub.live_songs s where s.session_id=session_row.id and s.submitter_id=actor.id and not s.withdrawn
      ) then
        raise sqlstate 'PT400' using message='You’ve reached the submission limit.';
      end if;
      if song_id is null then
        insert into vu_hub.live_songs(session_id,submitter_id,title,artist,video_id,clip_one,clip_two,pitch,lyrics_one,lyrics_two)
        values (session_row.id,actor.id,btrim(p_data->>'title'),btrim(p_data->>'artist'),p_data->>'videoId',
          (p_data->>'clipOne')::int,(p_data->>'clipTwo')::int,coalesce(btrim(p_data->>'pitch'),''),
          coalesce(btrim(p_data->>'lyricsOne'),''),coalesce(btrim(p_data->>'lyricsTwo'),''));
      else
        update vu_hub.live_songs set title=btrim(p_data->>'title'),artist=btrim(p_data->>'artist'),video_id=p_data->>'videoId',
          clip_one=(p_data->>'clipOne')::int,clip_two=(p_data->>'clipTwo')::int,pitch=coalesce(btrim(p_data->>'pitch'),''),
          lyrics_one=coalesce(btrim(p_data->>'lyricsOne'),''),lyrics_two=coalesce(btrim(p_data->>'lyricsTwo'),'')
        where id=song_id and session_id=session_row.id and submitter_id=actor.id and not withdrawn;
        if not found then raise sqlstate 'PT404' using message='That submission could not be found.'; end if;
      end if;
    when 'withdraw' then
      if session_row.phase<>'submissions' then raise sqlstate 'PT409' using message='Song submissions are closed.'; end if;
      update vu_hub.live_songs set withdrawn=true where id=(p_data->>'id')::uuid and session_id=session_row.id and submitter_id=actor.id;
    when 'start' then
      if session_row.phase<>'submissions' then raise sqlstate 'PT409' using message='The live vote already started.'; end if;
      insert into vu_hub.live_items(session_id,song_id,round_no,position)
      select session_row.id,s.id,1,row_number() over (order by s.created_at,s.id)
      from vu_hub.live_songs s where s.session_id=session_row.id and not s.withdrawn;
      if not found then raise sqlstate 'PT400' using message='At least one song is needed to start.'; end if;
      select id into next_id from vu_hub.live_items where session_id=session_row.id and round_no=1 and position=1;
      update vu_hub.live_sessions set phase='live',host_id=actor.id,round_no=1,current_item=next_id where id=session_row.id;
    when 'takeover' then
      if session_row.phase<>'live' then raise sqlstate 'PT409' using message='The live vote has not started.'; end if;
      update vu_hub.live_sessions set host_id=actor.id where id=session_row.id;
    when 'play' then
      if item_row.phase not in ('queued','listening') then raise sqlstate 'PT409' using message='Voting already opened for this song.'; end if;
      update vu_hub.live_items set phase='listening' where id=item_row.id;
    when 'open' then
      if item_row.phase not in ('queued','listening') then raise sqlstate 'PT409' using message='Voting already opened for this song.'; end if;
      update vu_hub.live_items set phase='voting',vote_until=clock_timestamp()+make_interval(secs=>session_row.voting_seconds) where id=item_row.id;
    when 'close' then
      if item_row.phase<>'voting' then raise sqlstate 'PT409' using message='This vote is no longer open.'; end if;
      update vu_hub.live_items set phase='tallied' where id=item_row.id;
    when 'vote' then
      if vu_hub.live_phase(item_row,clock_timestamp())<>'voting' then
        raise sqlstate 'PT409' using message='Voting is closed for this song.';
      end if;
      insert into vu_hub.live_votes(item_id,member_id,choice) values (item_row.id,actor.id,p_data->>'choice')
      on conflict (item_id,member_id) do update set choice=excluded.choice;
    when 'assign' then
      if vu_hub.live_phase(item_row,clock_timestamp())<>'tallied' then
        raise sqlstate 'PT409' using message='Close voting before sorting the song.';
      end if;
      selected := p_data->>'choice';
      if selected is null or selected not in ('yes','no','maybe') then
        raise sqlstate 'PT400' using message='Choose a pile to sort this song.';
      end if;
      update vu_hub.live_items set phase='tallied',decision=selected where id=item_row.id;
      update vu_hub.live_songs set pile=selected where id=item_row.song_id;
    when 'advance' then
      if item_row.decision is null then raise sqlstate 'PT409' using message='Sort this song before moving on.'; end if;
      select id into next_id from vu_hub.live_items where session_id=session_row.id and round_no=session_row.round_no and position=item_row.position+1;
      update vu_hub.live_sessions set current_item=next_id where id=session_row.id;
    when 'round' then
      if session_row.phase<>'live' or session_row.current_item is not null then
        raise sqlstate 'PT409' using message='Finish this round before starting another.';
      end if;
      if jsonb_typeof(p_data->'ids') is distinct from 'array' then raise sqlstate 'PT400' using message='Choose songs for the next round.'; end if;
      select array_agg(picked.id::uuid order by picked.ordinal) into ids
      from jsonb_array_elements_text(p_data->'ids') with ordinality picked(id,ordinal);
      if coalesce(cardinality(ids),0)=0 or cardinality(ids)<>(
        select count(*) from vu_hub.live_songs s where s.session_id=session_row.id and s.id=any(ids) and not s.withdrawn
      ) then
        raise sqlstate 'PT400' using message='Choose songs from this session for the next round.';
      end if;
      insert into vu_hub.live_items(session_id,song_id,round_no,position)
      select session_row.id,song.id,session_row.round_no+1,song.ordinal from unnest(ids) with ordinality song(id,ordinal);
      select id into next_id from vu_hub.live_items where session_id=session_row.id and round_no=session_row.round_no+1 and position=1;
      update vu_hub.live_sessions set round_no=session_row.round_no+1,current_item=next_id where id=session_row.id;
    when 'finish' then
      if session_row.current_item is not null then raise sqlstate 'PT409' using message='Finish the current round first.'; end if;
      update vu_hub.live_sessions set phase='finished' where id=session_row.id;
    else
      raise sqlstate 'PT400' using message='Unknown live vote action.';
  end case;
  return vu_hub.live_snapshot(actor);
exception when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
  raise sqlstate 'PT400' using message='Check the required fields and their format.';
end;
$$;

revoke all on all functions in schema vu_hub from public,anon,authenticated;
revoke all on function public.vu_hub_live_state(text), public.vu_hub_live_action(text,text,jsonb),
  public.vu_hub_set_member_view(text,boolean) from public,anon,authenticated;
grant execute on function public.vu_hub_live_state(text), public.vu_hub_live_action(text,text,jsonb),
  public.vu_hub_set_member_view(text,boolean) to anon,authenticated;

create table vu_hub.form_banners (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 90),
  url text not null check (char_length(url) <= 1000 and url ~ '^https://[^/[:space:]]'),
  is_open boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);
alter table vu_hub.form_banners enable row level security;
revoke all on vu_hub.form_banners from public,anon,authenticated;

create function public.vu_hub_forms(p_token text,p_action text default 'list',p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor vu_hub.members := vu_hub.require_member(p_token);
  can_edit boolean := actor.role='officer' and not actor.member_view;
  banner_id uuid;
begin
  if p_action='save' then
    if not can_edit then raise sqlstate 'PT403' using message='Only officers can update form banners.'; end if;
    banner_id := (p_data->>'id')::uuid;
    if banner_id is null then
      insert into vu_hub.form_banners(label,url,is_open)
      values (btrim(p_data->>'label'),btrim(p_data->>'url'),coalesce((p_data->>'open')::boolean,true));
    else
      update vu_hub.form_banners set label=btrim(p_data->>'label'),url=btrim(p_data->>'url'),
        is_open=coalesce((p_data->>'open')::boolean,false) where id=banner_id;
      if not found then raise sqlstate 'PT404' using message='That form banner could not be found.'; end if;
    end if;
  elsif p_action<>'list' then
    raise sqlstate 'PT400' using message='Unknown form action.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label,'url',url,'open',is_open) order by created_at,id)
    from vu_hub.form_banners where is_open or can_edit), '[]'::jsonb);
exception when check_violation or not_null_violation or invalid_text_representation then
  raise sqlstate 'PT400' using message='Enter a form name and its HTTPS link.';
end;
$$;
revoke all on function public.vu_hub_forms(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.vu_hub_forms(text,text,jsonb) to anon,authenticated;

notify pgrst, 'reload schema';
commit;
