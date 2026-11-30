begin;
select plan(42);

-- Two users. The signup trigger creates their profiles.
insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.com', 'authenticated', 'authenticated');

select is((select count(*)::int from public.profiles), 2, 'signup trigger creates a profile per user');

-- Server-side fixtures (superuser, like the service role)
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
    'attached_to_topic', 'a1000000-0000-0000-0000-000000000002', '{"topic_id":null}');
insert into public.billing_customers (user_id, stripe_customer_id)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'cus_test_a');
insert into public.subscriptions (stripe_subscription_id, user_id, status)
  values ('sub_test_a', 'aaaaaaaa-0000-0000-0000-000000000001', 'active');

-- ===== As user A =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);

insert into public.topics (title) values ('Chemistry');
select is((select user_id from public.topics where title = 'Chemistry'),
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'user_id defaults to the caller');
select throws_ok(
  $$insert into public.topics (id, title) values (gen_random_uuid(), 'custom id')$$,
  '42501', null, 'the browser cannot choose row ids');
select throws_ok(
  $$insert into public.topics (title, user_id) values ('spoofed', 'bbbbbbbb-0000-0000-0000-000000000002')$$,
  '42501', null, 'the browser cannot choose another owner');
select is((select count(*)::int from public.messages), 1, 'A can read their own messages');

select throws_ok(
  $$update public.topics set parent_id = 'a1000000-0000-0000-0000-000000000003' where id = 'a1000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'moving a topic under its own descendant is rejected');
select throws_ok(
  $$update public.topics set parent_id = id where id = 'a1000000-0000-0000-0000-000000000004'$$,
  '23514', null, 'a topic cannot be its own parent');
select throws_ok(
  $$update public.topics set created_by = 'ai' where id = 'a1000000-0000-0000-0000-000000000004'$$,
  '42501', null, 'created_by cannot be changed from the browser');

insert into public.topic_edges (source_topic_id, target_topic_id)
  values ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000004');
select throws_ok(
  $$insert into public.topic_edges (source_topic_id, target_topic_id)
    values ('a1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001')$$,
  '23505', null, 'a link is undirected: the reverse duplicate is rejected');
select throws_ok(
  $$insert into public.topic_edges (source_topic_id, target_topic_id)
    values ('a1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000004')$$,
  '23514', null, 'a topic cannot link to itself');

select is((select phase from public.threads where id = 'c1000000-0000-0000-0000-000000000001'),
  'awaiting_explanation', 'new threads start awaiting the explanation');
select throws_ok(
  $$update public.threads set phase = 'tutoring' where id = 'c1000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'the browser cannot skip the explain-first gate');
select throws_ok(
  $$insert into public.threads (title, phase) values ('x', 'tutoring')$$,
  '42501', null, 'the browser cannot create a thread already in tutoring phase');
select throws_ok(
  $$insert into public.messages (thread_id, user_id, role, content)
    values ('c1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'assistant', 'forged')$$,
  '42501', null, 'the browser cannot forge messages');
select throws_ok(
  $$insert into public.placement_events (user_id, thread_id, action)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'created_topic')$$,
  '42501', null, 'the browser cannot write placement events');

-- BYOK keys: metadata readable, ciphertext never
select is((select key_last4 from public.provider_keys where provider = 'openai'), 'abcd', 'own key metadata is readable');
select throws_ok($$select encrypted_key from public.provider_keys$$, '42501', null, 'ciphertext is not readable');
select throws_ok($$select iv from public.provider_keys$$, '42501', null, 'iv is not readable');
select throws_ok($$select * from public.provider_keys$$, '42501', null, 'select * on keys is denied');
select throws_ok(
  $$insert into public.provider_keys (provider, encrypted_key, iv, key_last4) values ('google', 'x', 'y', 'zzzz')$$,
  '42501', null, 'the browser cannot insert keys');

-- Billing is read-only from the browser
select throws_ok(
  $$insert into public.subscriptions (stripe_subscription_id, user_id, status)
    values ('sub_1', 'aaaaaaaa-0000-0000-0000-000000000001', 'active')$$,
  '42501', null, 'the browser cannot create subscriptions');

-- ===== As user B =====
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);

select is((select count(*)::int from public.topics), 0, 'B sees none of A''s topics');
select is((select count(*)::int from public.threads), 0, 'B sees none of A''s threads');
select is((select count(*)::int from public.provider_keys), 0, 'B sees none of A''s keys');
select is((select count(*)::int from public.topic_edges), 0, 'B sees none of A''s topic links');
select is((select count(*)::int from public.messages), 0, 'B sees none of A''s messages');
select is((select count(*)::int from public.placement_events), 0, 'B sees none of A''s placement history');
select is((select count(*)::int from public.billing_customers), 0, 'B sees none of A''s billing customer data');
select is((select count(*)::int from public.subscriptions), 0, 'B sees none of A''s subscriptions');
select is((select count(*)::int from public.profiles), 1, 'B sees only their own profile');

update public.profiles set display_name = 'hacked' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from public.provider_keys where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select throws_ok(
  $$insert into public.topics (title, user_id) values ('spoofed', 'aaaaaaaa-0000-0000-0000-000000000001')$$,
  '42501', null, 'B cannot insert a topic as A');
select throws_ok(
  $$update public.messages set content = 'hacked' where id = 'd1000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'B cannot update A''s messages');
select throws_ok(
  $$delete from public.messages where id = 'd1000000-0000-0000-0000-000000000001'$$,
  '42501', null, 'B cannot delete A''s messages');

update public.topics set title = 'hacked' where id = 'a1000000-0000-0000-0000-000000000001';
delete from public.topics where id = 'a1000000-0000-0000-0000-000000000001';
select throws_ok(
  $$insert into public.topics (title, parent_id) values ('sneaky', 'a1000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'B cannot attach a topic to A''s topic');
select throws_ok(
  $$insert into public.threads (title, topic_id) values ('sneaky', 'a1000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'B cannot put a thread under A''s topic');
select throws_ok(
  $$insert into public.topic_edges (source_topic_id, target_topic_id)
    values ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000004')$$,
  '23503', null, 'B cannot link A''s topics');

-- ===== Back as A: B''s attempts changed nothing; deleting a topic keeps its threads =====
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);

select is((select title from public.topics where id = 'a1000000-0000-0000-0000-000000000001'), 'Physics',
  'B could not modify or delete A''s topic');
select is((select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'a',
  'B could not change A''s profile');
select is((select count(*)::int from public.provider_keys where provider = 'openai'), 1,
  'B could not delete A''s key');

delete from public.topics where id = 'a1000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.topics where id = 'a1000000-0000-0000-0000-000000000003'), 0,
  'deleting a topic deletes its subtopics');
select results_eq(
  $$select topic_id is null, user_id from public.threads where id = 'c1000000-0000-0000-0000-000000000001'$$,
  $$values (true, 'aaaaaaaa-0000-0000-0000-000000000001'::uuid)$$,
  'the thread is kept and becomes unplaced');

-- ===== Anonymous =====
reset role;
set local role anon;
select throws_ok($$select * from public.topics$$, '42501', null, 'anon cannot read topics');

select * from finish();
rollback;
