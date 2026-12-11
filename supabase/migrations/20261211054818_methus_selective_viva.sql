-- Selective multi-tier viva and lecturer focus-question support (A05).
-- Backward compatible: existing 6-argument calls to methus_exam_viva_advance
-- and existing exams without focus_item_ids continue to behave identically.

alter table public.methus_exam_sessions
    add column if not exists focus_item_ids uuid[] not null default '{}';

alter table methus_private.exam_viva_progress
    add column if not exists selected_items jsonb
    check (selected_items is null or jsonb_typeof(selected_items) = 'array');

create or replace function public.methus_exam_set_focus(
    p_actor_id uuid,
    p_exam_id uuid,
    p_focus_item_ids uuid[]
)
returns public.methus_exam_sessions
language plpgsql security invoker set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
    cleaned uuid[];
    invalid_count integer;
begin
    select * into exam from public.methus_exam_sessions
    where id = p_exam_id and lecturer_id = p_actor_id
        and exists (select 1 from public.profiles where id = p_actor_id and role = 'lecturer')
    for update;
    if not found then
        raise exception 'Exam is not available to this lecturer' using errcode = '42501';
    end if;

    select coalesce(array_agg(distinct item_id), '{}')
    into cleaned
    from unnest(coalesce(p_focus_item_ids, '{}')) as t(item_id);

    select count(*) into invalid_count
    from unnest(cleaned) as t(item_id)
    where not exists (
        select 1 from public.methus_exam_items i
        where i.exam_id = p_exam_id
            and i.id = t.item_id
            and i.submission_type <> 'written'
    );
    if invalid_count > 0 then
        raise exception 'Focus items must belong to non-written questions of this exam' using errcode = '22023';
    end if;

    update public.methus_exam_sessions
    set focus_item_ids = cleaned
    where id = p_exam_id
    returning * into exam;
    return exam;
end;
$$;

create or replace function public.methus_exam_viva_read(p_actor_id uuid, p_attempt_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
begin
    if not exists (
        select 1 from public.methus_exam_attempts a
        join public.methus_exam_sessions e on e.id = a.exam_id
        where a.id = p_attempt_id and (
            a.student_id = p_actor_id or
            (e.lecturer_id = p_actor_id and a.status in ('written_submitted', 'scored'))
        )
    ) then raise exception 'Viva is outside the actor scope' using errcode = '42501'; end if;

    return (
        select jsonb_build_object(
            'turns', v.turns,
            'pending', v.pending,
            'selectedItems', v.selected_items
        )
        from methus_private.exam_viva_progress v
        where v.attempt_id = p_attempt_id
    );
end;
$$;

create or replace function public.methus_exam_viva_advance(
    p_actor_id uuid,
    p_attempt_id uuid,
    p_revision integer,
    p_turn jsonb,
    p_pending jsonb,
    p_results jsonb,
    p_selected_items jsonb
)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    progress methus_private.exam_viva_progress;
    previous_turn jsonb;
    active_selected jsonb;
    expected_item text;
    expected_tier integer := 1;
    next_item text;
    invalid_selected integer;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if attempt.status <> 'objective_submitted' then
        raise exception 'Viva is not active' using errcode = '22023';
    end if;

    insert into methus_private.exam_viva_progress (attempt_id) values (attempt.id) on conflict do nothing;
    select * into progress from methus_private.exam_viva_progress where attempt_id = attempt.id;
    if jsonb_array_length(progress.turns) is distinct from p_revision then
        raise exception 'Viva has advanced' using errcode = '22023';
    end if;

    -- Lock the selected item subset on revision 0 if supplied; ignore changes afterward.
    active_selected := progress.selected_items;
    if p_revision = 0 and active_selected is null and p_selected_items is not null then
        if jsonb_typeof(p_selected_items) is distinct from 'array'
            or jsonb_array_length(p_selected_items) < 1
            or jsonb_array_length(p_selected_items) > 10 then
            raise exception 'Invalid selected viva items' using errcode = '22023';
        end if;
        select count(*) into invalid_selected
        from jsonb_array_elements_text(p_selected_items) as s(item_id)
        where not exists (
            select 1 from public.methus_exam_items i
            where i.exam_id = attempt.exam_id
                and i.submission_type <> 'written'
                and i.id::text = s.item_id
        );
        if invalid_selected > 0 or (
            select count(distinct s.item_id) from jsonb_array_elements_text(p_selected_items) as s(item_id)
        ) <> jsonb_array_length(p_selected_items) then
            raise exception 'Invalid selected viva items' using errcode = '22023';
        end if;
        if exists (
            select 1 from jsonb_each(attempt.objective_result->'items') as item(id, outcome)
            where item.outcome->>'correct' is distinct from 'true'
                and not (p_selected_items ? item.id)
        ) then raise exception 'Missed objective items must remain in viva' using errcode = '22023'; end if;
        active_selected := p_selected_items;
    end if;

    previous_turn := progress.turns->-1;

    if progress.pending is not null then
        expected_item := progress.pending->>'itemId';
        expected_tier := (progress.pending->>'tier')::integer;
    elsif active_selected is not null then
        select i.id::text into expected_item
        from public.methus_exam_items i
        where i.exam_id = attempt.exam_id
            and i.submission_type <> 'written'
            and i.id::text in (select jsonb_array_elements_text(active_selected))
            and i.position > coalesce((
                select position from public.methus_exam_items
                where exam_id = attempt.exam_id and id::text = previous_turn->>'itemId'
            ), 0)
        order by i.position limit 1;
    else
        select id::text into expected_item from public.methus_exam_items
        where exam_id = attempt.exam_id and submission_type <> 'written'
            and position > coalesce((select position from public.methus_exam_items
                where exam_id = attempt.exam_id and id::text = previous_turn->>'itemId'), 0)
        order by position limit 1;
    end if;

    if expected_item is null or jsonb_typeof(p_turn) is distinct from 'object'
        or p_turn->>'itemId' is distinct from expected_item
        or p_turn->'tier' is distinct from to_jsonb(expected_tier)
        or (p_turn - array['itemId', 'tier', 'questionId', 'prompt', 'answer', 'score', 'verdict',
            'feedback', 'grader', 'reason']) <> '{}'::jsonb
        or jsonb_typeof(p_turn->'questionId') is distinct from 'string'
        or jsonb_typeof(p_turn->'prompt') is distinct from 'string'
        or jsonb_typeof(p_turn->'answer') is distinct from 'string'
        or length(p_turn->>'answer') > 4000
        or (p_turn->>'verdict' in ('pass', 'partial', 'fail', 'unverifiable')) is not true
        or jsonb_typeof(p_turn->'feedback') is distinct from 'string'
    then raise exception 'Invalid viva turn' using errcode = '22023'; end if;

    if (expected_tier = 1 and p_pending is null)
        or (p_pending is not null and (
            expected_tier = 3 or p_pending->>'itemId' is distinct from expected_item
            or p_pending->'tier' is distinct from to_jsonb(expected_tier + 1)
            or jsonb_typeof(p_pending->'variant') is distinct from 'object'
        ))
    then raise exception 'Invalid next viva tier' using errcode = '22023'; end if;

    if active_selected is not null then
        select i.id::text into next_item
        from public.methus_exam_items i
        where i.exam_id = attempt.exam_id
            and i.submission_type <> 'written'
            and i.id::text in (select jsonb_array_elements_text(active_selected))
            and i.position > (
                select position from public.methus_exam_items
                where exam_id = attempt.exam_id and id::text = expected_item
            )
        order by i.position limit 1;
    else
        select id::text into next_item from public.methus_exam_items
        where exam_id = attempt.exam_id and submission_type <> 'written'
            and position > (select position from public.methus_exam_items
                where exam_id = attempt.exam_id and id::text = expected_item)
        order by position limit 1;
    end if;

    if (p_results is not null) <> (p_pending is null and next_item is null) then
        raise exception 'Invalid viva completion' using errcode = '22023';
    end if;

    update methus_private.exam_viva_progress
    set turns = turns || jsonb_build_array(p_turn || jsonb_build_object('savedAt', clock_timestamp())),
        pending = p_pending,
        selected_items = coalesce(selected_items, active_selected)
    where attempt_id = attempt.id;

    if p_results is not null then
        perform public.methus_exam_record_viva(p_actor_id, p_attempt_id, p_results);
    end if;
    return p_revision + 1;
end;
$$;

-- Keep the original RPC available to existing callers and running deployments.
create or replace function public.methus_exam_viva_advance(
    p_actor_id uuid, p_attempt_id uuid, p_revision integer, p_turn jsonb, p_pending jsonb, p_results jsonb
)
returns integer
language sql security invoker set search_path = ''
as $$
    select public.methus_exam_viva_advance(p_actor_id, p_attempt_id, p_revision, p_turn, p_pending, p_results, null::jsonb);
$$;

revoke all on function public.methus_exam_set_focus(uuid, uuid, uuid[]),
    public.methus_exam_viva_read(uuid, uuid),
    public.methus_exam_viva_advance(uuid, uuid, integer, jsonb, jsonb, jsonb),
    public.methus_exam_viva_advance(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb)
    from public, anon, authenticated;
grant execute on function public.methus_exam_set_focus(uuid, uuid, uuid[]),
    public.methus_exam_viva_read(uuid, uuid),
    public.methus_exam_viva_advance(uuid, uuid, integer, jsonb, jsonb, jsonb),
    public.methus_exam_viva_advance(uuid, uuid, integer, jsonb, jsonb, jsonb, jsonb)
    to service_role;
