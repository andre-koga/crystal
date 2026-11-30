-- Stripe webhook receipts and subscription updates are committed together so a
-- failed update can be retried, while duplicate events remain harmless.

alter table public.subscriptions
  add column last_event_created bigint not null default 0;

create table public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  event_created bigint not null,
  received_at timestamptz not null default now()
);

alter table public.stripe_webhook_events enable row level security;
revoke all on table public.stripe_webhook_events from public, anon, authenticated;

create function public.sync_stripe_subscription(
  p_event_id text,
  p_event_type text,
  p_event_created bigint,
  p_customer_id text,
  p_subscription_id text,
  p_status text,
  p_price_id text,
  p_current_period_end timestamptz,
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

  -- Unknown Stripe customers are recorded as handled but cannot grant access.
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
    p_price_id,
    p_current_period_end,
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
  text, text, bigint, text, text, text, text, timestamptz, boolean
) from public, anon, authenticated;
grant execute on function public.sync_stripe_subscription(
  text, text, bigint, text, text, text, text, timestamptz, boolean
) to service_role;
