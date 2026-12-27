-- Lets a group's owner rename it.
create function public.rename_group(group_name text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.reading_groups set name = btrim(group_name) where owner_id = auth.uid() and id = private.my_group();
  if not found then raise exception 'Only the person who runs the group can rename it'; end if;
end $$;
revoke all on function public.rename_group(text) from public, anon;
grant execute on function public.rename_group(text) to authenticated;
