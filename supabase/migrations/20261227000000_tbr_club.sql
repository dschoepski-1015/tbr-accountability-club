-- TBR Accountability Club: tables, privacy rules and group functions.
-- Safe to run once in a new Supabase project (SQL Editor, or as a migration).
begin;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------- people and groups ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Reader' check (char_length(btrim(display_name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create table public.reading_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  invite_code text not null unique default left(replace(gen_random_uuid()::text, '-', ''), 12),
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
-- One group per person for now: user_id is the key.
create table public.group_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  group_id uuid not null references public.reading_groups(id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index on public.group_members (group_id, joined_at);

create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rerolls int not null default 1 check (rerolls between 0 and 10),
  start_days int not null default 7 check (start_days between 1 and 365),
  humor text not null default 'full' check (humor in ('full', 'gentle')),
  tribunal boolean not null default true,
  share_default boolean not null default true,
  share_streak boolean not null default true
);

-- ---------- library ----------
create table public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  author text not null default '' check (char_length(author) <= 200),
  format text not null default 'physical' check (format in ('physical', 'digital', 'audiobook')),
  genre text not null default '' check (char_length(genre) <= 100),
  subgenre text not null default '' check (char_length(subgenre) <= 100),
  pages int check (pages > 0),
  minutes int check (minutes > 0),
  moods text[] not null default '{}' check (cardinality(moods) <= 12),
  themes text[] not null default '{}' check (cardinality(themes) <= 12),
  series text not null default '' check (char_length(series) <= 200),
  series_no numeric,
  status text not null default 'unread' check (status in ('unread', 'reading', 'paused', 'dnf', 'finished')),
  confirmed boolean not null default false,
  resting boolean not null default false,
  added_date date,
  started date,
  finished date,
  last_activity date,
  times_abandoned int not null default 0 check (times_abandoned >= 0),
  current_page int check (current_page >= 0),
  cover text check (cover ~ '^[0-9]{1,12}$'),            -- Open Library cover number
  queued_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index on public.books (user_id);

create table public.book_ownership (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  date_acquired date,
  ownership_date_confidence text not null default 'exact' check (ownership_date_confidence in ('exact', 'approximate')),
  foreign key (book_id, user_id) references public.books (id, user_id) on delete cascade
);
create index on public.book_ownership (user_id);

create table public.reading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid,
  title text not null default '' check (char_length(title) <= 300),
  date date not null,
  minutes int check (minutes > 0),
  page int check (page > 0),
  created_at timestamptz not null default now(),
  foreign key (book_id, user_id) references public.books (id, user_id) on delete set null (book_id)
);
create index on public.reading_sessions (user_id, date desc);

-- ---------- selections ----------
create table public.book_selection_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid,                                           -- emptied if the book is later removed
  title text not null check (char_length(title) <= 300),  -- kept, so the record survives
  author text not null default '' check (char_length(author) <= 200),
  format text not null default 'physical',
  cover text check (cover ~ '^[0-9]{1,12}$'),
  selection_method text not null check (selection_method in ('wheel', 'blind_date', 'redeem')),
  selection_date timestamptz not null default now(),
  accepted boolean,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rerolled', 'tribunal', 'rejected', 'bypassed')),
  rejection_reason text check (char_length(rejection_reason) <= 200),
  group_visible boolean not null default false,
  session_id uuid not null,
  reroll_no int not null default 0 check (reroll_no >= 0),
  pool_size int not null check (pool_size > 0),
  filters text[] not null default '{}' check (cardinality(filters) <= 20),
  began_at timestamptz,
  completed_at timestamptz,
  repented boolean not null default false,
  unique (id, user_id),
  check ((status = 'pending') = (accepted is null)),
  foreign key (book_id, user_id) references public.books (id, user_id) on delete set null (book_id)
);
create index on public.book_selection_history (user_id, selection_date desc);
create unique index one_pending_selection on public.book_selection_history (user_id) where status = 'pending';

-- A draw is stamped by the server, comes only from a confirmed book, and cannot be rewritten afterwards.
create function private.guard_selection() returns trigger language plpgsql set search_path = '' as $$
declare b public.books;
begin
  if tg_op = 'INSERT' then
    select * into b from public.books where id = new.book_id and user_id = new.user_id;
    if not found or not b.confirmed or b.resting then
      raise exception 'Selections must come from your confirmed library';
    end if;
    new.title := b.title; new.author := b.author; new.format := b.format; new.cover := b.cover;
    new.selection_date := now(); new.accepted := null; new.status := 'pending';
    new.rejection_reason := null; new.began_at := null; new.completed_at := null; new.repented := false;
    return new;
  end if;
  new.id := old.id; new.user_id := old.user_id;
  if new.book_id is not null then new.book_id := old.book_id; end if;
  new.title := old.title; new.author := old.author; new.format := old.format;
  new.selection_method := old.selection_method; new.selection_date := old.selection_date;
  new.session_id := old.session_id; new.reroll_no := old.reroll_no;
  new.pool_size := old.pool_size; new.filters := old.filters;
  if old.accepted is not null then
    new.accepted := old.accepted; new.status := old.status; new.rejection_reason := old.rejection_reason;
  end if;
  return new;
end $$;
create trigger guard_selection before insert or update on public.book_selection_history
  for each row execute function private.guard_selection();

-- ---------- tribunal ----------
create table public.tribunal_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid,
  selection_history_id uuid not null unique,
  case_status text not null default 'open' check (case_status in ('open', 'closed')),
  verdict text check (char_length(verdict) <= 300),
  verdict_kind text check (verdict_kind in ('justified', 'unjustified', 'dramatic', 'hung', 'noshow', 'withdrawn')),
  sentence text check (sentence in ('offered', 'served', 'commuted', 'repented')),
  reason text not null check (char_length(reason) <= 200),
  plea text not null default '' check (char_length(plea) <= 400),
  before_group boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (book_id, user_id) references public.books (id, user_id) on delete set null (book_id),
  foreign key (selection_history_id, user_id) references public.book_selection_history (id, user_id) on delete cascade
);
create index on public.tribunal_cases (user_id, created_at desc);

create function private.guard_case() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.case_status := 'open'; new.verdict := null; new.verdict_kind := null; new.sentence := null;
    return new;
  end if;
  new.id := old.id; new.user_id := old.user_id; new.selection_history_id := old.selection_history_id;
  new.reason := old.reason; new.plea := old.plea; new.created_at := old.created_at;
  if old.case_status = 'closed' then
    new.case_status := old.case_status; new.verdict := old.verdict; new.verdict_kind := old.verdict_kind;
  end if;
  return new;
end $$;
create trigger guard_case before insert or update on public.tribunal_cases
  for each row execute function private.guard_case();

create table public.tribunal_votes (
  id uuid primary key default gen_random_uuid(),
  tribunal_case_id uuid not null references public.tribunal_cases(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  vote text not null check (vote in ('justified', 'unjustified', 'dramatic')),
  comment text not null default '' check (char_length(comment) <= 400),
  created_at timestamptz not null default now(),
  unique (tribunal_case_id, voter_id)
);
create index on public.tribunal_votes (voter_id);
create table public.tribunal_comments (
  id uuid primary key default gen_random_uuid(),
  tribunal_case_id uuid not null references public.tribunal_cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  comment text not null check (char_length(comment) between 1 and 400),
  created_at timestamptz not null default now()
);
create index on public.tribunal_comments (tribunal_case_id);
create index on public.tribunal_comments (user_id);
create table public.selection_witnesses (
  selection_id uuid not null references public.book_selection_history(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (selection_id, user_id)
);
create index on public.selection_witnesses (user_id);

-- ---------- who may see what ----------
create function private.my_group() returns uuid language sql stable security definer set search_path = '' as
$$ select group_id from public.group_members where user_id = (select auth.uid()) $$;

create function private.shares_group(other uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.group_members where user_id = other and group_id = private.my_group()) $$;

create function private.can_see_selection(sel uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.book_selection_history s where s.id = sel and s.group_visible and private.shares_group(s.user_id)) $$;

create function private.can_comment(c uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.tribunal_cases t where t.id = c and private.can_see_selection(t.selection_history_id)) $$;

create function private.can_judge(c uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select private.can_comment(c) and exists (select 1 from public.tribunal_cases t where t.id = c and t.case_status = 'open' and t.user_id <> (select auth.uid())) $$;

revoke all on all functions in schema private from public;
grant execute on function private.my_group(), private.shares_group(uuid), private.can_see_selection(uuid), private.can_comment(uuid), private.can_judge(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','reading_groups','group_members','user_settings','books','book_ownership','reading_sessions',
    'book_selection_history','tribunal_cases','tribunal_votes','tribunal_comments','selection_witnesses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  -- Your own rows only. Friends never read these tables; they get club_feed() below.
  foreach t in array array['user_settings','books','book_ownership','reading_sessions'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy own_rows on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
  -- The permanent record: no delete.
  foreach t in array array['book_selection_history','tribunal_cases'] loop
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy own_read on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy own_add on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy own_edit on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
create policy read_club on public.profiles for select to authenticated using (id = (select auth.uid()) or private.shares_group(id));
create policy edit_own on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select on public.tribunal_votes to authenticated;
grant insert (tribunal_case_id, voter_id, vote, comment), update (tribunal_case_id, voter_id, vote, comment) on public.tribunal_votes to authenticated;
create policy read_own on public.tribunal_votes for select to authenticated using (voter_id = (select auth.uid()));
create policy cast_vote on public.tribunal_votes for insert to authenticated with check (voter_id = (select auth.uid()) and private.can_judge(tribunal_case_id));
create policy change_vote on public.tribunal_votes for update to authenticated using (voter_id = (select auth.uid())) with check (voter_id = (select auth.uid()) and private.can_judge(tribunal_case_id));

grant insert (id, tribunal_case_id, user_id, comment) on public.tribunal_comments to authenticated;
create policy add_comment on public.tribunal_comments for insert to authenticated with check (user_id = (select auth.uid()) and private.can_comment(tribunal_case_id));

grant insert (selection_id, user_id) on public.selection_witnesses to authenticated;
create policy add_witness on public.selection_witnesses for insert to authenticated with check (user_id = (select auth.uid()) and private.can_see_selection(selection_id));

-- ---------- sign-up and group upkeep ----------
create function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 40), ''), 'Reader'));
  return new;
end $$;
create trigger tbr_new_user after insert on auth.users for each row execute function private.new_user();

-- When someone leaves: hand the group to its longest-standing member, or close it if empty.
create function private.tidy_group() returns trigger language plpgsql security definer set search_path = '' as $$
declare heir uuid;
begin
  select user_id into heir from public.group_members where group_id = old.group_id order by joined_at limit 1;
  if heir is null then
    delete from public.reading_groups where id = old.group_id;
  else
    update public.reading_groups g set owner_id = heir where g.id = old.group_id
      and not exists (select 1 from public.group_members m where m.group_id = g.id and m.user_id = g.owner_id);
  end if;
  return null;
end $$;
create trigger tidy_group after delete on public.group_members for each row execute function private.tidy_group();
revoke all on all functions in schema private from public;

create function public.create_group(group_name text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); g uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from public.group_members where user_id = me) then raise exception 'You are already in a group'; end if;
  insert into public.reading_groups (name, owner_id) values (btrim(group_name), me) returning id into g;
  insert into public.group_members (user_id, group_id) values (me, g);
end $$;

create function public.invite_preview(code text) returns text language sql stable security definer set search_path = '' as
$$ select name from public.reading_groups where invite_code = lower(btrim(code)) and auth.uid() is not null $$;

create function public.join_group(code text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); g uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select id into g from public.reading_groups where invite_code = lower(btrim(code)) for update;
  if g is null then raise exception 'That invite does not work any more. Ask for a fresh link.'; end if;
  if exists (select 1 from public.group_members where user_id = me and group_id = g) then return; end if;
  if exists (select 1 from public.group_members where user_id = me) then raise exception 'Leave your current group first'; end if;
  if (select count(*) from public.group_members where group_id = g) >= 30 then raise exception 'That group is full'; end if;
  insert into public.group_members (user_id, group_id) values (me, g);
end $$;

create function public.leave_group() returns void language sql security definer set search_path = '' as
$$ delete from public.group_members where user_id = auth.uid() $$;

create function public.remove_member(member uuid) returns void language sql security definer set search_path = '' as
$$ delete from public.group_members m using public.reading_groups g
   where m.user_id = member and m.group_id = g.id and g.owner_id = auth.uid() and member <> auth.uid() $$;

create function public.new_invite() returns void language sql security definer set search_path = '' as
$$ update public.reading_groups set invite_code = left(replace(gen_random_uuid()::text, '-', ''), 12) where owner_id = auth.uid() and id = private.my_group() $$;

create function public.delete_my_account() returns void language sql security definer set search_path = '' as
$$ delete from auth.users where id = auth.uid() $$;

-- Everything the group may see, and nothing else. An undecided blind date keeps its title sealed.
create function public.club_feed() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g uuid := private.my_group(); me uuid := auth.uid(); out jsonb;
begin
  if me is null or g is null then return null; end if;
  with m as (select gm.user_id, gm.joined_at, coalesce(us.share_streak, true) as streak
      from public.group_members gm left join public.user_settings us on us.user_id = gm.user_id where gm.group_id = g),
  s as (select x.*, (x.selection_method = 'blind_date' and x.status = 'pending') as sealed
      from m cross join lateral (select * from public.book_selection_history h where h.user_id = m.user_id and h.group_visible
        order by h.selection_date desc limit 40) x),
  c as (select t.*, h.title, h.author, h.format, h.cover from public.tribunal_cases t
      join public.book_selection_history h on h.id = t.selection_history_id
      join m on m.user_id = t.user_id where h.group_visible order by t.created_at desc limit 200),
  v as (select t.* from public.tribunal_votes t join c on c.id = t.tribunal_case_id),
  k as (select t.* from public.tribunal_comments t join c on c.id = t.tribunal_case_id),
  w as (select t.* from public.selection_witnesses t join s on s.id = t.selection_id),
  people as (select user_id as id from m union select voter_id from v union select user_id from k union select user_id from w)
  select jsonb_build_object(
    'group', (select jsonb_build_object('id', r.id, 'name', r.name, 'invite_code', r.invite_code, 'mine', r.owner_id = me) from public.reading_groups r where r.id = g),
    'names', (select jsonb_object_agg(p.id, p.display_name) from public.profiles p join people on people.id = p.id),
    'club', (select jsonb_object_agg(m.user_id, jsonb_build_object(
        'joined_at', m.joined_at,
        'days', case when m.streak then coalesce((select jsonb_agg(d.date order by d.date desc) from
            (select distinct r.date from public.reading_sessions r where r.user_id = m.user_id order by r.date desc limit 60) d), '[]'::jsonb) end,
        'selections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'user_id', s.user_id,
            'title', case when s.sealed then '' else s.title end, 'author', case when s.sealed then '' else s.author end,
            'format', case when s.sealed then null else s.format end, 'cover', case when s.sealed then null else s.cover end,
            'selection_method', s.selection_method, 'selection_date', s.selection_date, 'accepted', s.accepted, 'status', s.status,
            'rejection_reason', s.rejection_reason, 'began_at', s.began_at, 'completed_at', s.completed_at, 'repented', s.repented)
            order by s.selection_date desc) from s where s.user_id = m.user_id), '[]'::jsonb),
        'cases', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'user_id', c.user_id, 'selection_history_id', c.selection_history_id,
            'title', c.title, 'author', c.author, 'format', c.format, 'cover', c.cover, 'reason', c.reason, 'plea', c.plea,
            'case_status', c.case_status, 'verdict', c.verdict, 'verdict_kind', c.verdict_kind, 'sentence', c.sentence, 'created_at', c.created_at)
            order by c.created_at desc) from c where c.user_id = m.user_id), '[]'::jsonb))) from m),
    'votes', coalesce((select jsonb_agg(to_jsonb(v)) from v), '[]'::jsonb),
    'comments', coalesce((select jsonb_agg(to_jsonb(k)) from k), '[]'::jsonb),
    'witnesses', coalesce((select jsonb_agg(to_jsonb(w)) from w), '[]'::jsonb)) into out;
  return out;
end $$;

revoke all on function public.create_group(text), public.invite_preview(text), public.join_group(text), public.leave_group(), public.remove_member(uuid),
  public.new_invite(), public.delete_my_account(), public.club_feed() from public, anon;
grant execute on function public.create_group(text), public.invite_preview(text), public.join_group(text), public.leave_group(), public.remove_member(uuid),
  public.new_invite(), public.delete_my_account(), public.club_feed() to authenticated;

commit;
