create or replace function methus_private.exam_valid_options(p_type text, p_options jsonb)
returns boolean
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    grouped boolean := p_type = 'true_false' and jsonb_typeof(p_options) = 'object';
    choices jsonb := p_options;
    labels text[];
begin
    if p_type = 'written' then return p_options is null; end if;
    if grouped then
        if p_options - 'statements' <> '{}'::jsonb then return false; end if;
        choices := p_options->'statements';
    end if;
    if jsonb_typeof(choices) is distinct from 'array' then return false; end if;
    if exists (
        select 1 from jsonb_array_elements(choices) o(value)
        where jsonb_typeof(o.value) is distinct from 'object'
            or (o.value - 'label' - 'text') is distinct from '{}'::jsonb
            or jsonb_typeof(o.value->'label') is distinct from 'string'
            or jsonb_typeof(o.value->'text') is distinct from 'string'
            or length(trim(o.value->>'text')) = 0
    ) then return false; end if;
    select array_agg(o.value->>'label' order by o.ordinality) into labels
    from jsonb_array_elements(choices) with ordinality o(value, ordinality);
    if grouped then return labels is not distinct from array['A', 'B', 'C', 'D', 'E']; end if;
    return case p_type
        when 'multiple_choice' then labels is not distinct from array['A', 'B', 'C', 'D']
        when 'true_false' then labels is not distinct from array['true', 'false']
        else false
    end;
end;
$$;

-- SQL NULL means invalid; JSON null is an unanswered single-choice item.
create function methus_private.exam_normalize_selection(p_options jsonb, p_selected jsonb)
returns jsonb
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    selections jsonb := p_selected;
begin
    if jsonb_typeof(p_options) = 'object' then
        if selections = 'null'::jsonb then selections := '{}'::jsonb; end if;
        if jsonb_typeof(selections) is distinct from 'object'
            or (selections - array['A', 'B', 'C', 'D', 'E']) <> '{}'::jsonb then return null; end if;
        if exists (select 1 from jsonb_each(selections) s
            where s.value not in ('"true"'::jsonb, '"false"'::jsonb, 'null'::jsonb)) then return null; end if;
        return '{"A":null,"B":null,"C":null,"D":null,"E":null}'::jsonb || selections;
    end if;
    if p_selected = 'null'::jsonb or exists (
        select 1 from jsonb_array_elements(p_options) o where o->'label' = p_selected
    ) then return p_selected; end if;
    return null;
end;
$$;

create function methus_private.exam_valid_viva_pair(p_viva jsonb)
returns boolean
language sql immutable security invoker set search_path = ''
as $$
    select jsonb_typeof(p_viva) is not distinct from 'object' and not exists (
        select 1 from unnest(array['correct', 'incorrect']) as branch(name)
        where jsonb_typeof(p_viva->branch.name->'prompt_text') is distinct from 'string'
            or length(trim(p_viva->branch.name->>'prompt_text')) = 0
            or jsonb_typeof(p_viva->branch.name->'rubric') is distinct from 'array'
    );
$$;

create function methus_private.exam_valid_snapshot_key(p_type text, p_options jsonb, p_answer text, p_reference jsonb)
returns boolean
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    answers jsonb := p_reference->'group_answers';
    parts jsonb := p_reference->'viva_parts';
begin
    if length(trim(coalesce(p_reference->>'solution', ''))) = 0
        or (jsonb_typeof(p_reference->'rubric') in ('array', 'object')) is not true then return false; end if;
    if p_type = 'written' then return p_answer is null; end if;
    if jsonb_typeof(p_options) = 'object' then
        if p_answer is not null or jsonb_typeof(answers) is distinct from 'object'
            or jsonb_typeof(parts) is distinct from 'object'
            or (parts - array['A', 'B', 'C', 'D', 'E']) <> '{}'::jsonb
            or methus_private.exam_normalize_selection(p_options, answers) is distinct from answers
            or exists (select 1 from jsonb_each(answers) where value = 'null'::jsonb)
        then return false; end if;
        return not exists (select 1 from unnest(array['A', 'B', 'C', 'D', 'E']) as part(label)
            where not methus_private.exam_valid_viva_pair(parts->part.label->'viva'));
    end if;
    return p_answer is not null
        and jsonb_typeof(p_reference->'viva') is not distinct from 'object'
        and nullif(p_reference->'viva'->'correct', 'null'::jsonb) is not null
        and nullif(p_reference->'viva'->'incorrect', 'null'::jsonb) is not null
        and methus_private.exam_normalize_selection(p_options, to_jsonb(p_answer)) is not null;
end;
$$;

create or replace function public.methus_exam_configure(p_actor_id uuid, p_exam_id uuid, p_scoring jsonb, p_publish boolean)
returns public.methus_exam_sessions
language plpgsql security invoker set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
begin
    select * into exam from public.methus_exam_sessions
    where id = p_exam_id and lecturer_id = p_actor_id
        and exists (select 1 from public.profiles where id = p_actor_id and role = 'lecturer')
    for update;
    if not found then raise exception 'Exam is not available to this lecturer' using errcode = '42501'; end if;
    if p_publish is null or not methus_private.exam_valid_scoring(p_scoring) then
        raise exception 'Section scores must sum to ten, with at least 0.03 for the written section' using errcode = '22023';
    end if;
    if exam.status = 'published' then
        if p_publish and exam.scoring = p_scoring then return exam; end if;
        raise exception 'Published scoring is locked' using errcode = '22023';
    end if;
    if p_publish and (
        (select count(*) from public.methus_exam_items where exam_id = p_exam_id) <> 13 or exists (
            select 1 from public.methus_exam_items i left join methus_private.exam_item_keys k
                on k.exam_id = i.exam_id and k.question_id = i.id
            where i.exam_id = p_exam_id and (
                k.question_id is null or
                not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
            )
        )
    ) then raise exception 'Exam needs 13 valid question snapshots and private keys' using errcode = '22023'; end if;
    update public.methus_exam_sessions
    set scoring = p_scoring, status = case when p_publish then 'published' else 'draft' end,
        published_at = case when p_publish then now() else null end
    where id = p_exam_id returning * into exam;
    return exam;
end;
$$;

create or replace function public.methus_exam_submit_objective(p_actor_id uuid, p_attempt_id uuid, p_answers jsonb)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    scoring jsonb;
    normalized jsonb;
    invalid_count integer;
    result jsonb;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if jsonb_typeof(p_answers) is distinct from 'object' then
        raise exception 'Objective answers must be an object' using errcode = '22023';
    end if;
    select jsonb_object_agg(i.id::text, s.selected), count(*) filter (where s.selected is null)
    into normalized, invalid_count
    from public.methus_exam_items i
    cross join lateral (select methus_private.exam_normalize_selection(i.options, p_answers->i.id::text) as selected) s
    where i.exam_id = attempt.exam_id and i.submission_type <> 'written';
    if (select count(*) from jsonb_object_keys(p_answers)) <> 10 or invalid_count <> 0 then
        raise exception 'Supply exactly 10 objective answer slots with valid choices or null' using errcode = '22023';
    end if;
    if attempt.status <> 'draft' then
        if (select jsonb_object_agg(key, value->'selected') from jsonb_each(attempt.objective_result->'items'))
            = normalized then return attempt; end if;
        raise exception 'Objective answers are locked' using errcode = '22023';
    end if;
    select e.scoring into scoring from public.methus_exam_sessions e where e.id = attempt.exam_id;
    with marked as (
        select i.id, i.submission_type, normalized->i.id::text as selected,
            case when jsonb_typeof(i.options) = 'object'
                then k.reference->'group_answers' = normalized->i.id::text
                else k.answer = normalized->>i.id::text
            end as correct
        from public.methus_exam_items i join methus_private.exam_item_keys k
            on k.exam_id = i.exam_id and k.question_id = i.id
        where i.exam_id = attempt.exam_id and i.submission_type <> 'written'
    )
    select jsonb_build_object(
        'points_earned', round(count(*) filter (where submission_type = 'multiple_choice' and correct)
            * (scoring->>'multiple_choice')::numeric / 5
            + count(*) filter (where submission_type = 'true_false' and correct)
            * (scoring->>'true_false')::numeric / 5, 3),
        'points_possible', (scoring->>'multiple_choice')::numeric + (scoring->>'true_false')::numeric,
        'items', jsonb_object_agg(id::text, jsonb_build_object('selected', selected, 'correct', correct))
    ) into result from marked;
    update public.methus_exam_attempts set objective_result = result,
        status = 'objective_submitted', updated_at = now()
    where id = attempt.id returning * into attempt;
    return attempt;
end;
$$;

-- The Q03 papers award 3, 3 and 4 written points. Preserve the ratio on the configured section total.
create function methus_private.exam_written_item_max(p_position smallint, p_total numeric, p_reference jsonb)
returns numeric
language sql immutable security invoker set search_path = ''
as $$
    select case when p_reference->>'written_scoring' = 'q03_3_3_4' then
        case when p_position = 13 then p_total - 2 * q03_cap else q03_cap end
    else case when p_position = 11 then p_total - 2 * legacy_cap else legacy_cap end
    end
    from (select greatest(0.01, trunc(p_total * 0.3, 2)) as q03_cap, trunc(p_total / 3, 2) as legacy_cap) caps;
$$;

create or replace function public.methus_exam_get_grading_context(p_actor_id uuid, p_attempt_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    grading_context jsonb;
    written_total numeric;
begin
    select * into attempt from public.methus_exam_attempts
    where id = p_attempt_id and student_id = p_actor_id;
    if not found then raise exception 'Exam attempt is not available to this student' using errcode = '42501'; end if;
    if attempt.status = 'objective_submitted' then
        select jsonb_object_agg(i.id::text, jsonb_build_object(
            'selected', outcome.value->'selected', 'correct', outcome.value->'correct',
            'solution', selected.reference->'solution', 'rubric', selected.reference->'rubric',
            'source_problem', selected.reference->>'source_problem',
            'reference', jsonb_build_object(
                'skill_ids', selected.reference->'skill_ids',
                'topic', selected.reference->'topic'
            ),
            'viva', selected.reference->'viva'->(case when outcome.value->>'correct' = 'true'
                then 'correct' else 'incorrect' end)
                || case when part.label is null then '{}'::jsonb else jsonb_build_object('part', part.label) end
        )) into grading_context
        from public.methus_exam_items i join methus_private.exam_item_keys k
            on k.exam_id = i.exam_id and k.question_id = i.id
        cross join lateral (select attempt.objective_result->'items'->i.id::text as value) outcome
        left join lateral (
            select s->>'label' as label
            from jsonb_array_elements(i.options->'statements') s
            order by (outcome.value->'selected'->(s->>'label') is distinct from k.reference->'group_answers'->(s->>'label')) desc,
                s->>'label'
            limit 1
        ) part on true
        cross join lateral (select coalesce(k.reference->'viva_parts'->part.label, k.reference) as reference) selected
        where i.exam_id = attempt.exam_id and i.submission_type <> 'written';
    elsif attempt.status = 'written_submitted' then
        select (scoring->>'written')::numeric into written_total
        from public.methus_exam_sessions where id = attempt.exam_id;
        select jsonb_object_agg(i.id::text, jsonb_build_object(
            'answer_text', attempt.written_answers->i.id::text, 'reference', k.reference,
            'max_score', methus_private.exam_written_item_max(i.position, written_total, k.reference)
        )) into grading_context
        from public.methus_exam_items i join methus_private.exam_item_keys k
            on k.exam_id = i.exam_id and k.question_id = i.id
        where i.exam_id = attempt.exam_id and i.submission_type = 'written';
    else
        raise exception 'No assessment due at this stage' using errcode = '22023';
    end if;
    return grading_context;
end;
$$;

create or replace function public.methus_exam_record_written(p_actor_id uuid, p_attempt_id uuid, p_assessments jsonb)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    entry record;
    written_total numeric;
    written_item_max numeric;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if attempt.written_assessment = p_assessments then return attempt; end if;
    if attempt.status <> 'written_submitted' or attempt.written_assessment is not null then
        raise exception 'Exam is not awaiting a written assessment' using errcode = '22023';
    end if;
    if jsonb_typeof(p_assessments) is distinct from 'object' then
        raise exception 'Written assessments must be an object' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_object_keys(p_assessments)) <> 3 then
        raise exception 'Written assessments require all 3 questions' using errcode = '22023';
    end if;
    select (scoring->>'written')::numeric into written_total
    from public.methus_exam_sessions where id = attempt.exam_id;
    for entry in select * from jsonb_each(p_assessments) loop
        if not (attempt.written_answers ? entry.key)
            or jsonb_typeof(entry.value) is distinct from 'object'
            or (entry.value - 'status' - 'score' - 'feedback') is distinct from '{}'::jsonb
            or (entry.value->>'status' in ('assessed', 'unverified')) is not true
            or jsonb_typeof(entry.value->'feedback') is distinct from 'string'
        then raise exception 'Invalid written assessment' using errcode = '22023'; end if;
        select methus_private.exam_written_item_max(i.position, written_total, k.reference)
        into written_item_max from public.methus_exam_items i join methus_private.exam_item_keys k
            on k.exam_id = i.exam_id and k.question_id = i.id
        where i.exam_id = attempt.exam_id and i.id::text = entry.key;
        if entry.value->>'status' = 'unverified' then
            if entry.value->'score' is distinct from 'null'::jsonb then
                raise exception 'Unverified assessment has a null score' using errcode = '22023';
            end if;
        elsif jsonb_typeof(entry.value->'score') is distinct from 'number' then
            raise exception 'Assessed response needs a numeric score' using errcode = '22023';
        elsif (entry.value->>'score')::numeric not between 0 and written_item_max
            or scale((entry.value->>'score')::numeric) > 2 then
            raise exception 'Written item score outside permitted range' using errcode = '22023';
        end if;
    end loop;
    update public.methus_exam_attempts set written_assessment = p_assessments, updated_at = now()
    where id = attempt.id returning * into attempt;
    return attempt;
end;
$$;

revoke execute on function methus_private.exam_normalize_selection(jsonb, jsonb),
    methus_private.exam_valid_viva_pair(jsonb), methus_private.exam_valid_snapshot_key(text, jsonb, text, jsonb),
    methus_private.exam_written_item_max(smallint, numeric, jsonb) from public, anon, authenticated;
grant execute on function methus_private.exam_normalize_selection(jsonb, jsonb),
    methus_private.exam_valid_viva_pair(jsonb), methus_private.exam_valid_snapshot_key(text, jsonb, text, jsonb),
    methus_private.exam_written_item_max(smallint, numeric, jsonb) to service_role;
