-- ============================================================================
-- 4. Updated Exam Configuration, Clone & Import RPCs (flexible templates/counts)
-- ============================================================================

create or replace function public.methus_exam_configure(
    p_actor_id uuid,
    p_exam_id uuid,
    p_scoring jsonb,
    p_publish boolean
)
returns public.methus_exam_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
    v_total_items integer;
    v_mcq_count integer;
    v_tf_count integer;
    v_written_count integer;
    v_scoring_scale numeric(6,2);
begin
    select * into exam from public.methus_exam_sessions
    where id = p_exam_id and lecturer_id = p_actor_id
        and exists (select 1 from public.profiles where id = p_actor_id and role = 'lecturer')
    for update;
    if not found then
        raise exception 'Exam is not available to this lecturer' using errcode = '42501';
    end if;
    if p_publish is null or not methus_private.exam_valid_scoring(p_scoring) then
        raise exception 'Section scores must be valid non-negative numbers with a positive total' using errcode = '22023';
    end if;
    if exam.status = 'published' then
        if p_publish and exam.scoring = p_scoring then return exam; end if;
        raise exception 'Published scoring is locked' using errcode = '22023';
    end if;

    select count(*),
        count(*) filter (where submission_type = 'multiple_choice'),
        count(*) filter (where submission_type = 'true_false'),
        count(*) filter (where submission_type = 'written')
    into v_total_items, v_mcq_count, v_tf_count, v_written_count
    from public.methus_exam_items
    where exam_id = p_exam_id;

    if p_publish and (
        v_total_items = 0
        or (v_mcq_count = 0 and (p_scoring->>'multiple_choice')::numeric > 0)
        or (v_tf_count = 0 and (p_scoring->>'true_false')::numeric > 0)
        or (v_written_count = 0 and (p_scoring->>'written')::numeric > 0)
        or (v_mcq_count > 0 and (p_scoring->>'multiple_choice')::numeric = 0)
        or (v_tf_count > 0 and (p_scoring->>'true_false')::numeric = 0)
        or (v_written_count > 0 and (p_scoring->>'written')::numeric = 0)
        or exists (
            select 1 from public.methus_exam_items i
            left join methus_private.exam_item_keys k
                on k.exam_id = i.exam_id and k.question_id = i.id
            where i.exam_id = p_exam_id and (
                k.question_id is null
                or not methus_private.exam_valid_snapshot_key(i.submission_type, i.options, k.answer, k.reference)
            )
        )
    ) then
        raise exception 'Exam requires valid question snapshots, private keys, and matching section scores' using errcode = '22023';
    end if;

    v_scoring_scale := round(
        (p_scoring->>'multiple_choice')::numeric
        + (p_scoring->>'true_false')::numeric
        + (p_scoring->>'written')::numeric,
        2
    );

    update public.methus_exam_sessions
    set scoring = p_scoring,
        scoring_scale = v_scoring_scale,
        status = case when p_publish then 'published' else 'draft' end,
        published_at = case when p_publish then now() else null end
    where id = p_exam_id
    returning * into exam;
    return exam;
end;
$$;

create or replace function public.methus_exam_create(
    p_actor_id uuid,
    p_exam_id uuid,
    p_source_exam_id uuid,
    p_code text,
    p_title text,
    p_scoring jsonb
)
returns public.methus_exam_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
    source_exam public.methus_exam_sessions;
    new_exam public.methus_exam_sessions;
    v_scoring_scale numeric(6,2);
begin
    if not exists (select 1 from public.profiles where id = p_actor_id and role = 'lecturer') then
        raise exception 'Lecturer role required' using errcode = '42501';
    end if;
    select * into source_exam from public.methus_exam_sessions
    where id = p_source_exam_id and status = 'published' and lecturer_id = p_actor_id;
    if not found then
        raise exception 'Published source exam unavailable to this lecturer' using errcode = '42501';
    end if;
    if not methus_private.exam_valid_scoring(p_scoring) then
        raise exception 'Section scores must be valid non-negative numbers with a positive total' using errcode = '22023';
    end if;

    v_scoring_scale := round(
        (p_scoring->>'multiple_choice')::numeric
        + (p_scoring->>'true_false')::numeric
        + (p_scoring->>'written')::numeric,
        2
    );

    insert into public.methus_exam_sessions (
        id, code, lecturer_id, source_exam_id, subject, topic, title, scoring,
        exam_template, scoring_scale, section_config
    )
    values (
        p_exam_id, p_code, p_actor_id, p_source_exam_id, source_exam.subject, source_exam.topic, p_title, p_scoring,
        source_exam.exam_template, v_scoring_scale, source_exam.section_config
    )
    on conflict (id) do nothing
    returning * into new_exam;

    if not found then
        select * into new_exam from public.methus_exam_sessions
        where id = p_exam_id and lecturer_id = p_actor_id;
        if not found or new_exam.code is distinct from p_code or new_exam.title is distinct from p_title
            or new_exam.source_exam_id is distinct from p_source_exam_id then
            raise exception 'Exam identifier already in use' using errcode = '23505';
        end if;
        return new_exam;
    end if;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    )
    select p_exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    from public.methus_exam_items where exam_id = p_source_exam_id;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    )
    select p_exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    from methus_private.exam_item_keys where exam_id = p_source_exam_id;

    return new_exam;
end;
$$;

create or replace function public.methus_exam_create_scoped(
    p_actor_id uuid,
    p_exam_id uuid,
    p_source_exam_id uuid,
    p_code text,
    p_title text,
    p_scoring jsonb,
    p_class_id uuid,
    p_exam_template text,
    p_scoring_scale numeric,
    p_section_config jsonb
)
returns public.methus_exam_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
    source_exam public.methus_exam_sessions;
    exam public.methus_exam_sessions;
    v_template text;
    v_scoring_scale numeric(6,2);
    v_section_config jsonb;
begin
    perform methus_private.exam_require_owned_class(p_actor_id, p_class_id);
    select * into source_exam from public.methus_exam_sessions
    where id = p_source_exam_id and status = 'published'
        and (visibility = 'shared' or lecturer_id = p_actor_id)
    for share;
    if not found then
        raise exception 'Published source exam is not available to this lecturer' using errcode = '42501';
    end if;
    if not methus_private.exam_valid_scoring(p_scoring)
        or coalesce(length(trim(p_code)), 0) not between 1 and 80
        or coalesce(length(trim(p_title)), 0) not between 1 and 200
    then
        raise exception 'Invalid exam code, title or section scores' using errcode = '22023';
    end if;

    v_template := coalesce(p_exam_template, source_exam.exam_template, 'topic');
    if v_template not in ('topic', 'midterm', 'final') then
        raise exception 'Invalid exam template' using errcode = '22023';
    end if;

    v_scoring_scale := coalesce(
        p_scoring_scale,
        round(
            (p_scoring->>'multiple_choice')::numeric
            + (p_scoring->>'true_false')::numeric
            + (p_scoring->>'written')::numeric,
            2
        )
    );
    if v_scoring_scale <= 0 or v_scoring_scale > 1000 then
        raise exception 'Invalid scoring scale' using errcode = '22023';
    end if;

    v_section_config := coalesce(p_section_config, source_exam.section_config, '{}'::jsonb);
    if jsonb_typeof(v_section_config) is distinct from 'object' then
        raise exception 'Invalid section config' using errcode = '22023';
    end if;

    insert into public.methus_exam_sessions (
        id, code, lecturer_id, source_exam_id, subject, topic, title, scoring,
        visibility, class_id, exam_template, scoring_scale, section_config
    )
    values (
        p_exam_id, trim(p_code), p_actor_id, p_source_exam_id, source_exam.subject, source_exam.topic,
        trim(p_title), p_scoring, 'class', p_class_id, v_template, v_scoring_scale, v_section_config
    )
    on conflict (id) do nothing
    returning * into exam;

    if not found then
        select * into exam from public.methus_exam_sessions where id = p_exam_id and lecturer_id = p_actor_id;
        if not found or exam.code is distinct from trim(p_code) or exam.title is distinct from trim(p_title)
            or exam.source_exam_id is distinct from p_source_exam_id or exam.class_id is distinct from p_class_id
        then
            raise exception 'Exam identifier already in use' using errcode = '23505';
        end if;
        return exam;
    end if;

    insert into public.methus_exam_items (
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    )
    select p_exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
    from public.methus_exam_items where exam_id = p_source_exam_id;

    insert into methus_private.exam_item_keys (
        exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    )
    select p_exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
    from methus_private.exam_item_keys where exam_id = p_source_exam_id;

    return exam;
end;
$$;

-- Backward-compatible 7-arg wrapper for methus_exam_create_scoped.
create or replace function public.methus_exam_create_scoped(
    p_actor_id uuid,
    p_exam_id uuid,
    p_source_exam_id uuid,
    p_code text,
    p_title text,
    p_scoring jsonb,
    p_class_id uuid
)
returns public.methus_exam_sessions
language sql
security invoker
set search_path = ''
as $$
    select public.methus_exam_create_scoped(
        p_actor_id, p_exam_id, p_source_exam_id, p_code, p_title, p_scoring, p_class_id,
        null::text, null::numeric, null::jsonb
    );
$$;

-- Extended 11-arg import RPC supporting topic/midterm/final templates, flexible item counts,
-- per-question points, and SymPy/core-viva private keys.
create or replace function public.methus_exam_import_scoped(
    p_actor_id uuid,
    p_exam_id uuid,
    p_code text,
    p_title text,
    p_subject text,
    p_scoring jsonb,
    p_class_id uuid,
    p_items jsonb,
    p_exam_template text,
    p_scoring_scale numeric,
    p_section_config jsonb
)
returns public.methus_exam_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
    created boolean;
    entry record;
    item jsonb;
    item_type text;
    item_options jsonb;
    item_reference jsonb;
    item_answer text;
    item_points numeric(6,2);
    item_sympy text;
    item_rubric_steps jsonb;
    item_core_viva jsonb;
    item_id uuid;
    v_item_count integer;
    v_mcq_count integer := 0;
    v_tf_count integer := 0;
    v_written_count integer := 0;
    v_template text;
    v_scoring_scale numeric(6,2);
    v_section_config jsonb;
    v_visibility text;
begin
    if p_class_id is not null then
        perform methus_private.exam_require_owned_class(p_actor_id, p_class_id);
        v_visibility := 'class';
    else
        if not exists (select 1 from public.profiles where id = p_actor_id and role = 'lecturer') then
            raise exception 'Lecturer role required' using errcode = '42501';
        end if;
        v_visibility := 'assigned';
    end if;

    if not methus_private.exam_valid_scoring(p_scoring)
        or (p_subject in ('calculus_1', 'linear_algebra')) is not true
        or coalesce(length(trim(p_code)), 0) not between 1 and 80
        or coalesce(length(trim(p_title)), 0) not between 1 and 200
        or jsonb_typeof(p_items) is distinct from 'array'
        or octet_length(p_items::text) > 524288
    then
        raise exception 'Invalid exam information or question file' using errcode = '22023';
    end if;

    v_item_count := jsonb_array_length(p_items);
    if v_item_count < 1 or v_item_count > 100 then
        raise exception 'Import requires between 1 and 100 questions' using errcode = '22023';
    end if;

    v_scoring_scale := coalesce(
        p_scoring_scale,
        round(
            (p_scoring->>'multiple_choice')::numeric
            + (p_scoring->>'true_false')::numeric
            + (p_scoring->>'written')::numeric,
            2
        )
    );
    if v_scoring_scale <= 0 or v_scoring_scale > 1000 then
        raise exception 'Invalid scoring scale' using errcode = '22023';
    end if;

    if p_section_config is not null and jsonb_typeof(p_section_config) is distinct from 'object' then
        raise exception 'Invalid section config' using errcode = '22023';
    end if;

    -- Count items per type first so template & scoring consistency are validated atomically.
    for entry in select * from jsonb_array_elements(p_items) with ordinality loop
        item := entry.value;
        if jsonb_typeof(item) is distinct from 'object' then
            raise exception 'Invalid question object at position %', entry.ordinality using errcode = '22023';
        end if;
        item_type := coalesce(
            nullif(trim(item->>'submission_type'), ''),
            case
                when v_item_count = 13 and entry.ordinality <= 5 then 'multiple_choice'
                when v_item_count = 13 and entry.ordinality <= 10 then 'true_false'
                when v_item_count = 13 then 'written'
                else null
            end
        );
        if item_type is null or item_type not in ('multiple_choice', 'true_false', 'written') then
            raise exception 'Invalid or missing submission_type at position %', entry.ordinality using errcode = '22023';
        end if;
        if item_type = 'multiple_choice' then v_mcq_count := v_mcq_count + 1;
        elsif item_type = 'true_false' then v_tf_count := v_tf_count + 1;
        else v_written_count := v_written_count + 1;
        end if;
    end loop;

    if (v_mcq_count = 0 and (p_scoring->>'multiple_choice')::numeric > 0)
        or (v_tf_count = 0 and (p_scoring->>'true_false')::numeric > 0)
        or (v_written_count = 0 and (p_scoring->>'written')::numeric > 0)
        or (v_mcq_count > 0 and (p_scoring->>'multiple_choice')::numeric = 0)
        or (v_tf_count > 0 and (p_scoring->>'true_false')::numeric = 0)
        or (v_written_count > 0 and (p_scoring->>'written')::numeric = 0)
    then
        raise exception 'Scoring distribution does not match imported question types' using errcode = '22023';
    end if;

    v_template := coalesce(
        nullif(trim(p_exam_template), ''),
        case
            when v_mcq_count = 0 and v_tf_count = 0 and v_written_count > 0 then 'final'
            when v_written_count = 0 and v_mcq_count > 0 then 'midterm'
            else 'topic'
        end
    );
    if v_template not in ('topic', 'midterm', 'final') then
        raise exception 'Invalid exam template' using errcode = '22023';
    end if;

    v_section_config := case
        when p_section_config is not null and p_section_config <> '{}'::jsonb then p_section_config
        else jsonb_build_object(
            'mcq', jsonb_build_object(
                'enabled', v_mcq_count > 0,
                'count', v_mcq_count,
                'points_per_question', case when v_mcq_count > 0 then round((p_scoring->>'multiple_choice')::numeric / v_mcq_count, 2) else 0 end
            ),
            'true_false', jsonb_build_object(
                'enabled', v_tf_count > 0,
                'count', v_tf_count,
                'points_per_question', case when v_tf_count > 0 then round((p_scoring->>'true_false')::numeric / v_tf_count, 2) else 0 end
            ),
            'written', jsonb_build_object(
                'enabled', v_written_count > 0,
                'count', v_written_count,
                'points_per_question', case when v_written_count > 0 then round((p_scoring->>'written')::numeric / v_written_count, 2) else 0 end
            )
        )
    end;

    insert into public.methus_exam_sessions (
        id, code, lecturer_id, subject, topic, title, scoring,
        visibility, class_id, exam_template, scoring_scale, section_config
    )
    values (
        p_exam_id, trim(p_code), p_actor_id, p_subject, trim(p_title), trim(p_title), p_scoring,
        v_visibility, p_class_id, v_template, v_scoring_scale, v_section_config
    )
    on conflict (id) do nothing
    returning * into exam;

    created := found;
    if not created then
        select * into exam from public.methus_exam_sessions where id = p_exam_id and lecturer_id = p_actor_id;
        if not found or exam.code is distinct from trim(p_code) or exam.title is distinct from trim(p_title)
            or exam.subject is distinct from p_subject or exam.source_exam_id is not null
            or exam.class_id is distinct from p_class_id
        then
            raise exception 'Exam identifier already in use' using errcode = '23505';
        end if;
    end if;

    for entry in select * from jsonb_array_elements(p_items) with ordinality loop
        item := entry.value;
        item_type := coalesce(
            nullif(trim(item->>'submission_type'), ''),
            case
                when entry.ordinality <= 5 then 'multiple_choice'
                when entry.ordinality <= 10 then 'true_false'
                else 'written'
            end
        );
        item_options := nullif(item->'options', 'null'::jsonb);
        item_reference := item->'reference';
        item_answer := item->>'answer';
        item_points := case
            when jsonb_typeof(item->'points') = 'number' then (item->>'points')::numeric(6,2)
            else null
        end;
        item_sympy := coalesce(
            nullif(trim(item->>'expected_answer_sympy'), ''),
            nullif(trim(item_reference->>'expected_answer_sympy'), '')
        );
        item_rubric_steps := coalesce(
            nullif(item->'rubric_steps', 'null'::jsonb),
            nullif(item_reference->'rubric_steps', 'null'::jsonb)
        );
        item_core_viva := coalesce(
            nullif(item->'core_viva_prompts', 'null'::jsonb),
            nullif(item_reference->'core_viva_prompts', 'null'::jsonb)
        );

        if jsonb_typeof(item->'problem_text') is distinct from 'string'
            or length(trim(item->>'problem_text')) not between 1 and 4000
            or coalesce(jsonb_typeof(item->'problem_latex'), 'null') not in ('string', 'null')
            or coalesce(length(item->>'problem_latex'), 0) > 4000
            or coalesce(jsonb_typeof(item->'answer'), 'null') not in ('string', 'null')
            or (item ? 'points' and item->'points' <> 'null'::jsonb and (
                jsonb_typeof(item->'points') is distinct from 'number'
                or (item->>'points')::numeric <= 0
                or (item->>'points')::numeric > 1000
            ))
            or (item_rubric_steps is not null and jsonb_typeof(item_rubric_steps) not in ('array', 'object'))
            or (item_core_viva is not null and jsonb_typeof(item_core_viva) not in ('array', 'object'))
            or jsonb_typeof(item_reference) is distinct from 'object'
            or jsonb_typeof(item_reference->'solution') is distinct from 'string'
            or not methus_private.exam_valid_options(item_type, item_options)
            or not methus_private.exam_valid_snapshot_key(item_type, item_options, item_answer, item_reference)
            or (item_type = 'written' and not methus_private.exam_valid_import_rubric(item_reference->'rubric'))
            or (
                coalesce(jsonb_typeof(item_options), '') = 'array'
                and item_reference ? 'viva'
                and item_reference->'viva' <> 'null'::jsonb
                and exists (
                    select 1 from unnest(array['correct', 'incorrect']) b(name)
                    where not methus_private.exam_valid_import_rubric(item_reference->'viva'->b.name->'rubric')
                        or coalesce(length(trim(item_reference->'viva'->b.name->>'prompt_text')), 0) not between 1 and 4000
                        or coalesce(jsonb_typeof(item_reference->'viva'->b.name->'question_id'), 'string') <> 'string'
                        or coalesce(length(item_reference->'viva'->b.name->>'question_id'), 1) not between 1 and 64
                )
            )
            or (
                coalesce(jsonb_typeof(item_options), '') = 'object'
                and item_reference ? 'viva_parts'
                and item_reference->'viva_parts' <> 'null'::jsonb
                and exists (
                    select 1 from unnest(array['A','B','C','D','E']) part(label)
                    cross join unnest(array['correct', 'incorrect']) b(name)
                    where not methus_private.exam_valid_import_rubric(item_reference->'viva_parts'->part.label->'viva'->b.name->'rubric')
                        or length(item_reference->'viva_parts'->part.label->'viva'->b.name->>'prompt_text') > 4000
                        or coalesce(jsonb_typeof(item_reference->'viva_parts'->part.label->'viva'->b.name->'question_id'), 'string') <> 'string'
                        or coalesce(length(item_reference->'viva_parts'->part.label->'viva'->b.name->>'question_id'), 1) not between 1 and 64
                )
            )
        then
            raise exception 'Invalid question or answer reference at position %', entry.ordinality using errcode = '22023';
        end if;

        if created then
            item_id := gen_random_uuid();
            insert into public.methus_exam_items (
                exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options, points
            )
            values (
                p_exam_id, item_id,
                coalesce(nullif(trim(item->>'code'), ''), 'Q' || lpad(entry.ordinality::text, 2, '0')),
                entry.ordinality,
                item_type,
                coalesce(nullif(trim(item->>'title'), ''), 'Câu ' || entry.ordinality::text),
                trim(item->>'problem_text'),
                item->>'problem_latex',
                item_options,
                item_points
            );
            insert into methus_private.exam_item_keys (
                exam_id, question_id, answer, reference, expected_answer_sympy, rubric_steps, core_viva_prompts
            )
            values (
                p_exam_id, item_id, item_answer, item_reference, item_sympy, item_rubric_steps, item_core_viva
            );
        elsif not exists (
            select 1 from public.methus_exam_items i
            join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
            where i.exam_id = p_exam_id and i.position = entry.ordinality
                and i.problem_text = trim(item->>'problem_text')
                and i.problem_latex is not distinct from (item->>'problem_latex')
                and i.options is not distinct from item_options
                and i.points is not distinct from item_points
                and k.answer is not distinct from item_answer
                and k.reference = item_reference
        ) then
            raise exception 'Question file differs from the existing exam' using errcode = '23505';
        end if;
    end loop;

    return exam;
end;
$$;

-- Backward-compatible 8-arg wrapper for methus_exam_import_scoped (still requires owned class_id).
create or replace function public.methus_exam_import_scoped(
    p_actor_id uuid,
    p_exam_id uuid,
    p_code text,
    p_title text,
    p_subject text,
    p_scoring jsonb,
    p_class_id uuid,
    p_items jsonb
)
returns public.methus_exam_sessions
language plpgsql
security invoker
set search_path = ''
as $$
begin
    if p_class_id is null then
        raise exception 'Class is not available to this lecturer' using errcode = '42501';
    end if;
    return public.methus_exam_import_scoped(
        p_actor_id, p_exam_id, p_code, p_title, p_subject, p_scoring, p_class_id, p_items,
        null::text, null::numeric, null::jsonb
    );
end;
$$;

