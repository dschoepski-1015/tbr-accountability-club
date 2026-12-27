-- Caps the automatic genre, mood and theme suggestions, which cost a little per book: 100 a day each, 300 a day for the whole site.
begin;
create table private.tag_days (day date primary key, n int not null default 0);
create table private.tag_reads (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  n int not null default 0,
  primary key (day, user_id)
);
create index on private.tag_reads (user_id);
alter table private.tag_days enable row level security;
alter table private.tag_reads enable row level security;

create function public.claim_tag_read() returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'utc')::date;
begin
  if me is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('tag_reads'));
  if coalesce((select n from private.tag_days where day = today), 0) >= 300
     or coalesce((select n from private.tag_reads where day = today and user_id = me), 0) >= 100 then return false; end if;
  insert into private.tag_days as d (day, n) values (today, 1) on conflict (day) do update set n = d.n + 1;
  insert into private.tag_reads as r (day, user_id, n) values (today, me, 1)
    on conflict (day, user_id) do update set n = r.n + 1;
  return true;
end $$;
revoke all on function public.claim_tag_read() from public, anon;
grant execute on function public.claim_tag_read() to authenticated;
commit;
