-- 執行步驟：確認正式庫已依序套用 0001–0007；在 Supabase SQL Editor 貼上整檔，執行一次。
-- 預設額度唯一來源為 private.ai_base_credit()；要調整全體預設額度須新增 migration 修改此函式。
-- 代幣與 AI 用量帳本只能新增，不能修改、逐筆刪除或清空；調錯請新增反向調整並寫明原因。刪帳號 cascade 除外。
-- 完成後以管理員測試加額、扣額、紀錄；一般使用者確認餘額。不可只執行部分段落。
begin;
create function private.forbid_ledger_mutation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 and not exists (select 1 from auth.users where id = old.user_id) then
      return old;
    end if;
  end if;
  raise exception 'ledger_append_only' using errcode = '42501';
end $$;
revoke all on function private.forbid_ledger_mutation() from public, anon, authenticated;

create trigger token_ledger_append_only_row before update or delete on public.token_ledger
  for each row execute function private.forbid_ledger_mutation();
create trigger token_ledger_append_only_truncate before truncate on public.token_ledger
  for each statement execute function private.forbid_ledger_mutation();
create trigger ai_usage_append_only_row before update or delete on public.ai_usage
  for each row execute function private.forbid_ledger_mutation();
create trigger ai_usage_append_only_truncate before truncate on public.ai_usage
  for each statement execute function private.forbid_ledger_mutation();

alter table public.token_ledger drop constraint token_ledger_kind_check;
alter table public.token_ledger add constraint token_ledger_kind_check check
  (kind in ('check_in', 'miss_penalty', 'makeup', 'penalty_refund', 'check_in_adjust', 'exchange', 'share_reward', 'admin_credit'));
alter table public.token_ledger add constraint token_ledger_admin_credit_check check
  (kind <> 'admin_credit' or (amount = 0 and detail ?& array['credit_usd', 'reason', 'admin_id']));

create function private.ai_base_credit() returns numeric
language sql immutable security definer set search_path = '' as $$ select 1::numeric $$;
revoke all on function private.ai_base_credit() from public, anon, authenticated;

create function private.require_credit_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users u join public.app_admins a on lower(a.email) = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
end $$;
revoke all on function private.require_credit_admin() from public, anon, authenticated;

create function public.admin_list_ai_credit()
returns table (user_id uuid, email text, spent numeric, bonus_credit numeric, base_credit numeric, remaining numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_credit_admin();
  return query
    with costs as (select u.user_id, sum(u.estimated_cost) total from public.ai_usage u group by u.user_id),
    bonuses as (select l.user_id, sum((l.detail ->> 'credit_usd')::numeric) total from public.token_ledger l
      where l.kind in ('exchange', 'admin_credit') group by l.user_id)
    select u.id, u.email::text, coalesce(c.total, 0), coalesce(b.total, 0), private.ai_base_credit(),
      greatest(0, private.ai_base_credit() + coalesce(b.total, 0) - coalesce(c.total, 0))
    from auth.users u left join costs c on c.user_id = u.id left join bonuses b on b.user_id = u.id
    order by lower(u.email), u.id;
end $$;
revoke all on function public.admin_list_ai_credit() from public, anon, authenticated;
grant execute on function public.admin_list_ai_credit() to authenticated;

create function public.admin_adjust_ai_credit(p_user_id uuid, p_credit_usd numeric, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_remaining numeric; v_id uuid;
begin
  perform private.require_credit_admin();
  if p_credit_usd is null or p_credit_usd = 0 or abs(p_credit_usd) > 100
    or p_credit_usd <> trunc(p_credit_usd, 4) or p_credit_usd::text in ('NaN', 'Infinity', '-Infinity')
    or p_reason is null or p_reason !~ '[^[:space:]]' or char_length(p_reason) > 200 then
    raise exception 'invalid_credit_adjustment' using errcode = '22023';
  end if;
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'invalid_credit_adjustment' using errcode = '22023';
  end if;
  -- Serialize adjustments with existing token exchanges/check-ins for this user.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  select private.ai_base_credit()
    + (select coalesce(sum((l.detail ->> 'credit_usd')::numeric), 0) from public.token_ledger l
      where l.user_id = p_user_id and l.kind in ('exchange', 'admin_credit'))
    - (select coalesce(sum(u.estimated_cost), 0) from public.ai_usage u where u.user_id = p_user_id)
    + p_credit_usd into v_remaining;
  if v_remaining < 0 then raise exception 'insufficient_ai_credit' using errcode = '22023'; end if;
  insert into public.token_ledger(user_id, day, kind, amount, detail)
    values (p_user_id, private.token_today(), 'admin_credit', 0,
      jsonb_build_object('credit_usd', p_credit_usd, 'reason', btrim(p_reason), 'admin_id', auth.uid())) returning id into v_id;
  return jsonb_build_object('id', v_id, 'remaining', v_remaining);
end $$;
revoke all on function public.admin_adjust_ai_credit(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.admin_adjust_ai_credit(uuid, numeric, text) to authenticated;

create function public.admin_list_ai_credit_adjustments(p_user_id uuid)
returns table (id uuid, created_at timestamptz, admin_email text, email text, credit_usd numeric, reason text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_credit_admin();
  return query select l.id, l.created_at, a.email::text, u.email::text,
    (l.detail ->> 'credit_usd')::numeric, l.detail ->> 'reason'
    from public.token_ledger l join auth.users u on u.id = l.user_id
    left join auth.users a on a.id = (l.detail ->> 'admin_id')::uuid
    where l.user_id = p_user_id and l.kind = 'admin_credit' order by l.created_at desc, l.id desc;
end $$;
revoke all on function public.admin_list_ai_credit_adjustments(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_ai_credit_adjustments(uuid) to authenticated;

drop function public.get_my_ai_balance();
create function public.get_my_ai_balance() returns table (spent numeric, bonus_credit numeric, base_credit numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  return query select
    (select coalesce(sum(u.estimated_cost), 0) from public.ai_usage u where u.user_id = auth.uid()),
    (select coalesce(sum((l.detail ->> 'credit_usd')::numeric), 0) from public.token_ledger l
      where l.user_id = auth.uid() and l.kind in ('exchange', 'admin_credit')), private.ai_base_credit();
end $$;
revoke all on function public.get_my_ai_balance() from public, anon, authenticated;
grant execute on function public.get_my_ai_balance() to authenticated;
commit;
