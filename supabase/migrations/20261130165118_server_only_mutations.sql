-- Authenticated users read their own graph and saved-key metadata through RLS,
-- but every mutation must pass through server code so entitlements cannot be
-- bypassed with direct PostgREST requests.

revoke all on table public.topics from anon, authenticated;
revoke insert (parent_id, title, summary, pos_x, pos_y)
  on table public.topics from anon, authenticated;
revoke update (parent_id, title, summary, pos_x, pos_y)
  on table public.topics from anon, authenticated;
grant select on table public.topics to authenticated;

revoke all on table public.topic_edges from anon, authenticated;
revoke insert (source_topic_id, target_topic_id, label)
  on table public.topic_edges from anon, authenticated;
revoke update (label) on table public.topic_edges from anon, authenticated;
grant select on table public.topic_edges to authenticated;

revoke all on table public.threads from anon, authenticated;
revoke insert (topic_id, title) on table public.threads from anon, authenticated;
revoke update (topic_id, title) on table public.threads from anon, authenticated;
grant select on table public.threads to authenticated;

revoke all on table public.provider_keys from anon, authenticated;
revoke update (default_model, is_default)
  on table public.provider_keys from anon, authenticated;
grant select (
  id, user_id, provider, key_last4, default_model, is_default, created_at, last_verified_at
) on table public.provider_keys to authenticated;
