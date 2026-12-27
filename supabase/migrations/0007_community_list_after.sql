-- 社群列表原句／改善句摘要。請由專案擁有者在 Supabase Dashboard → SQL Editor → New query 執行。
-- 1. 先確認 0001～0006 已依序套用；0006 已部署，不要修改或重跑。
-- 2. 貼上本檔完整內容，整檔執行一次；不要只選取其中幾行。
-- 3. 確認交易成功，再部署同版前端；以登入帳號驗證列表同時顯示原句及改善句。
-- 僅替換既有列表 RPC，保留身分驗證、分頁、排序及原有 EXECUTE 權限；不變更表格或獎勵。
begin;
create or replace function public.community_list(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.community_user();
  if p_page is null or p_page < 0 or p_page > 10000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(summary order by created_at desc,id desc) from (
    select p.id,p.created_at,jsonb_build_object('id',p.id,'created_at',p.created_at,'title',p.content->>'title',
      'excerpt',left(p.content->>'before',120),'after',left(p.content->>'after',120),
      'language',p.content->>'language','author_name',p.author_name,
      'like_count',(select count(*) from public.community_likes where post_id = p.id),
      'save_count',(select count(*) from public.community_saves where post_id = p.id and active)) as summary
    from public.community_posts p where p.status = 'published' order by p.created_at desc,p.id desc limit 20 offset p_page * 20
  ) rows), '[]'::jsonb);
end $$;
commit;
