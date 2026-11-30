-- The PostgREST TypeScript generator treats function arguments as non-nullable.
-- Webhooks send empty-string sentinels for optional price/period values; convert
-- those to SQL NULLs before storing the subscription.

drop function if exists public.sync_stripe_subscription(
  text, text, bigint, text, text, text, text, timestamptz, boolean
);

create function public.sync_stripe_subscription(
  p_event_id text,
  p_event_type text,
  p_event_created bigint,
  p_customer_id text,
  p_subscription_id text,
  p_status text,
  p_price_id text,
  p_current_period_end text,
  p_cancel_at_period_end boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  insert into public.stripe_webhook_events (event_id, event_type, event_created)
  values (p_event_id, p_event_type, p_event_created)
  on conflict (event_id) do nothing;

  if not found then
    return false;
  end if;

  select bc.user_id into v_user_id
  from public.billing_customers bc
  where bc.stripe_customer_id = p_customer_id;

  if v_user_id is null then
    return true;
  end if;

  insert into public.subscriptions as existing (
    stripe_subscription_id,
    user_id,
    status,
    price_id,
    current_period_end,
    cancel_at_period_end,
    last_event_created
  ) values (
    p_subscription_id,
    v_user_id,
    p_status,
    nullif(p_price_id, ''),
    nullif(p_current_period_end, '')::timestamptz,
    p_cancel_at_period_end,
    p_event_created
  )
  on conflict (stripe_subscription_id) do update set
    status = excluded.status,
    price_id = excluded.price_id,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    last_event_created = excluded.last_event_created
  where existing.user_id = excluded.user_id
    and existing.last_event_created < excluded.last_event_created;

  return true;
end;
$$;

revoke all on function public.sync_stripe_subscription(
  text, text, bigint, text, text, text, text, text, boolean
) from public, anon, authenticated;
grant execute on function public.sync_stripe_subscription(
  text, text, bigint, text, text, text, text, text, boolean
) to service_role;
