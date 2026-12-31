-- NEXUS GAMES — Consolidated Security Hardening Migration (Do NOT run blindly against live DB)
-- Adds permanent single-OWNER protection trigger and idempotent XP settlement RPC.

create unique index if not exists uq_single_permanent_owner
  on public.user_roles (role)
  where role = 'OWNER';

create or replace function public.protect_owner_role()
returns trigger
language plpgsql
as $$
begin
  if TG_OP = 'DELETE' and OLD.role = 'OWNER' then
    raise exception 'Permanent OWNER role cannot be deleted';
  end if;
  if TG_OP = 'UPDATE' and OLD.role = 'OWNER' and NEW.role <> 'OWNER' then
    raise exception 'Permanent OWNER role cannot be changed or demoted';
  end if;
  return coalesce(NEW, OLD);
end;
$$;

drop trigger if exists trg_protect_owner_role on public.user_roles;
create trigger trg_protect_owner_role
  before update or delete on public.user_roles
  for each row execute function public.protect_owner_role();

create or replace function public.award_xp_idempotent(
  p_user_id uuid,
  p_match_id uuid,
  p_reason text,
  p_delta integer,
  p_key text
)
returns void
language plpgsql
as $$
begin
  insert into public.xp_transactions (user_id, match_id, reason, delta, idempotency_key)
  values (p_user_id, p_match_id, p_reason, p_delta, p_key)
  on conflict (idempotency_key) do nothing;

  if found then
    update public.profiles
      set xp_total = greatest(0, xp_total + p_delta),
          updated_at = now()
      where id = p_user_id;
  end if;
end;
$$;
