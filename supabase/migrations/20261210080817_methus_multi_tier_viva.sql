create table methus_private.exam_viva_progress (
    attempt_id uuid primary key references public.methus_exam_attempts(id) on delete cascade,
    turns jsonb not null default '[]' check (jsonb_typeof(turns) = 'array' and jsonb_array_length(turns) <= 30),
    pending jsonb check (jsonb_typeof(pending) = 'object')
);

alter table methus_private.exam_viva_progress enable row level security;
revoke all on methus_private.exam_viva_progress from public, anon, authenticated;
grant select, insert, update on methus_private.exam_viva_progress to service_role;

create function public.methus_exam_viva_read(p_actor_id uuid, p_attempt_id uuid)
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

    return (select jsonb_build_object('turns', v.turns, 'pending', v.pending)
        from methus_private.exam_viva_progress v where v.attempt_id = p_attempt_id);
end;
$$;

create function public.methus_exam_viva_advance(
    p_actor_id uuid, p_attempt_id uuid, p_revision integer, p_turn jsonb, p_pending jsonb, p_results jsonb
)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    progress methus_private.exam_viva_progress;
    previous_turn jsonb;
    expected_item text;
    expected_tier integer := 1;
    next_item text;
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
    previous_turn := progress.turns->-1;

    if progress.pending is not null then
        expected_item := progress.pending->>'itemId';
        expected_tier := (progress.pending->>'tier')::integer;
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

    select id::text into next_item from public.methus_exam_items
    where exam_id = attempt.exam_id and submission_type <> 'written'
        and position > (select position from public.methus_exam_items
            where exam_id = attempt.exam_id and id::text = expected_item)
    order by position limit 1;

    if (p_results is not null) <> (p_pending is null and next_item is null) then
        raise exception 'Invalid viva completion' using errcode = '22023';
    end if;
    update methus_private.exam_viva_progress
    set turns = turns || jsonb_build_array(p_turn || jsonb_build_object('savedAt', clock_timestamp())),
        pending = p_pending
    where attempt_id = attempt.id;

    if p_results is not null then
        perform public.methus_exam_record_viva(p_actor_id, p_attempt_id, p_results);
    end if;
    return p_revision + 1;
end;
$$;

revoke all on function public.methus_exam_viva_read(uuid, uuid),
    public.methus_exam_viva_advance(uuid, uuid, integer, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.methus_exam_viva_read(uuid, uuid),
    public.methus_exam_viva_advance(uuid, uuid, integer, jsonb, jsonb, jsonb) to service_role;
