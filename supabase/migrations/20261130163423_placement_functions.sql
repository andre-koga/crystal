-- Placement is a single transaction: topic(s), related links, thread attachment,
-- and the event that makes undo possible either all commit or all roll back.
create or replace function public.apply_thread_placement(
  p_user_id uuid,
  p_thread_id uuid,
  p_decision jsonb
)
returns table (
  event_id uuid,
  action text,
  topic_id uuid,
  title text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_topic_id uuid;
  v_target_topic_id uuid;
  v_topic_title text;
  v_topic_created_at timestamptz;
  v_event_id uuid;
  v_edge_id uuid;
  v_related_topic_id uuid;
  v_created_edge_ids uuid[] := array[]::uuid[];
  v_event_action text;
  v_input_action text;
  v_input_topic_id uuid;
  v_input_title text;
  v_input_summary text;
  v_input_parent_id uuid;
  v_input_related_ids uuid[] := array[]::uuid[];
begin
  v_input_action := p_decision ->> 'action';
  v_input_topic_id := nullif(p_decision ->> 'topic_id', '')::uuid;
  v_input_title := p_decision ->> 'title';
  v_input_summary := coalesce(p_decision ->> 'summary', '');
  v_input_parent_id := nullif(p_decision ->> 'parent_id', '')::uuid;
  select coalesce(array_agg(ids.value::uuid), array[]::uuid[])
    into v_input_related_ids
  from jsonb_array_elements_text(
    coalesce(p_decision -> 'related_topic_ids', '[]'::jsonb)
  ) as ids(value);

  select t.topic_id into v_previous_topic_id
  from public.threads as t
  where t.id = p_thread_id and t.user_id = p_user_id
  for update;

  if not found then
    raise exception 'thread not found' using errcode = 'P0002';
  end if;
  if v_previous_topic_id is not null then
    raise exception 'thread is already placed' using errcode = 'check_violation';
  end if;

  if v_input_action = 'attach' then
    if v_input_topic_id is null then
      raise exception 'target topic is required' using errcode = 'check_violation';
    end if;
    select t.title into v_topic_title
    from public.topics as t
    where t.id = v_input_topic_id and t.user_id = p_user_id;
    if not found then
      raise exception 'target topic not found' using errcode = 'foreign_key_violation';
    end if;
    v_target_topic_id := v_input_topic_id;
    v_event_action := 'attached_to_topic';
  elsif v_input_action = 'create' then
    if v_input_title is null or char_length(btrim(v_input_title)) < 1 or char_length(btrim(v_input_title)) > 120 then
      raise exception 'invalid topic title' using errcode = 'check_violation';
    end if;
    if v_input_parent_id is not null and not exists (
      select 1 from public.topics as parent
      where parent.id = v_input_parent_id and parent.user_id = p_user_id
    ) then
      raise exception 'parent topic not found' using errcode = 'foreign_key_violation';
    end if;

    insert into public.topics as created_topic (user_id, parent_id, title, summary, created_by)
    values (p_user_id, v_input_parent_id, btrim(v_input_title), v_input_summary, 'ai')
    returning created_topic.id, created_topic.title, created_topic.created_at
      into v_target_topic_id, v_topic_title, v_topic_created_at;

    v_event_action := 'created_topic';
    for v_related_topic_id in
      select distinct value
      from unnest(v_input_related_ids) as related(value)
    loop
      if v_related_topic_id = v_input_parent_id then
        continue;
      end if;
      if not exists (
        select 1 from public.topics as related_topic
        where related_topic.id = v_related_topic_id and related_topic.user_id = p_user_id
      ) then
        raise exception 'related topic not found' using errcode = 'foreign_key_violation';
      end if;
      insert into public.topic_edges (user_id, source_topic_id, target_topic_id)
      values (p_user_id, v_target_topic_id, v_related_topic_id)
      returning id into v_edge_id;
      v_created_edge_ids := array_append(v_created_edge_ids, v_edge_id);
    end loop;
  else
    raise exception 'invalid placement action' using errcode = 'check_violation';
  end if;

  update public.threads
  set topic_id = v_target_topic_id
  where id = p_thread_id and user_id = p_user_id;

  insert into public.placement_events (
    user_id, thread_id, action, topic_id, previous_state
  ) values (
    p_user_id,
    p_thread_id,
    v_event_action,
    v_target_topic_id,
    jsonb_build_object(
      'previous_topic_id', v_previous_topic_id,
      'created_topic_id', case when v_event_action = 'created_topic' then v_target_topic_id else null end,
      'created_topic_created_at', v_topic_created_at,
      'created_edge_ids', to_jsonb(v_created_edge_ids)
    )
  )
  returning id into v_event_id;

  return query select v_event_id, v_event_action, v_target_topic_id, v_topic_title;
end;
$$;

-- Undo only if the placement still points to this event and an AI-created node
-- has not since been changed, extended, or used by another thread.
create or replace function public.undo_thread_placement(
  p_user_id uuid,
  p_event_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.placement_events%rowtype;
  v_thread_topic_id uuid;
  v_previous_topic_id uuid;
  v_created_topic_id uuid;
  v_created_topic_created_at timestamptz;
  v_actual_created_at timestamptz;
  v_actual_updated_at timestamptz;
  v_created_edge_ids uuid[] := array[]::uuid[];
begin
  select e.* into v_event
  from public.placement_events as e
  where e.id = p_event_id and e.user_id = p_user_id
  for update;
  if not found then
    raise exception 'placement event not found' using errcode = 'P0002';
  end if;
  if v_event.undone_at is not null then
    raise exception 'placement already undone' using errcode = 'check_violation';
  end if;

  select t.topic_id into v_thread_topic_id
  from public.threads as t
  where t.id = v_event.thread_id and t.user_id = p_user_id
  for update;
  if not found then
    raise exception 'thread not found' using errcode = 'P0002';
  end if;
  if v_thread_topic_id is distinct from v_event.topic_id then
    raise exception 'thread placement changed' using errcode = 'check_violation';
  end if;

  v_previous_topic_id := nullif(v_event.previous_state ->> 'previous_topic_id', '')::uuid;
  v_created_topic_id := nullif(v_event.previous_state ->> 'created_topic_id', '')::uuid;
  v_created_topic_created_at := nullif(v_event.previous_state ->> 'created_topic_created_at', '')::timestamptz;

  if v_event.action = 'created_topic' and v_created_topic_id is not null then
    select t.created_at, t.updated_at into v_actual_created_at, v_actual_updated_at
    from public.topics as t
    where t.id = v_created_topic_id and t.user_id = p_user_id and t.created_by = 'ai'
    for update;
    if found then
      if v_actual_created_at is distinct from v_created_topic_created_at
        or v_actual_updated_at is distinct from v_actual_created_at then
        raise exception 'created topic has changed' using errcode = 'check_violation';
      end if;
      if exists (
        select 1 from public.topics as child
        where child.user_id = p_user_id and child.parent_id = v_created_topic_id
      ) then
        raise exception 'created topic has subtopics' using errcode = 'check_violation';
      end if;
      if exists (
        select 1 from public.threads as other_thread
        where other_thread.user_id = p_user_id
          and other_thread.topic_id = v_created_topic_id
          and other_thread.id <> v_event.thread_id
      ) then
        raise exception 'created topic has other threads' using errcode = 'check_violation';
      end if;

      select coalesce(array_agg(edge_ids.value::uuid), array[]::uuid[]) into v_created_edge_ids
      from jsonb_array_elements_text(
        coalesce(v_event.previous_state -> 'created_edge_ids', '[]'::jsonb)
      ) as edge_ids(value);
      if exists (
        select 1 from public.topic_edges as edge
        where edge.user_id = p_user_id
          and (edge.source_topic_id = v_created_topic_id or edge.target_topic_id = v_created_topic_id)
          and not (edge.id = any(v_created_edge_ids))
      ) then
        raise exception 'created topic has additional links' using errcode = 'check_violation';
      end if;
    end if;
  end if;

  update public.threads
  set topic_id = v_previous_topic_id
  where id = v_event.thread_id and user_id = p_user_id;

  if v_event.action = 'created_topic' and v_created_topic_id is not null then
    delete from public.topics
    where id = v_created_topic_id and user_id = p_user_id and created_by = 'ai';
  end if;

  update public.placement_events
  set undone_at = now()
  where id = p_event_id and user_id = p_user_id;

  return v_event.thread_id;
end;
$$;

-- A move updates the current destination stored on the event while preserving
-- its original state, so Undo still restores the thread to where it began.
create or replace function public.move_thread_placement(
  p_user_id uuid,
  p_event_id uuid,
  p_topic_id jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.placement_events%rowtype;
  v_thread_topic_id uuid;
  v_target_topic_id uuid;
begin
  if p_topic_id is not null and jsonb_typeof(p_topic_id) <> 'null' then
    v_target_topic_id := (p_topic_id #>> '{}')::uuid;
  else
    v_target_topic_id := null;
  end if;

  select e.* into v_event
  from public.placement_events as e
  where e.id = p_event_id and e.user_id = p_user_id
  for update;
  if not found then
    raise exception 'placement event not found' using errcode = 'P0002';
  end if;
  if v_event.undone_at is not null then
    raise exception 'placement already undone' using errcode = 'check_violation';
  end if;

  select t.topic_id into v_thread_topic_id
  from public.threads as t
  where t.id = v_event.thread_id and t.user_id = p_user_id
  for update;
  if not found then
    raise exception 'thread not found' using errcode = 'P0002';
  end if;
  if v_thread_topic_id is distinct from v_event.topic_id then
    raise exception 'thread placement changed' using errcode = 'check_violation';
  end if;
  if v_target_topic_id is not null and not exists (
    select 1 from public.topics as target
    where target.id = v_target_topic_id and target.user_id = p_user_id
  ) then
    raise exception 'target topic not found' using errcode = 'foreign_key_violation';
  end if;

  update public.threads
  set topic_id = v_target_topic_id
  where id = v_event.thread_id and user_id = p_user_id;
  update public.placement_events
  set topic_id = v_target_topic_id
  where id = p_event_id and user_id = p_user_id;

  return v_event.thread_id;
end;
$$;

revoke all on function public.apply_thread_placement(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.undo_thread_placement(uuid, uuid) from public, anon, authenticated;
revoke all on function public.move_thread_placement(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_thread_placement(uuid, uuid, jsonb) to service_role;
grant execute on function public.undo_thread_placement(uuid, uuid) to service_role;
grant execute on function public.move_thread_placement(uuid, uuid, jsonb) to service_role;
