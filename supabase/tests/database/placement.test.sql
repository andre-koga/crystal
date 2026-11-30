begin;
select plan(26);

insert into auth.users (id, email, aud, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'placement-a@example.com', 'authenticated', 'authenticated'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'placement-b@example.com', 'authenticated', 'authenticated');

insert into public.topics (id, user_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'aaaaaaaa-0000-4000-8000-000000000001', 'Physics'),
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001', 'Math'),
  ('bbbbbbbb-0000-4000-8000-000000000010', 'bbbbbbbb-0000-4000-8000-000000000002', 'Biology');

insert into public.threads (id, user_id, title) values
  ('cccccccc-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Create placement'),
  ('cccccccc-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Attach placement'),
  ('cccccccc-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'Foreign topic'),
  ('dddddddd-0000-4000-8000-000000000004', 'bbbbbbbb-0000-4000-8000-000000000002', 'Foreign thread');

-- Only the trusted service role may call placement/undo/move RPCs.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$select * from public.apply_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001',
    jsonb_build_object('action', 'attach', 'topic_id', 'aaaaaaaa-0000-4000-8000-000000000010'))$$,
  '42501', null, 'authenticated cannot call placement RPC');
select throws_ok(
  $$select public.undo_thread_placement('aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid())$$,
  '42501', null, 'authenticated cannot call undo RPC');
select throws_ok(
  $$select public.move_thread_placement('aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid(), null)$$,
  '42501', null, 'authenticated cannot call move RPC');

reset role;
set local role service_role;

select results_eq(
  $$select action, title from public.apply_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001',
    jsonb_build_object(
      'action', 'create',
      'title', 'Mechanics',
      'summary', 'A learner is studying force and motion.',
      'parent_id', 'aaaaaaaa-0000-4000-8000-000000000010',
      'related_topic_ids', jsonb_build_array('aaaaaaaa-0000-4000-8000-000000000011')
    ))$$,
  $$values ('created_topic'::text, 'Mechanics'::text)$$,
  'create placement makes a child topic');
select is(
  (select count(*)::int from public.topics where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' and title = 'Mechanics' and created_by = 'ai'),
  1,
  'created topic is marked as AI-created');
select is(
  (select summary from public.topics where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' and title = 'Mechanics'),
  'A learner is studying force and motion.',
  'placement stores the generated summary');
select is(
  (select parent_id from public.topics where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' and title = 'Mechanics'),
  'aaaaaaaa-0000-4000-8000-000000000010'::uuid,
  'created topic uses the validated parent');
select is(
  (select t.topic_id from public.threads t where t.id = 'cccccccc-0000-4000-8000-000000000001'),
  (select id from public.topics where user_id = 'aaaaaaaa-0000-4000-8000-000000000001' and title = 'Mechanics'),
  'thread is attached to the created topic');
select is(
  (select count(*)::int from public.topic_edges e join public.topics t on t.id = e.source_topic_id where t.title = 'Mechanics' and e.target_topic_id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  1,
  'related topic link is created');
select is(
  (select action from public.placement_events where thread_id = 'cccccccc-0000-4000-8000-000000000001'),
  'created_topic',
  'placement event records the create action');
select throws_ok(
  $$select * from public.apply_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001',
    jsonb_build_object('action', 'create', 'title', 'Duplicate', 'parent_id', null, 'related_topic_ids', '[]'::jsonb))$$,
  '23514', null, 'a placed thread cannot be placed a second time');

select results_eq(
  $$select action, title from public.apply_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000002',
    jsonb_build_object('action', 'attach', 'topic_id', 'aaaaaaaa-0000-4000-8000-000000000010'))$$,
  $$values ('attached_to_topic'::text, 'Physics'::text)$$,
  'attach placement uses an existing topic');
select is(
  (select topic_id from public.threads where id = 'cccccccc-0000-4000-8000-000000000002'),
  'aaaaaaaa-0000-4000-8000-000000000010'::uuid,
  'attached thread points to the existing topic');
select throws_ok(
  $$select * from public.apply_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000003',
    jsonb_build_object('action', 'attach', 'topic_id', 'bbbbbbbb-0000-4000-8000-000000000010'))$$,
  '23503', null, 'placement cannot attach to another user''s topic');
select throws_ok(
  $$select * from public.apply_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000004',
    jsonb_build_object('action', 'attach', 'topic_id', 'aaaaaaaa-0000-4000-8000-000000000010'))$$,
  'P0002', null, 'placement cannot act on another user''s thread');

select is(
  public.undo_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001',
    (select id from public.placement_events where thread_id = 'cccccccc-0000-4000-8000-000000000001')
  ),
  'cccccccc-0000-4000-8000-000000000001'::uuid,
  'undo returns the created thread');
select is(
  (select topic_id is null from public.threads where id = 'cccccccc-0000-4000-8000-000000000001'),
  true,
  'undo restores the unplaced thread');
select is(
  (select count(*)::int from public.topics where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and title = 'Mechanics'),
  0,
  'undo removes an unchanged AI-created topic');
select is(
  (select count(*)::int from public.topic_edges),
  0,
  'undo removes related links created for the AI topic');
select is(
  (select undone_at is not null from public.placement_events where thread_id = 'cccccccc-0000-4000-8000-000000000001'),
  true,
  'undo marks its placement event');

select is(
  public.move_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001',
    (select id from public.placement_events where thread_id = 'cccccccc-0000-4000-8000-000000000002'),
    to_jsonb('aaaaaaaa-0000-4000-8000-000000000011'::uuid::text)
  ),
  'cccccccc-0000-4000-8000-000000000002'::uuid,
  'move updates the selected thread');
select is(
  (select topic_id from public.threads where id = 'cccccccc-0000-4000-8000-000000000002'),
  'aaaaaaaa-0000-4000-8000-000000000011'::uuid,
  'moved thread uses the new topic');
select is(
  (select topic_id from public.placement_events where thread_id = 'cccccccc-0000-4000-8000-000000000002'),
  'aaaaaaaa-0000-4000-8000-000000000011'::uuid,
  'move records the current destination for undo');
select is(
  public.undo_thread_placement(
    'aaaaaaaa-0000-4000-8000-000000000001',
    (select id from public.placement_events where thread_id = 'cccccccc-0000-4000-8000-000000000002')
  ),
  'cccccccc-0000-4000-8000-000000000002'::uuid,
  'undo works after a move');
select is(
  (select topic_id is null from public.threads where id = 'cccccccc-0000-4000-8000-000000000002'),
  true,
  'undo after a move restores the original unplaced state');

reset role;
set local role anon;
select throws_ok(
  $$select public.undo_thread_placement('aaaaaaaa-0000-4000-8000-000000000001', gen_random_uuid())$$,
  '42501', null, 'anon cannot call undo RPC');

select * from finish();
rollback;
