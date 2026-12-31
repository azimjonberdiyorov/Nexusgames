-- 0001_init.sql already installs the permanent OWNER guard and the unique OWNER index.
-- Keep the XP settlement RPC aligned with that migration's bigint IDs and columns.
create or replace function public.award_xp_idempotent(
  p_user_id bigint,
  p_reason text,
  p_amount integer,
  p_ref text
)
returns void
language plpgsql
as $$
begin
  insert into public.xp_transactions (user_id, reason, amount, ref)
  values (p_user_id, p_reason, p_amount, p_ref)
  on conflict (user_id, reason, ref) do nothing;

  if found then
    update public.profiles
      set xp = greatest(0, xp + p_amount)
      where id = p_user_id;
  end if;
end;
$$;
