-- Keeps the site-wide photo count apart from accounts, so deleting an account cannot free up more paid photos.
begin;
create table private.photo_days (day date primary key, n int not null default 0);
alter table private.photo_days enable row level security;

create or replace function public.claim_photo_read() returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'utc')::date;
begin
  if me is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('photo_reads'));
  if coalesce((select n from private.photo_days where day = today), 0) >= 60
     or coalesce((select n from private.photo_reads where day = today and user_id = me), 0) >= 20 then return false; end if;
  insert into private.photo_days as d (day, n) values (today, 1) on conflict (day) do update set n = d.n + 1;
  insert into private.photo_reads as p (day, user_id, n) values (today, me, 1)
    on conflict (day, user_id) do update set n = p.n + 1;
  return true;
end $$;
commit;
