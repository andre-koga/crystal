begin;
select plan(19);

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-0000-0000-000000000011', 'billing@example.com', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-0000-0000-000000000012', 'other-billing@example.com', 'authenticated', 'authenticated');
insert into public.billing_customers (user_id, stripe_customer_id) values
  ('aaaaaaaa-0000-0000-0000-000000000011', 'cus_billing_test'),
  ('bbbbbbbb-0000-0000-0000-000000000012', 'cus_other_test');

select is(
  public.sync_stripe_subscription(
    'evt_billing_1', 'customer.subscription.created', 100,
    'cus_billing_test', 'sub_billing_test', 'active', 'price_crystal_test',
    '2030-01-01T00:00:00Z', false
  ),
  true,
  'a first signed event is recorded and synced'
);
select is(
  (select status from public.subscriptions where stripe_subscription_id = 'sub_billing_test'),
  'active',
  'the subscription is associated with its stored customer owner'
);
select is(
  (select price_id from public.subscriptions where stripe_subscription_id = 'sub_billing_test'),
  'price_crystal_test',
  'the Stripe price is stored for entitlement verification'
);
select is(
  public.sync_stripe_subscription(
    'evt_billing_1', 'customer.subscription.created', 100,
    'cus_billing_test', 'sub_billing_test', 'active', 'price_crystal_test',
    '2030-01-01T00:00:00Z', false
  ),
  false,
  'a duplicate event ID is ignored'
);
select is(
  (select count(*)::int from public.stripe_webhook_events where event_id = 'evt_billing_1'),
  1,
  'duplicate deliveries create only one receipt'
);

select is(
  public.sync_stripe_subscription(
    'evt_billing_2', 'customer.subscription.updated', 200,
    'cus_billing_test', 'sub_billing_test', 'past_due', 'price_crystal_test',
    '2030-01-01T00:00:00Z', false
  ),
  true,
  'a newer subscription event is accepted'
);
select is(
  (select status from public.subscriptions where stripe_subscription_id = 'sub_billing_test'),
  'past_due',
  'a newer event updates the stored status'
);
select is(
  public.sync_stripe_subscription(
    'evt_billing_stale', 'customer.subscription.updated', 150,
    'cus_billing_test', 'sub_billing_test', 'active', 'price_crystal_test',
    '2030-01-01T00:00:00Z', false
  ),
  true,
  'a stale but previously unseen event is recorded'
);
select is(
  (select status from public.subscriptions where stripe_subscription_id = 'sub_billing_test'),
  'past_due',
  'an out-of-order event cannot overwrite newer subscription state'
);
select is(
  public.sync_stripe_subscription(
    'evt_billing_wrong_owner', 'customer.subscription.updated', 250,
    'cus_other_test', 'sub_billing_test', 'active', 'price_crystal_test',
    '2030-01-01T00:00:00Z', false
  ),
  true,
  'an event from a different customer is acknowledged without reassignment'
);
select is(
  (select user_id from public.subscriptions where stripe_subscription_id = 'sub_billing_test'),
  'aaaaaaaa-0000-0000-0000-000000000011'::uuid,
  'an existing subscription can never be reassigned to another user'
);
select is(
  (select status from public.subscriptions where stripe_subscription_id = 'sub_billing_test'),
  'past_due',
  'a different customer cannot alter the existing subscription state'
);

select is(
  public.sync_stripe_subscription(
    'evt_billing_optional', 'customer.subscription.updated', 275,
    'cus_billing_test', 'sub_billing_optional', 'active', '', '', false
  ),
  true,
  'empty sentinels are accepted for optional Stripe values'
);
select is(
  (select price_id from public.subscriptions where stripe_subscription_id = 'sub_billing_optional'),
  null,
  'an empty price sentinel is stored as SQL NULL'
);
select is(
  (select current_period_end from public.subscriptions where stripe_subscription_id = 'sub_billing_optional'),
  null,
  'an empty period sentinel is stored as SQL NULL'
);

select is(
  public.sync_stripe_subscription(
    'evt_billing_unknown_customer', 'customer.subscription.created', 300,
    'cus_unknown', 'sub_unknown', 'active', 'price_crystal_test',
    '2030-01-01T00:00:00Z', false
  ),
  true,
  'an event for an unmapped Stripe customer is safely acknowledged'
);
select is(
  (select count(*)::int from public.subscriptions where stripe_subscription_id = 'sub_unknown'),
  0,
  'an unmapped customer cannot create an entitlement'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000011","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.stripe_webhook_events$$,
  '42501', null, 'authenticated users cannot read webhook receipts'
);
select throws_ok(
  $$select public.sync_stripe_subscription('evt_forged', 'customer.subscription.created', 400,
    'cus_billing_test', 'sub_forged', 'active', 'price_crystal_test', '2030-01-01T00:00:00Z', false)$$,
  '42501', null, 'authenticated users cannot execute the webhook sync function'
);

select * from finish();
rollback;
