-- “She Gone” Cup: the whole backend. Paste into Supabase > SQL Editor > Run.
-- Safe to run again after an update: it never overwrites tournament data.
--
-- Tables live in the private "sgc" schema, which the public API cannot reach. The website can
-- only call the sgc_* functions at the bottom, and each one checks who is calling.
-- AFTER RUNNING THIS, set the passcode everyone shares (choose your own):
--   select sgc.set_passcode('your-code');

create schema if not exists sgc;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
revoke all on schema sgc from public;

create table if not exists sgc.editions (
  id text primary key, data jsonb not null, version int not null default 1);
create table if not exists sgc.entries ( -- gross scores and side-game inputs, one row per fact
  edition_id text not null references sgc.editions(id), round_id text not null, player_id text not null,
  hole int not null check (hole between 1 and 18),
  kind text not null check (kind in ('gross', 'putts', 'last', 'bunker', 'dist')),
  value int,                       -- null = cleared
  at_ms bigint not null, by text not null,
  primary key (edition_id, round_id, player_id, hole, kind));
create table if not exists sgc.log ( -- audit trail; never edited
  id bigint generated always as identity primary key, edition_id text not null, round_id text, player_id text,
  hole int, kind text, value int, note text, by text not null, at timestamptz not null default now());
create table if not exists sgc.media ( -- photos and videos; the files themselves are in Supabase Storage
  name text primary key, edition_id text not null references sgc.editions(id), round_id text, mime text not null, caption text not null default '',
  by text not null, gallery boolean not null, ready boolean not null default false, gone boolean not null default false, at timestamptz not null default now());
create table if not exists sgc.ledger ( -- "payer covered cents for shares"; a repayment is stored the same way
  id bigint generated always as identity primary key, edition_id text not null references sgc.editions(id), round_id text, category text not null,
  note text not null default '', cents int not null check (cents between 1 and 100000000), payer text not null, shares jsonb not null,
  by text not null, gone boolean not null default false, at timestamptz not null default now());
create table if not exists sgc.site (
  id boolean primary key default true check (id), current_edition text not null references sgc.editions(id),
  private boolean not null default false, rev bigint not null default 1,
  extra_rev bigint not null default 1); -- extra_rev moves when photos, the ledger or the list of years change
create table if not exists sgc.passcodes (role text primary key check (role in ('scorer', 'admin')), hash text not null);
create table if not exists sgc.sessions (
  token_hash bytea primary key, who text not null, role text not null, created_at timestamptz not null default now());
create table if not exists sgc.login_fails (ip text not null, at timestamptz not null default now());

alter table sgc.editions enable row level security;
alter table sgc.entries enable row level security;
alter table sgc.log enable row level security;
alter table sgc.media enable row level security;
alter table sgc.ledger enable row level security;
alter table sgc.site enable row level security;
alter table sgc.passcodes enable row level security;
alter table sgc.sessions enable row level security;
alter table sgc.login_fails enable row level security;

-- ── Helpers ─────────────────────────────────────────────────────────────────
create or replace function sgc.set_passcodes(scorer text, admin text) returns text
language plpgsql set search_path = '' as $$
begin
  if length(scorer) < 6 or length(admin) < 8 then raise exception 'Use at least 6 characters for golfers and 8 for the administrator.'; end if;
  if scorer = admin then raise exception 'The two passcodes must be different.'; end if;
  insert into sgc.passcodes values ('scorer', extensions.crypt(scorer, extensions.gen_salt('bf', 8))),
                                   ('admin', extensions.crypt(admin, extensions.gen_salt('bf', 8)))
    on conflict (role) do update set hash = excluded.hash;
  delete from sgc.sessions where true; -- everyone signs in again
  delete from sgc.login_fails where true;
  return 'Passcodes saved.';
end $$;

/* One code for everyone: whoever signs in with it can also use the Administrator page. */
create or replace function sgc.set_passcode(code text) returns text
language plpgsql set search_path = '' as $$
begin
  if code is null or length(btrim(code)) < 6 then raise exception 'Use at least 6 characters.'; end if;
  delete from sgc.passcodes where true;
  insert into sgc.passcodes values ('admin', extensions.crypt(btrim(code), extensions.gen_salt('bf', 8)));
  delete from sgc.sessions where true; -- everyone signs in again
  delete from sgc.login_fails where true;
  return 'Passcode saved.';
end $$;

create or replace function sgc.err(status int, message text) returns jsonb
language sql immutable set search_path = '' as $$ select jsonb_build_object('error', message, 'status', status) $$;

create or replace function sgc.me(token text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('who', who, 'role', role) from sgc.sessions
  where token_hash = sha256(convert_to(token, 'UTF8')) and created_at > now() - interval '400 days' $$;

create or replace function sgc.bump() returns void
language sql set search_path = '' as $$ update sgc.site set rev = rev + 1 where id $$;
create or replace function sgc.bump_extra() returns void
language sql set search_path = '' as $$ update sgc.site set extra_rev = extra_rev + 1 where id $$;

create or replace function sgc.entries_of(eid text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(round_id, player_id, hole, kind, value) order by round_id, hole, player_id, kind), '[]')
  from sgc.entries where edition_id = eid and value is not null $$;

create or replace function sgc.round_index(data jsonb, rid text) returns int
language sql immutable set search_path = '' as $$
  select (n - 1)::int from jsonb_array_elements(data->'rounds') with ordinality t(r, n) where r->>'id' = rid $$;

create or replace function sgc.round_players(r jsonb) returns setof text
language sql immutable set search_path = '' as $$
  select p from jsonb_array_elements(r->'teams') t, jsonb_array_elements_text(t) p $$;

create or replace function sgc.handicaps(e jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_array((select jsonb_agg(p->'index') from jsonb_array_elements(e->'players') p),
                           (select jsonb_agg(r->'strokes') from jsonb_array_elements(e->'rounds') r)) $$;

/* Scoring facts that would corrupt results if wrong. js/validate.js gives friendlier, fuller messages first. */
create or replace function sgc.check_edition(e jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare r jsonb; c jsonb; ids text[]; ps text[]; n text;
begin
  if jsonb_typeof(e->'players') is distinct from 'array' or jsonb_typeof(e->'rounds') is distinct from 'array'
    or jsonb_array_length(e->'rounds') not between 1 and 12 then return 'Players or rounds are missing.'; end if;
  select array_agg(p->>'id') into ids from jsonb_array_elements(e->'players') p;
  if ids is null or array_position(ids, null) is not null or cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then return 'Each player needs a unique id.'; end if;
  if (select count(distinct x->>'id') from jsonb_array_elements(e->'rounds') x) <> jsonb_array_length(e->'rounds') then return 'Each round needs a unique id.'; end if;
  if e->>'championId' is not null and not (e->>'championId' = any (ids)) then return 'The champion must be one of the players.'; end if;
  for r in select * from jsonb_array_elements(e->'rounds') loop
    n := coalesce(r->>'name', 'A round') || ': ';
    c := r->'course';
    ps := array(select sgc.round_players(r));
    if jsonb_array_length(r->'teams') <> 2 or cardinality(ps) <> 4 or (select count(distinct x) from unnest(ps) x) <> 4 or not ps <@ ids
      or jsonb_array_length(r->'teams'->0) <> 2 then return n || 'pairings need four different players, two a side.'; end if;
    if exists (select 1 from unnest(ps) x where coalesce(r->'strokes'->>x, '') !~ '^\d{1,2}$') then return n || 'match strokes must be whole numbers.'; end if;
    if (select array_agg(x::int order by x::int) from jsonb_array_elements_text(c->'si') x) is distinct from array(select generate_series(1, 18)) then return n || 'stroke indices must use 1 to 18 once each.'; end if;
    if jsonb_array_length(c->'pars') <> 18 or (select sum(x::int) from jsonb_array_elements_text(c->'pars') x) <> (c->>'par')::int then return n || 'hole pars do not add up to the course par.'; end if;
  end loop;
  return null;
exception when others then return 'The tournament data could not be read.';
end $$;

create or replace function sgc.guard(token text, need text) returns jsonb -- null = allowed
language plpgsql stable set search_path = '' as $$
declare m jsonb := sgc.me(token);
begin
  if m is null then return sgc.err(401, 'Sign in to do that.'); end if;
  if need = 'admin' and m->>'role' <> 'admin' then return sgc.err(403, 'Tournament administrator only.'); end if;
  return null;
end $$;

-- ── Public API ──────────────────────────────────────────────────────────────
create or replace function public.sgc_login(who text, code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  addr text := coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), 'local');
  r text; tok text;
begin
  who := btrim(coalesce(who, ''));
  if who = '' or length(who) > 40 then return sgc.err(400, 'Choose your name.'); end if;
  delete from sgc.login_fails where at < now() - interval '15 minutes';
  if (select count(*) from sgc.login_fails where ip = addr) >= 10 or (select count(*) from sgc.login_fails) >= 200 then
    return sgc.err(429, 'Too many wrong passcodes. Try again in 15 minutes.'); end if;
  select p.role into r from sgc.passcodes p where p.hash = extensions.crypt(btrim(coalesce(code, '')), p.hash) order by p.role limit 1;
  if r is null then
    insert into sgc.login_fails (ip) values (addr);
    return sgc.err(401, 'That passcode is not right.');
  end if;
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into sgc.sessions (token_hash, who, role) values (sha256(convert_to(tok, 'UTF8')), who, r);
  return jsonb_build_object('token', tok, 'me', jsonb_build_object('who', who, 'role', r));
end $$;

create or replace function public.sgc_logout(token text) returns jsonb
language sql volatile security definer set search_path = '' as $$
  with gone as (delete from sgc.sessions where token_hash = sha256(convert_to(token, 'UTF8')) returning 1)
  select jsonb_build_object('ok', true) from (select count(*) from gone) x $$;

-- Phones call this every few seconds; when nothing has changed it answers in a few bytes.
create or replace function public.sgc_state(token text default null, known bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s sgc.site; m jsonb := sgc.me(token); e sgc.editions;
begin
  select * into s from sgc.site;
  if s.private and m is null then return sgc.err(401, 'This tournament is private. Sign in to see it.'); end if;
  if known = s.rev then return jsonb_build_object('rev', s.rev, 'extra', s.extra_rev, 'same', true, 'me', m); end if;
  select * into e from sgc.editions where id = s.current_edition;
  return jsonb_build_object('rev', s.rev, 'extra', s.extra_rev, 'edition', e.data, 'version', e.version, 'entries', sgc.entries_of(e.id), 'private', s.private, 'me', m);
end $$;

create or replace function public.sgc_history(token text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select private from sgc.site) and sgc.me(token) is null then return sgc.err(401, 'This tournament is private. Sign in to see it.'); end if;
  return jsonb_build_object('extra', (select extra_rev from sgc.site), 'editions', (select jsonb_agg(jsonb_build_object('edition', e.data, 'version', e.version, 'entries', sgc.entries_of(e.id),
      'media', (select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'round_id', m.round_id, 'mime', m.mime, 'caption', m.caption, 'by', m.by) order by m.at desc), '[]')
                from sgc.media m where m.edition_id = e.id and m.ready and m.gallery and not m.gone)) order by (e.data->>'year')::int desc) from sgc.editions e));
end $$;

-- ── Photos and videos ───────────────────────────────────────────────────────
-- 1. sgc_media_add reserves an unguessable name. 2. The phone uploads the file to Storage, whose
-- policies (below) accept only a name reserved in the last two hours. 3. sgc_media_done publishes it.
create or replace function public.sgc_media_add(token text, edition_id text, round_id text, mime text, caption text, gallery boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, case when gallery then 'scorer' else 'admin' end); d jsonb; ext text; fresh text;
begin
  if no is not null then return no; end if;
  ext := case mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' end;
  if ext is null then return sgc.err(400, 'Choose a JPG, PNG or WebP photo, or an MP4, MOV or WebM video.'); end if;
  select data into d from sgc.editions e where e.id = edition_id;
  if d is null or (round_id is not null and sgc.round_index(d, round_id) is null) then return sgc.err(404, 'That round does not exist.'); end if;
  fresh := gen_random_uuid() || '.' || ext;
  insert into sgc.media values (fresh, edition_id, round_id, mime, left(coalesce(caption, ''), 200), sgc.me(token)->>'who', gallery);
  return jsonb_build_object('name', fresh);
end $$;

create or replace function public.sgc_media_done(token text, name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'scorer');
begin
  if no is not null then return no; end if;
  update sgc.media m set ready = true where m.name = sgc_media_done.name and not m.gone;
  perform sgc.bump_extra();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.sgc_media_remove(token text, name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'scorer'); m sgc.media; who jsonb := sgc.me(token);
begin
  if no is not null then return no; end if;
  select * into m from sgc.media t where t.name = sgc_media_remove.name;
  if m.name is null then return sgc.err(404, 'Not found.'); end if;
  if who->>'role' <> 'admin' and who->>'who' <> m."by" then return sgc.err(403, 'Only whoever added it, or the administrator, can remove it.'); end if;
  if exists (select 1 from sgc.editions e where position(m.name in e.data::text) > 0) then return sgc.err(400, 'That photo is used on a tournament page. Choose a different one there first.'); end if;
  update sgc.media t set gone = true where t.name = m.name;
  perform sgc.bump_extra();
  return jsonb_build_object('ok', true);
end $$;

/* Asked by the Storage policies. Names are random, so knowing one is not something to guess. */
create or replace function public.sgc_media_ok(name text, act text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from sgc.media m where m.name = sgc_media_ok.name and case act
    when 'add' then not m.ready and not m.gone and m.at > now() - interval '2 hours' when 'remove' then m.gone else false end) $$;

-- ── Shared ledger: golfers only, never shown to people just watching ────────
create or replace function public.sgc_ledger(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'scorer');
begin
  if no is not null then return no; end if;
  return jsonb_build_object('entries', (select coalesce(jsonb_agg(to_jsonb(l) - 'gone' order by l.id desc), '[]') from sgc.ledger l where not l.gone));
end $$;

create or replace function public.sgc_ledger_add(token text, edition_id text, round_id text, category text, note text, cents int, payer text, shares jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'scorer'); d jsonb; ids text[]; who text[];
begin
  if no is not null then return no; end if;
  select data into d from sgc.editions e where e.id = edition_id;
  if d is null or (round_id is not null and sgc.round_index(d, round_id) is null) then return sgc.err(404, 'That round does not exist.'); end if;
  select array_agg(p->>'id') into ids from jsonb_array_elements(d->'players') p;
  if category is null or category not in ('lodging', 'golf', 'transport', 'dinner', 'side', 'drinks', 'other', 'payment') then return sgc.err(400, 'Choose a category.'); end if;
  if cents is null or cents not between 1 and 100000000 then return sgc.err(400, 'Enter an amount.'); end if;
  if payer is null or not payer = any (ids) then return sgc.err(400, 'Choose who paid.'); end if;
  if jsonb_typeof(shares) is distinct from 'array' then return sgc.err(400, 'Choose who shares the cost.'); end if;
  who := array(select jsonb_array_elements_text(shares));
  if cardinality(who) = 0 or not who <@ ids or (select count(distinct x) from unnest(who) x) <> cardinality(who) then return sgc.err(400, 'Choose who shares the cost.'); end if;
  insert into sgc.ledger (edition_id, round_id, category, note, cents, payer, shares, by) values (edition_id, round_id, category, left(coalesce(note, ''), 200), cents, payer, shares, sgc.me(token)->>'who');
  perform sgc.bump_extra();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.sgc_ledger_remove(token text, id bigint) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'scorer'); l sgc.ledger;
begin
  if no is not null then return no; end if;
  update sgc.ledger t set gone = true where t.id = sgc_ledger_remove.id and not t.gone returning * into l;
  if l.id is null then return sgc.err(404, 'That entry has already been removed.'); end if;
  insert into sgc.log (edition_id, round_id, note, by) values (l.edition_id, l.round_id, format('Ledger entry removed: %s, $%s', coalesce(nullif(l.note, ''), l.category), to_char(l.cents / 100.0, 'FM999999990.00')), sgc.me(token)->>'who');
  perform sgc.bump_extra();
  return jsonb_build_object('ok', true);
end $$;

-- Phones queue entries while offline, so each carries the time it was made and the newest entry
-- wins whatever order they arrive in. sent_at cancels out a phone whose clock is wrong.
create or replace function public.sgc_save(token text, edition_id text, sent_at bigint, ops jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  no jsonb := sgc.guard(token, 'scorer'); who text; d jsonb; r jsonb; op jsonb; why text; out jsonb := '[]';
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; at bigint; cur sgc.entries; n int; v int; k text; saved boolean := false;
begin
  if no is not null then return no; end if;
  who := sgc.me(token)->>'who';
  if jsonb_typeof(ops) is distinct from 'array' or jsonb_array_length(ops) > 500 or sent_at is null then return sgc.err(400, 'Those scores could not be read.'); end if;
  select data into d from sgc.editions e where e.id = sgc_save.edition_id for update;
  if d is null then return sgc.err(404, 'That tournament does not exist.'); end if;
  for op in select * from jsonb_array_elements(ops) loop
    why := null;
    r := d->'rounds'->sgc.round_index(d, op->>'roundId');
    k := op->>'kind';
    if r is null or not exists (select 1 from sgc.round_players(r) p where p = op->>'playerId')
      or coalesce(op->>'hole', '') !~ '^([1-9]|1[0-8])$' or coalesce(op->>'at', '') !~ '^\d{10,14}$'
      or coalesce(op->>'value', '0') !~ '^\d{1,4}$' then why := 'That entry is not valid.';
    else
      v := (op->>'value')::int;
      if not coalesce(case k when 'gross' then v between 1 and 20 when 'putts' then v between 0 and 9
        when 'last' then v = 1 when 'bunker' then v = 1 when 'dist' then v between 0 and 6000 else false end, v is null and k in ('gross', 'putts', 'last', 'bunker', 'dist')) then
        why := 'That entry is not valid.';
      elsif (r->>'final')::boolean then why := (r->>'name') || ' has been finalized.';
      end if;
    end if;
    if why is not null then out := out || jsonb_build_object('id', op->>'id', 'status', 'rejected', 'reason', why); continue; end if;
    at := least(now_ms, (op->>'at')::bigint + now_ms - sent_at);
    insert into sgc.entries as t values (sgc_save.edition_id, r->>'id', op->>'playerId', (op->>'hole')::int, k, v, at, who)
      on conflict (edition_id, round_id, player_id, hole, kind)
      do update set value = excluded.value, at_ms = excluded.at_ms, by = excluded.by where t.at_ms <= excluded.at_ms;
    get diagnostics n = row_count;
    if n > 0 then
      saved := true;
      insert into sgc.log (edition_id, round_id, player_id, hole, kind, value, by) values (sgc_save.edition_id, r->>'id', op->>'playerId', (op->>'hole')::int, k, v, who);
      out := out || jsonb_build_object('id', op->>'id', 'status', 'saved');
    else
      select * into cur from sgc.entries t where t.edition_id = sgc_save.edition_id and t.round_id = r->>'id' and t.player_id = op->>'playerId' and t.hole = (op->>'hole')::int and t.kind = k;
      out := out || jsonb_build_object('id', op->>'id', 'status', 'superseded', 'value', cur.value, 'by', cur."by");
    end if;
  end loop;
  if saved then perform sgc.bump(); end if;
  return jsonb_build_object('results', out, 'entries', sgc.entries_of(sgc_save.edition_id));
end $$;

-- Dinner and the team putting contest: any signed-in golfer.
create or replace function public.sgc_extras(token text, edition_id text, round_id text, putting_winner int, dinner jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'scorer'); d jsonb; i int;
begin
  if no is not null then return no; end if;
  select data into d from sgc.editions e where e.id = edition_id for update;
  i := sgc.round_index(d, round_id);
  if i is null then return sgc.err(404, 'That round does not exist.'); end if;
  if putting_winner not in (0, 1) or length(coalesce(dinner->>'venue', '')) > 120 then return sgc.err(400, 'Those dinner details are not valid.'); end if;
  d := jsonb_set(d, array['rounds', i::text, 'puttingWinner'], coalesce(to_jsonb(putting_winner), 'null'));
  d := jsonb_set(d, array['rounds', i::text, 'dinner'], jsonb_build_object('venue', coalesce(dinner->>'venue', ''), 'paid', coalesce((dinner->>'paid')::boolean, false), 'drinks', coalesce((dinner->>'drinks')::boolean, false)));
  update sgc.editions e set data = d, version = version + 1 where e.id = edition_id;
  perform sgc.bump();
  return jsonb_build_object('ok', true);
end $$;

-- Finalizing makes a round count on the leaderboard. Any golfer can do it once all 72 scores are in;
-- only the administrator can reopen it.
create or replace function public.sgc_finalize(token text, edition_id text, round_id text, final boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, case when final then 'scorer' else 'admin' end); d jsonb; r jsonb; i int; who text; n int;
begin
  if no is not null then return no; end if;
  if final is null then return sgc.err(400, 'That request could not be read.'); end if;
  who := sgc.me(token)->>'who';
  select data into d from sgc.editions e where e.id = edition_id for update;
  i := sgc.round_index(d, round_id);
  if i is null then return sgc.err(404, 'That round does not exist.'); end if;
  r := d->'rounds'->i;
  if (r->>'final')::boolean = final then return jsonb_build_object('ok', true); end if;
  if final then
    select count(*) into n from sgc.entries t where t.edition_id = sgc_finalize.edition_id and t.round_id = sgc_finalize.round_id
      and t.kind = 'gross' and t.value is not null and t.player_id in (select sgc.round_players(r));
    if n < 72 then return sgc.err(400, format('%s of 72 scores are in. Every golfer needs a score on all 18 holes first.', n)); end if;
  elsif d->>'championId' is not null then return sgc.err(400, 'Clear the confirmed champion before reopening a round.');
  end if;
  d := jsonb_set(d, array['rounds', i::text, 'final'], to_jsonb(final));
  update sgc.editions e set data = d, version = version + 1 where e.id = edition_id;
  insert into sgc.log (edition_id, round_id, note, by) values (edition_id, round_id, case when final then 'Round finalized' else 'Round reopened' end, who);
  perform sgc.bump();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.sgc_save_edition(token text, edition jsonb, version int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  no jsonb := sgc.guard(token, 'admin'); cur sgc.editions; bad text; o jsonb; r jsonb; i int; x record; who text; played boolean;
begin
  if no is not null then return no; end if;
  who := sgc.me(token)->>'who';
  bad := sgc.check_edition(edition);
  if bad is not null then return sgc.err(400, bad); end if;
  select * into cur from sgc.editions e where e.id = edition->>'id' for update;
  if cur.id is null then return sgc.err(404, 'That tournament does not exist.'); end if;
  if cur.version <> version then return sgc.err(409, 'Someone else changed the tournament while you were editing. Discard your changes to load theirs, then make yours again.'); end if;
  -- Scores already entered must keep their round and player.
  for x in select distinct t.round_id, t.player_id from sgc.entries t where t.edition_id = cur.id and t.value is not null loop
    i := sgc.round_index(edition, x.round_id);
    if i is null then return sgc.err(400, 'A round that already has scores cannot be removed.'); end if;
    if not exists (select 1 from sgc.round_players(edition->'rounds'->i) p where p = x.player_id) then
      return sgc.err(400, format('%s: %s already has scores in this round and must stay in the pairings.', edition->'rounds'->i->>'name', x.player_id)); end if;
  end loop;
  for r in select * from jsonb_array_elements(edition->'rounds') loop
    o := cur.data->'rounds'->sgc.round_index(cur.data, r->>'id');
    if coalesce((r->>'final')::boolean, false) <> coalesce((o->>'final')::boolean, false) then return sgc.err(400, 'Use the finalize and reopen buttons to change a round''s status.'); end if;
    if (o->>'final')::boolean and (o->'teams' <> r->'teams' or o->'strokes' <> r->'strokes' or o->'course'->'si' <> r->'course'->'si' or o->'course'->'pars' <> r->'course'->'pars') then
      return sgc.err(400, format('%s is final. Reopen it before changing its pairings, strokes, pars or stroke indices.', r->>'name')); end if;
  end loop;
  if edition->>'championId' is not null then
    if exists (select 1 from jsonb_array_elements(edition->'rounds') q where not (q->>'final')::boolean) then return sgc.err(400, 'Every round must be finalized before the champion is confirmed.'); end if;
    if cur.data->>'championId' is not null and (cur.data->'points' <> edition->'points' or cur.data->'tiebreakers' <> edition->'tiebreakers') then
      return sgc.err(400, 'Clear the confirmed champion before changing points or tiebreakers.'); end if;
  end if;
  update sgc.editions e set data = edition, version = cur.version + 1 where e.id = cur.id;
  played := exists (select 1 from sgc.entries t where t.edition_id = cur.id and t.kind = 'gross' and t.value is not null);
  insert into sgc.log (edition_id, note, by) values (cur.id, case
    when edition->>'championId' is distinct from cur.data->>'championId' then coalesce('Champion confirmed: ' || (edition->>'championId'), 'Champion cleared')
    when played and sgc.handicaps(edition) <> sgc.handicaps(cur.data) then 'Handicaps or strokes changed after play began'
    else 'Tournament details edited' end, who);
  perform sgc.bump();
  return jsonb_build_object('version', cur.version + 1);
end $$;

create or replace function public.sgc_new_edition(token text, copy_from text, year int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'admin'); d jsonb; n int;
begin
  if no is not null then return no; end if;
  if year is null or year not between 2000 and 2200 then return sgc.err(400, 'Enter a four-digit year.'); end if;
  select data into d from sgc.editions e where e.id = copy_from;
  if d is null then return sgc.err(404, 'That tournament does not exist.'); end if;
  d := d || jsonb_build_object('id', year::text, 'year', year, 'ordinal', year || ' Championship', 'startDate', '', 'endDate', '',
    'championId', null, 'puttingOrder', '[]'::jsonb, 'notes', '[]'::jsonb, 'groupPhoto', null, 'championPhoto', null, 'recap', '', 'guide', '', 'ratingsNote', '',
    'rounds', (select jsonb_agg(r || '{"date":"","time":"","final":false,"puttingWinner":null,"dinner":{"venue":"","paid":false,"drinks":false}}'::jsonb order by o)
               from jsonb_array_elements(d->'rounds') with ordinality t(r, o)));
  insert into sgc.editions (id, data) values (year::text, d) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return sgc.err(409, format('The %s edition already exists.', year)); end if;
  perform sgc.bump_extra();
  return jsonb_build_object('id', year::text);
end $$;

create or replace function public.sgc_site(token text, edition_id text default null, private boolean default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_variable
declare no jsonb := sgc.guard(token, 'admin');
begin
  if no is not null then return no; end if;
  if edition_id is not null and not exists (select 1 from sgc.editions e where e.id = edition_id) then return sgc.err(404, 'That tournament does not exist.'); end if;
  update sgc.site s set current_edition = coalesce(edition_id, s.current_edition), private = coalesce(private, s.private) where s.id;
  perform sgc.bump();
  perform sgc.bump_extra();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.sgc_log(token text, edition_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'admin');
begin
  if no is not null then return no; end if;
  return jsonb_build_object('log', coalesce((select jsonb_agg(to_jsonb(l) order by l.id desc) from (select * from sgc.log t where t.edition_id = sgc_log.edition_id order by id desc limit 80) l), '[]'));
end $$;

create or replace function public.sgc_export(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare no jsonb := sgc.guard(token, 'admin');
begin
  if no is not null then return no; end if;
  return jsonb_build_object('exportedAt', now(), 'editions', (select jsonb_agg(to_jsonb(e)) from sgc.editions e),
    'entries', (select jsonb_agg(to_jsonb(t)) from sgc.entries t), 'media', (select jsonb_agg(to_jsonb(m)) from sgc.media m where m.ready), 'ledger', (select jsonb_agg(to_jsonb(g)) from sgc.ledger g), 'log', (select jsonb_agg(to_jsonb(l) order by l.id) from sgc.log l));
end $$;

do $$
declare f regprocedure;
begin
  revoke all on all functions in schema sgc from public;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'sgc\_%' loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;

-- ── File storage ────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sgc-media', 'sgc-media', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'])
  on conflict (id) do nothing;
drop policy if exists "sgc add" on storage.objects;
drop policy if exists "sgc see removed" on storage.objects;
drop policy if exists "sgc remove" on storage.objects;
create policy "sgc add" on storage.objects for insert to anon with check (bucket_id = 'sgc-media' and public.sgc_media_ok(name, 'add'));
create policy "sgc see removed" on storage.objects for select to anon using (bucket_id = 'sgc-media' and public.sgc_media_ok(name, 'remove'));
create policy "sgc remove" on storage.objects for delete to anon using (bucket_id = 'sgc-media' and public.sgc_media_ok(name, 'remove'));

-- ── The 2027 edition (generated from js/seed.js by `npm run stamp`) ─────────
insert into sgc.editions (id, data) values ('2027', $seed${"id":"2027","year":2027,"name":"“She Gone” Cup","club":"She Gone Golf Club","ordinal":"Inaugural Championship","tagline":"Four golfers. Three rounds. One champion.","location":"Streamsong Resort, Bowling Green, Florida","address":"1000 Streamsong Drive, Bowling Green, FL 33834","startDate":"2027-01-15","endDate":"2027-01-18","timeZone":"America/New_York","tees":"Black/Silver","allowance":100,"strokeMethod":"difference","points":{"win":1,"tie":0.5,"loss":0},"tiebreakers":["differential","net","putting"],"puttingOrder":[],"championId":null,"heroPhoto":null,"groupPhoto":null,"championPhoto":null,"logo":null,"recap":"","guide":"assets/She_Gone_Cup_2027.pdf","ratingsNote":"Ratings from the Florida State Golf Association, checked December 26, 2026. Some resort scorecards differ, so reconfirm in GHIN before Round I.","houseRules":"Breakfast ball: One optional breakfast ball off the first tee each day. If taken, the second ball must be played.\nGimmes: Within one standard putter length.\nLateral drops: All lost balls, out-of-bounds balls and balls in penalty areas receive lateral relief under our custom one-stroke penalty rule. Drop within two club lengths of the estimated entry point or loss location, no closer to the hole.\nMulligans: None after the opening tee shot.\nPreferred lies: None. Play it as it lies.\nBunkers: No improving your lie.\nHandicaps: Locked before the tournament. Everyone plays off Marcus.\nTees: Black/Silver every round.\nSnake: Conceded third putts count toward Snake.\nScorekeeping: Record individual gross scores, including gimmes and penalties.\nMatch play: All 18 holes count toward championship hole differential.\nDisputes: Resolve before teeing off on the next hole.","notes":[{"date":"2027-01-15","title":"Arrival day","detail":"Travel and check-in details to be confirmed."},{"date":"2027-01-18","title":"Champion crowned","detail":"The champion is confirmed after the final round. Departure details to be confirmed."}],"players":[{"id":"marcus","name":"Marcus Clifford","short":"Marcus","index":6.1},{"id":"sean","name":"Sean McCarthy","short":"Sean","index":10},{"id":"dray","name":"Draymond Washington","short":"Dray","index":15.8},{"id":"julio","name":"Julio Arjona","short":"Julio","index":23.1}],"rounds":[{"id":"r1","name":"Round I","date":"2027-01-16","time":"10:10","teams":[["dray","julio"],["marcus","sean"]],"strokes":{"marcus":0,"sean":4,"dray":11,"julio":20},"course":{"name":"Streamsong Red","short":"Red","designer":"Bill Coore & Ben Crenshaw","note":"A strategic course among large dunes. The 16th is a Biarritz par 3 with a deep swale through the green.","cardUrl":"https://www.streamsongresort.com/content/uploads/2026/02/Red-2021-Scorecard.pdf","par":72,"rating":70.4,"slope":130,"pars":[4,5,4,4,4,3,5,3,4,4,4,4,5,3,4,3,4,5],"si":[4,2,14,16,6,18,12,10,8,9,5,3,15,11,1,7,13,17]},"games":[{"id":"snake","hole":null,"prize":"Buys the first round of drinks for the group","stake":null},{"id":"ctp","hole":16,"prize":"","stake":1000},{"id":"sandies","hole":null,"prize":"","stake":null}],"final":false,"puttingWinner":null,"photo":null,"dinner":{"venue":"","paid":false,"drinks":false}},{"id":"r2","name":"Round II","date":"2027-01-17","time":"09:48","teams":[["dray","sean"],["marcus","julio"]],"strokes":{"marcus":0,"sean":4,"dray":11,"julio":19},"course":{"name":"Bone Valley","short":"Bone Valley","designer":"David McLay Kidd","note":"New course with natural ridges and bowls. Preview play, ahead of the January 26 grand opening. Walking only.","cardUrl":"https://www.streamsongresort.com/content/uploads/2026/10/Bone-Valley-Scorecard-2026.pdf","par":72,"rating":70.6,"slope":125,"pars":[4,4,3,5,4,4,3,4,5,4,4,3,4,5,4,3,4,5],"si":[5,7,13,9,1,17,15,3,11,6,12,18,2,14,16,10,4,8]},"games":[{"id":"snake","hole":null,"prize":"Buys the first round of drinks for the group","stake":null},{"id":"skins","hole":null,"prize":"","stake":200},{"id":"greenie","hole":12,"prize":"","stake":null}],"final":false,"puttingWinner":null,"photo":null,"dinner":{"venue":"","paid":false,"drinks":false}},{"id":"r3","name":"Final Round","date":"2027-01-18","time":"07:53","teams":[["dray","marcus"],["sean","julio"]],"strokes":{"marcus":0,"sean":4,"dray":11,"julio":19},"course":{"name":"Streamsong Black","short":"Black","designer":"Gil Hanse & Jim Wagner","note":"Large-scale contours and imaginative greens. The par-4 ninth plays to a punchbowl green beyond the windmill.","cardUrl":"https://www.streamsongresort.com/content/uploads/2026/02/Black-2021-Scorecard.pdf","par":73,"rating":71.1,"slope":127,"pars":[5,4,4,5,3,4,3,4,4,5,4,5,4,4,3,4,3,5],"si":[12,16,4,2,6,18,14,8,10,11,3,7,9,15,17,1,13,5]},"games":[{"id":"snake","hole":null,"prize":"Buys the first round of drinks for the group","stake":null},{"id":"ctp","hole":17,"prize":"","stake":1000},{"id":"birdies","hole":null,"prize":"","stake":null}],"final":false,"puttingWinner":null,"photo":null,"dinner":{"venue":"","paid":false,"drinks":false}}]}$seed$::jsonb) on conflict do nothing;
insert into sgc.site (current_edition) values ('2027') on conflict do nothing;
