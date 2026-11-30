begin;
select plan(39);

-- Two users. The signup trigger creates their profiles.
insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.com', 'authenticated', 'authenticated');

select is((select count(*)::int from public.profiles), 2, 'signup trigger creates one profile per user');

-- Server-side fixtures (superuser, like the service role).
insert into public.provider_keys (user_id, provider, encrypted_key, iv, key_last4)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'openai', 'ciphertext', 'iv', 'abcd');

insert into public.topics (id, user_id, title, parent_id) values
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Physics', null),
  ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Optics', 'a1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Lenses', 'a1000000-0000-0000-0000-000000000002'),
  ('a1000000-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'Math', null);
insert into public.threads (id, user_id, title, topic_id, phase) values
  ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Why is the sky blue',
   'a1000000-0000-0000-0000-000000000002', 'awaiting_explanation');
insert into public.messages (id, thread_id, user_id, role, content, kind) values
  ('d1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001',
   'aaaaaaaa-0000-0000-0000-000000000001', 'user', 'I think the sky is blue because...', 'explanation');
insert into public.topic_edges (user_id, source_topic_id, target_topic_id)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000003');
insert into public.placement_events (user_id, thread_id, action, topic_id, previous_state)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001',
    'attached_to_topic', 'a1000000-0000-0000-0000-000000000002', '{"previous_topic_id":null}');
insert into public.billing_customers (user_id, stripe_customer_id)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'cus_test_a');
insert into public.subscriptions (stripe_subscription_id, user_id, status)
  values ('sub_test_a', 'aaaaaaaa-0000-0000-0000-000000000001', 'active');

-- ===== As user A: read own data, but all gated writes require server code. =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((select count(*)::int from public.topics), 4, 'A sees all of A''s topics');
select is((select count(*)::int from public.threads), 1, 'A sees A''s thread');
select is((select count(*)::int from public.messages), 1, 'A sees A''s message');
select is((select key_last4 from public.provider_keys where provider = 'openai'), 'abcd', 'A sees own key metadata');
select throws_ok($$select encrypted_key from public.provider_keys$$, '42501', null, 'ciphertext is not readable');
select throws_ok($$select iv from public.provider_keys$$, '42501', null, 'key IV is not readable');
select throws_ok($$select * from public.provider_keys$$, '42501', null, 'select star on provider keys is denied');

select throws_ok(
  $$insert into public.provider_keys (provider, encrypted_key, iv, key_last4) values ('google', 'x', 'y', 'zzzz')$$,
  '42501', null, 'provider-key writes are server-only');
select throws_ok(
  $$update public.provider_keys set default_model = 'other' where provider = 'openai'$$,
  '42501', null, 'provider-key preferences are server-only');
select throws_ok($$delete from public.provider_keys where provider = 'openai'$$,
  '42501', null, 'provider-key deletion is server-only');

select throws_ok($$insert into public.topics (title) values ('Chemistry')$$,
  '42501', null, 'topic creation is server-only');
select throws_ok($$update public.topics set title = 'hacked' where title = 'Physics'$$,
  '42501', null, 'topic updates are server-only');
select throws_ok($$delete from public.topics where title = 'Physics'$$,
  '42501', null, 'topic deletion is server-only');
select throws_ok(
  $$insert into public.topic_edges (source_topic_id, target_topic_id) values
    ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000004')$$,
  '42501', null, 'related-topic link writes are server-only');
select throws_ok($$delete from public.topic_edges$$,
  '42501', null, 'related-topic link deletion is server-only');

select throws_ok($$insert into public.threads (title) values ('forged')$$,
  '42501', null, 'thread creation is server-only');
select throws_ok($$update public.threads set phase = 'tutoring'$$,
  '42501', null, 'the browser cannot skip explain-first');
select throws_ok($$delete from public.threads$$,
  '42501', null, 'thread deletion is server-only');
select throws_ok(
  $$insert into public.messages (thread_id, user_id, role, content)
    values ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'assistant', 'forged')$$,
  '42501', null, 'message writes are server-only');
select throws_ok($$update public.messages set content = 'hacked'$$,
  '42501', null, 'message updates are server-only');
select throws_ok($$delete from public.messages$$,
  '42501', null, 'message deletion is server-only');
select throws_ok(
  $$insert into public.placement_events (user_id, thread_id, action)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'created_topic')$$,
  '42501', null, 'placement history writes are server-only');
select throws_ok(
  $$insert into public.subscriptions (stripe_subscription_id, user_id, status)
    values ('sub_1', 'aaaaaaaa-0000-0000-0000-000000000001', 'active')$$,
  '42501', null, 'billing writes are server-only');

update public.profiles set display_name = 'learner-a'
  where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'learner-a',
  'A can update their own profile');

-- ===== As user B: RLS hides A's data; write privileges are absent for both users. =====
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);

select is((select count(*)::int from public.topics), 0, 'B sees none of A''s topics');
select is((select count(*)::int from public.threads), 0, 'B sees none of A''s threads');
select is((select count(*)::int from public.provider_keys), 0, 'B sees none of A''s keys');
select is((select count(*)::int from public.topic_edges), 0, 'B sees none of A''s topic links');
select is((select count(*)::int from public.messages), 0, 'B sees none of A''s messages');
select is((select count(*)::int from public.placement_events), 0, 'B sees none of A''s placement history');
select is((select count(*)::int from public.billing_customers), 0, 'B sees none of A''s billing customer data');
select is((select count(*)::int from public.subscriptions), 0, 'B sees none of A''s subscriptions');
select is((select count(*)::int from public.profiles), 1, 'B sees only B''s profile');

update public.profiles set display_name = 'hacked'
  where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select throws_ok($$insert into public.topics (title) values ('spoofed')$$,
  '42501', null, 'B cannot bypass the topic Server Action with direct REST');
select throws_ok($$insert into public.threads (title) values ('spoofed')$$,
  '42501', null, 'B cannot bypass thread gating with direct REST');

-- ===== Back as A: B's profile update did not affect A. =====
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'learner-a',
  'B could not change A''s profile');

-- ===== Anonymous =====
reset role;
set local role anon;
select throws_ok($$select * from public.topics$$, '42501', null, 'anon cannot read topics');
select throws_ok($$insert into public.threads (title) values ('anonymous')$$,
  '42501', null, 'anon cannot create threads directly');

select * from finish();
rollback;
