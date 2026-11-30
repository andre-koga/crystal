-- Core schema for Crystal.
--
-- Security model:
--   * Every table has RLS limited to the owning user (auth.uid()).
--   * Supabase grants new public tables to anon/authenticated by default, so each table
--     below revokes everything first and grants back only what the browser needs.
--   * Anything that must not be forgeable from the browser (chat messages, thread phase,
--     encrypted keys, placement history, billing) is written only by server code using the
--     service role, after the server has verified the user.

create extension if not exists pgcrypto with schema extensions;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- profiles (created in the previous migration): tighten grants
-- ---------------------------------------------------------------------------
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- provider_keys: BYOK keys, encrypted by the server (AES-256-GCM)
-- ---------------------------------------------------------------------------
create table public.provider_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('openai', 'anthropic', 'google', 'openrouter')),
  encrypted_key text not null,
  iv text not null,
  key_version smallint not null default 1,
  key_last4 text not null check (char_length(key_last4) between 1 and 4),
  default_model text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  last_verified_at timestamptz,
  unique (user_id, provider)
);

-- At most one default key per user.
create unique index provider_keys_one_default_per_user
  on public.provider_keys (user_id) where is_default;

alter table public.provider_keys enable row level security;

create policy "provider_keys_select_own" on public.provider_keys
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "provider_keys_update_own" on public.provider_keys
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "provider_keys_delete_own" on public.provider_keys
  for delete to authenticated using ((select auth.uid()) = user_id);

-- The browser can never read ciphertext or the IV, and cannot insert keys: server only.
revoke all on table public.provider_keys from anon, authenticated;
grant select (id, user_id, provider, key_last4, default_model, is_default, created_at, last_verified_at)
  on table public.provider_keys to authenticated;
grant update (default_model, is_default) on table public.provider_keys to authenticated;
grant delete on table public.provider_keys to authenticated;

-- ---------------------------------------------------------------------------
-- topics: nodes of the knowledge graph. parent_id null = attached to the virtual "YOU" root.
-- ---------------------------------------------------------------------------
create table public.topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  summary text not null default '' check (char_length(summary) <= 2000),
  pos_x double precision,
  pos_y double precision,
  created_by text not null default 'user' check (created_by in ('user', 'ai')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  check (parent_id is distinct from id),
  -- Composite FK guarantees a parent belongs to the same user. Deleting a topic deletes its subtopics.
  foreign key (user_id, parent_id) references public.topics (user_id, id) on delete cascade
);

create index topics_user_parent_idx on public.topics (user_id, parent_id);

create trigger topics_set_updated_at
  before update on public.topics
  for each row execute function public.set_updated_at();

create function public.prevent_topic_cycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id is null then
    return new;
  end if;
  if exists (
    with recursive ancestors as (
      select t.id, t.parent_id from public.topics t where t.id = new.parent_id
      union all
      select t.id, t.parent_id from public.topics t join ancestors a on t.id = a.parent_id
    )
    select 1 from ancestors where id = new.id
  ) then
    raise exception 'a topic cannot be moved under itself or one of its subtopics'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.prevent_topic_cycle() from public, anon, authenticated;

create trigger topics_prevent_cycle
  before insert or update of parent_id on public.topics
  for each row execute function public.prevent_topic_cycle();

alter table public.topics enable row level security;

create policy "topics_select_own" on public.topics
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "topics_insert_own" on public.topics
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "topics_update_own" on public.topics
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "topics_delete_own" on public.topics
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.topics from anon, authenticated;
grant select on table public.topics to authenticated;
grant insert (parent_id, title, summary, pos_x, pos_y) on table public.topics to authenticated;
grant update (parent_id, title, summary, pos_x, pos_y) on table public.topics to authenticated;
grant delete on table public.topics to authenticated;

-- ---------------------------------------------------------------------------
-- topic_edges: links between related topics (the hierarchy lives in topics.parent_id)
-- ---------------------------------------------------------------------------
create table public.topic_edges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_topic_id uuid not null,
  target_topic_id uuid not null,
  label text check (label is null or char_length(label) <= 120),
  created_at timestamptz not null default now(),
  check (source_topic_id <> target_topic_id),
  foreign key (user_id, source_topic_id) references public.topics (user_id, id) on delete cascade,
  foreign key (user_id, target_topic_id) references public.topics (user_id, id) on delete cascade
);

-- A link between two topics is undirected: A-B and B-A are the same link.
create unique index topic_edges_unique_pair
  on public.topic_edges (user_id, least(source_topic_id, target_topic_id), greatest(source_topic_id, target_topic_id));

alter table public.topic_edges enable row level security;

create policy "topic_edges_select_own" on public.topic_edges
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "topic_edges_insert_own" on public.topic_edges
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "topic_edges_update_own" on public.topic_edges
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "topic_edges_delete_own" on public.topic_edges
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.topic_edges from anon, authenticated;
grant select on table public.topic_edges to authenticated;
grant insert (source_topic_id, target_topic_id, label) on table public.topic_edges to authenticated;
grant update (label) on table public.topic_edges to authenticated;
grant delete on table public.topic_edges to authenticated;

-- ---------------------------------------------------------------------------
-- threads: one tutoring conversation. topic_id is null until placed on the graph.
-- ---------------------------------------------------------------------------
create table public.threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  topic_id uuid,
  title text not null default 'New thread' check (char_length(btrim(title)) between 1 and 200),
  phase text not null default 'awaiting_explanation' check (phase in ('awaiting_explanation', 'tutoring')),
  provider text check (provider is null or provider in ('openai', 'anthropic', 'google', 'openrouter')),
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  -- Deleting a topic keeps its threads and leaves them unplaced.
  foreign key (user_id, topic_id) references public.topics (user_id, id) on delete set null (topic_id)
);

create index threads_user_topic_idx on public.threads (user_id, topic_id, updated_at desc);

create trigger threads_set_updated_at
  before update on public.threads
  for each row execute function public.set_updated_at();

alter table public.threads enable row level security;

create policy "threads_select_own" on public.threads
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "threads_insert_own" on public.threads
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "threads_update_own" on public.threads
  for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "threads_delete_own" on public.threads
  for delete to authenticated using ((select auth.uid()) = user_id);

-- phase, provider and model are server-controlled (they drive teacher mode).
revoke all on table public.threads from anon, authenticated;
grant select on table public.threads to authenticated;
grant insert (topic_id, title) on table public.threads to authenticated;
grant update (topic_id, title) on table public.threads to authenticated;
grant delete on table public.threads to authenticated;

-- ---------------------------------------------------------------------------
-- messages: written only by the server so assistant turns cannot be forged from the browser
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 50000),
  kind text not null default 'reply' check (kind in ('explanation', 'reply', 'question', 'correction', 'hint')),
  created_at timestamptz not null default now(),
  foreign key (user_id, thread_id) references public.threads (user_id, id) on delete cascade
);

create index messages_thread_created_idx on public.messages (thread_id, created_at);

alter table public.messages enable row level security;

create policy "messages_select_own" on public.messages
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.messages from anon, authenticated;
grant select on table public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- placement_events: lets the user undo an AI placement. Server writes only.
-- ---------------------------------------------------------------------------
create table public.placement_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  thread_id uuid not null,
  action text not null check (action in ('created_topic', 'attached_to_topic')),
  topic_id uuid,
  previous_state jsonb not null default '{}'::jsonb,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (user_id, thread_id) references public.threads (user_id, id) on delete cascade,
  foreign key (user_id, topic_id) references public.topics (user_id, id) on delete set null (topic_id)
);

create index placement_events_thread_idx on public.placement_events (thread_id, created_at desc);

alter table public.placement_events enable row level security;

create policy "placement_events_select_own" on public.placement_events
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.placement_events from anon, authenticated;
grant select on table public.placement_events to authenticated;

-- ---------------------------------------------------------------------------
-- Billing: written only by the Stripe webhook (service role)
-- ---------------------------------------------------------------------------
create table public.billing_customers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null,
  price_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

create index subscriptions_user_idx on public.subscriptions (user_id);

create trigger subscriptions_set_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

alter table public.billing_customers enable row level security;
alter table public.subscriptions enable row level security;

create policy "billing_customers_select_own" on public.billing_customers
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "subscriptions_select_own" on public.subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on table public.billing_customers from anon, authenticated;
revoke all on table public.subscriptions from anon, authenticated;
grant select on table public.billing_customers to authenticated;
grant select on table public.subscriptions to authenticated;
