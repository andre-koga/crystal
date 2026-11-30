begin;
select plan(10);

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-0000-0000-000000000013', 'delete@example.com', 'authenticated', 'authenticated');

insert into public.provider_keys (user_id, provider, encrypted_key, iv, key_last4)
  values ('aaaaaaaa-0000-0000-0000-000000000013', 'openai', 'encrypted-test-value', 'test-iv', '1234');
insert into public.topics (id, user_id, title) values
  ('a1300000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000013', 'Topic one'),
  ('a1300000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000013', 'Topic two');
insert into public.topic_edges (user_id, source_topic_id, target_topic_id, label)
  values ('aaaaaaaa-0000-0000-0000-000000000013', 'a1300000-0000-0000-0000-000000000001',
    'a1300000-0000-0000-0000-000000000002', 'related');
insert into public.threads (id, user_id, title, topic_id) values
  ('c1300000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000013',
    'A thread', 'a1300000-0000-0000-0000-000000000001');
insert into public.messages (id, thread_id, user_id, role, content) values
  ('d1300000-0000-0000-0000-000000000001', 'c1300000-0000-0000-0000-000000000001',
    'aaaaaaaa-0000-0000-0000-000000000013', 'user', 'A learner message');
insert into public.placement_events (user_id, thread_id, action, topic_id)
  values ('aaaaaaaa-0000-0000-0000-000000000013', 'c1300000-0000-0000-0000-000000000001',
    'attached_to_topic', 'a1300000-0000-0000-0000-000000000001');
insert into public.billing_customers (user_id, stripe_customer_id)
  values ('aaaaaaaa-0000-0000-0000-000000000013', 'cus_delete_test');
insert into public.subscriptions (stripe_subscription_id, user_id, status)
  values ('sub_delete_test', 'aaaaaaaa-0000-0000-0000-000000000013', 'active');

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000013';

select is((select count(*)::int from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'the auth user is deleted');
select is((select count(*)::int from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'the profile is cascaded');
select is((select count(*)::int from public.provider_keys where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'encrypted provider keys are cascaded');
select is((select count(*)::int from public.topics where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'topics are cascaded');
select is((select count(*)::int from public.topic_edges where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'topic edges are cascaded');
select is((select count(*)::int from public.threads where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'threads are cascaded');
select is((select count(*)::int from public.messages where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'messages are cascaded');
select is((select count(*)::int from public.placement_events where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'placement events are cascaded');
select is((select count(*)::int from public.billing_customers where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'billing customer data is cascaded');
select is((select count(*)::int from public.subscriptions where user_id = 'aaaaaaaa-0000-0000-0000-000000000013'), 0,
  'subscription records are cascaded');

select * from finish();
rollback;
