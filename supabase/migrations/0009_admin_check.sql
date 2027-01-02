-- 部署步驟：先在 Supabase SQL Editor 將本檔整份執行一次，再合併新版後台。
-- 可重複執行；既有 admin_* RPC 的授權檢查維持不變。
create or replace function public.am_i_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_credit_admin();
  return true;
exception when insufficient_privilege then
  return false;
end;
$$;
revoke all on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;
