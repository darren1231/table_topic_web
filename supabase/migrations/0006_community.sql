-- 社群論壇第一版。請由專案擁有者在 Supabase Dashboard → SQL Editor → New query 執行。
-- 步驟：1. 先確認 0001～0005 已依序執行。2. 貼上本檔完整內容並按 Run。
-- 3. 確認交易成功後部署同版前端。4. 用兩個測試帳號驗證發布／收藏與 AI 餘額。
-- 本檔不含金鑰，不需在瀏覽器放入 service_role。所有社群表預設拒絕直接存取。
-- 可調常數：private.community_reward_credit()=1 美元 AI 額度；community_reward_cap()=10 次／作者／台北日。
-- share_reward 的 amount=0（不發代幣），detail.credit_usd 計入既有 AI 額度。取消收藏不刪除防重紀錄。
begin;
alter table public.token_ledger drop constraint token_ledger_kind_check;
alter table public.token_ledger add constraint token_ledger_kind_check
  check (kind in ('check_in', 'miss_penalty', 'makeup', 'penalty_refund', 'check_in_adjust', 'exchange', 'share_reward'));
create unique index token_ledger_community_save_idx on public.token_ledger ((detail ->> 'community_save_id')) where kind = 'share_reward';

create function private.community_reward_credit() returns numeric language sql immutable set search_path = '' as $$ select 1::numeric $$;
create function private.community_reward_cap() returns integer language sql immutable set search_path = '' as $$ select 10 $$;
create function private.community_user() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := auth.uid();
begin
  if v_id is null or not exists (select 1 from auth.users where id = v_id and email_confirmed_at is not null) then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  return v_id;
end $$;
create function private.community_content_valid(p_content jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_key text; v_limit integer;
begin
  if p_content is null or jsonb_typeof(p_content) <> 'object' or octet_length(p_content::text) > 40000 then return false; end if;
  if exists (select 1 from jsonb_object_keys(p_content) k where k not in
    ('title','before','after','grammarIssue','grammarExplanation','grammarRule','grammarExample','language','tags','topic','question')) then return false; end if;
  for v_key, v_limit in select * from (values ('title',100),('before',1000),('after',2000),('grammarIssue',1000),
    ('grammarExplanation',1000),('grammarRule',1000),('grammarExample',1000),('topic',100),('question',500)) as limits(key, max_length)
  loop
    if not (p_content ? v_key) or jsonb_typeof(p_content->v_key) <> 'string' or char_length(p_content->>v_key) > v_limit then return false; end if;
    if v_key in ('title','before','after') and regexp_replace(p_content->>v_key, '[[:space:]]', '', 'g') = '' then return false; end if;
  end loop;
  if jsonb_typeof(p_content->'tags') is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_content->'tags') > 10 then return false; end if;
  if exists (select 1 from jsonb_array_elements(p_content->'tags') tag where jsonb_typeof(tag) <> 'string'
    or char_length(tag #>> '{}') not between 1 and 30 or btrim(tag #>> '{}') = '') then return false; end if;
  return coalesce(p_content->>'language' in ('zh-TW','en-US','ja-JP','ar'), false);
end $$;

create table public.community_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) <= 40 and position('@' in nickname) = 0),
  anonymous boolean not null,
  rules_accepted_at timestamptz not null,
  check (anonymous or btrim(nickname) <> '')
);
create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text check (char_length(author_name) <= 40 and position('@' in author_name) = 0),
  created_at timestamptz not null default now(),
  status text not null default 'published' check (status in ('published','withdrawn','hidden')),
  content jsonb not null check (private.community_content_valid(content))
);
create index community_posts_latest_idx on public.community_posts (created_at desc, id desc) where status = 'published';
create table public.community_likes (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (post_id,user_id)
);
create table public.community_saves (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  active boolean not null default true,
  snapshot jsonb not null,
  unique (user_id,post_id)
);
create index community_saves_post_idx on public.community_saves (post_id) where active;
create table public.community_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  reason text not null check (char_length(reason) between 1 and 1000 and btrim(reason) <> ''),
  status text not null default 'open' check (status in ('open','resolved')),
  unique (post_id,reporter_id)
);
create index community_reports_latest_idx on public.community_reports (created_at desc,id desc);
alter table public.community_profiles enable row level security;
alter table public.community_posts enable row level security;
alter table public.community_likes enable row level security;
alter table public.community_saves enable row level security;
alter table public.community_reports enable row level security;
revoke all on public.community_profiles, public.community_posts, public.community_likes, public.community_saves, public.community_reports
  from public, anon, authenticated;

create function private.community_post_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select post.content || jsonb_build_object('id',post.id,'created_at',post.created_at,'author_name',post.author_name,
    'is_owner',post.author_id = auth.uid(),
    'like_count',(select count(*) from public.community_likes where post_id = post.id),
    'save_count',(select count(*) from public.community_saves where post_id = post.id and active),
    'liked',exists(select 1 from public.community_likes where post_id = post.id and user_id = auth.uid()),
    'saved',exists(select 1 from public.community_saves where post_id = post.id and user_id = auth.uid() and active))
  from public.community_posts post where post.id = p_id
$$;
create function public.community_profile() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := private.community_user();
begin
  return (select jsonb_build_object('nickname',nickname,'anonymous',anonymous,'rules_accepted',true)
    from public.community_profiles where user_id = v_user);
end $$;
create function public.community_set_profile(p_nickname text, p_anonymous boolean, p_accept_rules boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user();
begin
  if p_accept_rules is distinct from true or p_anonymous is null or p_nickname is null or char_length(p_nickname) > 40
    or position('@' in p_nickname) > 0 or not p_anonymous and btrim(p_nickname) = '' then
    raise exception 'Invalid community input' using errcode = '22023';
  end if;
  insert into public.community_profiles values (v_user,case when p_anonymous then '' else btrim(p_nickname) end,p_anonymous,now())
    on conflict (user_id) do update set nickname = excluded.nickname, anonymous = excluded.anonymous, rules_accepted_at = excluded.rules_accepted_at;
  return public.community_profile();
end $$;
create function public.community_publish(p_content jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user(); v_name text; v_id uuid;
begin
  if not private.community_content_valid(p_content) or not exists (select 1 from public.community_profiles where user_id = v_user) then
    raise exception 'Invalid community input' using errcode = '22023';
  end if;
  select case when anonymous then null else nickname end into v_name from public.community_profiles where user_id = v_user;
  insert into public.community_posts (author_id,author_name,content) values (v_user,v_name,p_content) returning id into v_id;
  return private.community_post_json(v_id);
end $$;
create function public.community_list(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.community_user();
  if p_page is null or p_page < 0 or p_page > 10000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(summary order by created_at desc,id desc) from (
    select p.id,p.created_at,jsonb_build_object('id',p.id,'created_at',p.created_at,'title',p.content->>'title',
      'excerpt',left(p.content->>'before',120),'language',p.content->>'language','author_name',p.author_name,
      'like_count',(select count(*) from public.community_likes where post_id = p.id),
      'save_count',(select count(*) from public.community_saves where post_id = p.id and active)) as summary
    from public.community_posts p where p.status = 'published' order by p.created_at desc,p.id desc limit 20 offset p_page * 20
  ) rows), '[]'::jsonb);
end $$;
create function public.community_get(p_post_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.community_user();
  if not exists (select 1 from public.community_posts where id = p_post_id and status = 'published') then
    raise exception 'Post unavailable' using errcode = '22023';
  end if;
  return private.community_post_json(p_post_id);
end $$;
create function public.community_withdraw(p_post_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user();
begin
  update public.community_posts set status = 'withdrawn' where id = p_post_id and author_id = v_user and status = 'published';
  if not found then raise exception 'Post unavailable' using errcode = '22023'; end if;
  return true;
end $$;
create function public.community_like(p_post_id uuid, p_liked boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user();
begin
  if p_liked is null or not exists (select 1 from public.community_posts where id = p_post_id and status = 'published') then
    raise exception 'Post unavailable' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('community-like:' || v_user::text || p_post_id::text,0));
  if p_liked then insert into public.community_likes values (p_post_id,v_user) on conflict do nothing;
  else delete from public.community_likes where post_id = p_post_id and user_id = v_user; end if;
  return private.community_post_json(p_post_id);
end $$;
create function public.community_save(p_post_id uuid, p_saved boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user(); v_post public.community_posts; v_save public.community_saves;
  v_new uuid; v_reward numeric := 0; v_snapshot jsonb;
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
        v_reward := private.community_reward_credit();
        insert into public.token_ledger (user_id,day,kind,amount,detail) values (v_post.author_id,private.token_today(),'share_reward',0,
          jsonb_build_object('credit_usd',v_reward,'community_save_id',v_new,'post_id',p_post_id));
      end if;
    end if;
  else update public.community_saves set active = false where post_id = p_post_id and user_id = v_user; end if;
  return jsonb_build_object('post',private.community_post_json(p_post_id),'reward',v_reward,'already',v_new is null);
end $$;
create function public.community_report(p_post_id uuid, p_reason text) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_user uuid := private.community_user();
begin
  if p_reason is null or char_length(p_reason) not between 1 and 1000 or regexp_replace(p_reason,'[[:space:]]','','g') = ''
    or not exists (select 1 from public.community_posts where id = p_post_id and status = 'published') then
    raise exception 'Invalid community input' using errcode = '22023';
  end if;
  insert into public.community_reports (post_id,reporter_id,reason) values (p_post_id,v_user,p_reason) on conflict (post_id,reporter_id) do nothing;
  return true;
end $$;
create function public.admin_community_reports(p_page integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_feedback_admin();
  if p_page is null or p_page < 0 or p_page > 10000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(item order by created_at desc,id desc) from (
    select r.id,r.created_at,jsonb_build_object('id',r.id,'post_id',r.post_id,'created_at',r.created_at,
      'reason',r.reason,'status',r.status,'title',p.content->>'title') item
    from public.community_reports r join public.community_posts p on p.id = r.post_id
    order by r.created_at desc,r.id desc limit 20 offset p_page * 20) rows),'[]'::jsonb);
end $$;
create function public.admin_community_hide(p_post_id uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_feedback_admin();
  update public.community_posts set status = 'hidden' where id = p_post_id;
  if not found then raise exception 'Post unavailable' using errcode = '22023'; end if;
  update public.community_reports set status = 'resolved' where post_id = p_post_id;
  return true;
end $$;
create or replace function public.get_my_ai_balance() returns table (spent numeric, bonus_credit numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  return query select
    (select coalesce(sum(u.estimated_cost),0::numeric) from public.ai_usage u where u.user_id = auth.uid()),
    (select coalesce(sum((t.detail->>'credit_usd')::numeric),0::numeric) from public.token_ledger t
      where t.user_id = auth.uid() and t.kind in ('exchange','share_reward'));
end $$;
-- 明確撤銷預設 PUBLIC／anon 權限；僅開放有身分檢查的公開 RPC。
do $$
declare f record;
begin
  for f in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('private','public') and (p.proname like 'community_%' or p.proname like 'admin_community_%')
  loop
    execute format('revoke all on function %I.%I(%s) from public, anon, authenticated',f.nspname,f.proname,f.args);
    if f.nspname = 'public' then execute format('grant execute on function %I.%I(%s) to authenticated',f.nspname,f.proname,f.args); end if;
  end loop;
end $$;
revoke all on function public.get_my_ai_balance() from public,anon,authenticated;
grant execute on function public.get_my_ai_balance() to authenticated;
commit;
