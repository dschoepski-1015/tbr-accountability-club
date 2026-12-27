-- Caps photo reading, which costs money per photo: 20 a day each, 60 a day for the whole site.
begin;
create table private.photo_reads (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  n int not null default 0,
  primary key (day, user_id)
);
create index on private.photo_reads (user_id);
alter table private.photo_reads enable row level security;

create function public.claim_photo_read() returns boolean language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); today date := (now() at time zone 'utc')::date;
begin
  if me is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('photo_reads'));
  delete from private.photo_reads where day < today - 7;
  if coalesce((select sum(n) from private.photo_reads where day = today), 0) >= 60
     or coalesce((select n from private.photo_reads where day = today and user_id = me), 0) >= 20 then return false; end if;
  insert into private.photo_reads as p (day, user_id, n) values (today, me, 1)
    on conflict (day, user_id) do update set n = p.n + 1;
  return true;
end $$;
revoke all on function public.claim_photo_read() from public, anon;
grant execute on function public.claim_photo_read() to authenticated;
commit;
