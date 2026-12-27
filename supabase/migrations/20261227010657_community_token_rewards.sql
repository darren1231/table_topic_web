-- Upgrade after 0006_community.sql, including installations that granted USD rewards.
-- Run this complete transaction before deploying the matching website. Safe to re-run.
-- Existing ledger rows remain unchanged; legacy share_reward credit_usd no longer funds AI.
-- Reward: 20 tokens per first save by another member, 10 rewards per author / Taipei day.
begin;
create or replace function private.community_reward_tokens() returns integer
language sql immutable set search_path = '' as $$ select 20 $$;
revoke all on function private.community_reward_tokens() from public, anon, authenticated;

create or replace function public.community_save(p_post_id uuid, p_saved boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user(); v_post public.community_posts; v_save public.community_saves;
  v_new uuid; v_reward integer := 0; v_snapshot jsonb;
begin
  if p_saved is null then raise exception 'Invalid community input' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('community-save:' || v_user::text || p_post_id::text,0));
  select * into v_save from public.community_saves where post_id = p_post_id and user_id = v_user;
  select * into v_post from public.community_posts where id = p_post_id for share;
  if not found or v_post.status <> 'published' then
    -- 已收藏快照只供本人在本機寫入失敗後恢復；下架不公開給新收藏者。
    if v_save.id is not null then
      update public.community_saves set active = p_saved where id = v_save.id;
      return jsonb_build_object('post',v_save.snapshot || jsonb_build_object('saved',p_saved),'reward',0,'already',true);
    end if;
    raise exception 'Post unavailable' using errcode = '22023';
  end if;
  v_snapshot := private.community_post_json(p_post_id);
  if p_saved then
    insert into public.community_saves (post_id,user_id,snapshot) values (p_post_id,v_user,v_snapshot)
      on conflict (user_id,post_id) do nothing returning id into v_new;
    update public.community_saves set active = true where post_id = p_post_id and user_id = v_user;
    if v_new is not null and v_post.author_id <> v_user then
      -- 與既有代幣／額度動作使用相同作者鎖，序列化所有貼文的當日獎勵。
      perform pg_advisory_xact_lock(hashtextextended(v_post.author_id::text,0));
      if (select count(*) from public.token_ledger where user_id = v_post.author_id and day = private.token_today() and kind = 'share_reward')
        < private.community_reward_cap() then
        v_reward := private.community_reward_tokens();
        insert into public.token_ledger (user_id,day,kind,amount,detail) values (v_post.author_id,private.token_today(),'share_reward',v_reward,
          jsonb_build_object('community_save_id',v_new,'post_id',p_post_id));
      end if;
    end if;
  else update public.community_saves set active = false where post_id = p_post_id and user_id = v_user; end if;
  return jsonb_build_object('post',private.community_post_json(p_post_id),'reward',v_reward,'already',v_new is null);
end $$;
create or replace function public.get_my_ai_balance() returns table (spent numeric, bonus_credit numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  return query select
    (select coalesce(sum(u.estimated_cost),0::numeric) from public.ai_usage u where u.user_id = auth.uid()),
    (select coalesce(sum((t.detail->>'credit_usd')::numeric),0::numeric) from public.token_ledger t
      where t.user_id = auth.uid() and t.kind = 'exchange');
end $$;
revoke all on function public.community_save(uuid,boolean) from public,anon,authenticated;
grant execute on function public.community_save(uuid,boolean) to authenticated;
revoke all on function public.get_my_ai_balance() from public,anon,authenticated;
grant execute on function public.get_my_ai_balance() to authenticated;
drop function if exists private.community_reward_credit();
commit;
