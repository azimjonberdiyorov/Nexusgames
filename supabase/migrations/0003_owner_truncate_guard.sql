-- Row-level DELETE triggers do not run for TRUNCATE; guard that path as well.
create or replace function public.protect_owner_truncate()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if exists (select 1 from public.user_roles where role = 'OWNER') then
    raise exception 'OWNER role is permanent';
  end if;
  return null;
end $$;

drop trigger if exists protect_owner_truncate on public.user_roles;
create trigger protect_owner_truncate before truncate on public.user_roles
  for each statement execute function public.protect_owner_truncate();
