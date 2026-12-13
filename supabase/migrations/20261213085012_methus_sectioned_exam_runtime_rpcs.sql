-- ============================================================================
-- 5. Updated Start, Viva Read, Grading Context, Written & Finalize RPCs
-- ============================================================================

create or replace function public.methus_exam_start(
    p_actor_id uuid,
    p_exam_id uuid,
    p_attempt_id uuid
)
returns public.methus_exam_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
    attempt public.methus_exam_attempts;
    v_has_mcq boolean;
    v_has_tf boolean;
    v_has_written boolean;
    v_initial_section text;
    v_initial_locks jsonb;
begin
    select * into exam from public.methus_exam_sessions
    where id = p_exam_id and status = 'published'
        and exists (select 1 from public.profiles where id = p_actor_id and role = 'student')
    for share;
    if not found then
        raise exception 'Published exam is not available to this student' using errcode = '42501';
    end if;
    if exam.visibility = 'class' then
        perform methus_private.exam_require_active_member(exam.class_id, p_actor_id);
    end if;
    if exam.visibility = 'assigned' then
        if not exists (
            select 1 from public.methus_exam_enrollments where exam_id = p_exam_id and student_id = p_actor_id
        ) then
            raise exception 'Published exam is not assigned to this student' using errcode = '42501';
        end if;
    else
        insert into public.methus_exam_enrollments (exam_id, student_id)
        values (p_exam_id, p_actor_id) on conflict (exam_id, student_id) do nothing;
    end if;

    select
        exists (select 1 from public.methus_exam_items where exam_id = p_exam_id and submission_type = 'multiple_choice'),
        exists (select 1 from public.methus_exam_items where exam_id = p_exam_id and submission_type = 'true_false'),
        exists (select 1 from public.methus_exam_items where exam_id = p_exam_id and submission_type = 'written')
    into v_has_mcq, v_has_tf, v_has_written;

    if v_has_mcq then
        v_initial_section := 'mcq';
        v_initial_locks := jsonb_build_object(
            'mcq', 'unlocked',
            'true_false', case when v_has_tf then 'locked' else 'disabled' end,
            'written', case when v_has_written then 'locked' else 'disabled' end
        );
    elsif v_has_tf then
        v_initial_section := 'true_false';
        v_initial_locks := jsonb_build_object(
            'mcq', 'disabled',
            'true_false', 'unlocked',
            'written', case when v_has_written then 'locked' else 'disabled' end
        );
    elsif v_has_written then
        -- Final exams (0 MCQ, 0 T/F) initialize directly in written section.
        v_initial_section := 'written';
        v_initial_locks := jsonb_build_object(
            'mcq', 'disabled',
            'true_false', 'disabled',
            'written', 'unlocked'
        );
    else
        v_initial_section := 'done';
        v_initial_locks := jsonb_build_object(
            'mcq', 'disabled',
            'true_false', 'disabled',
            'written', 'disabled'
        );
    end if;

    insert into public.methus_exam_attempts (id, exam_id, student_id, current_section, section_locks)
    values (p_attempt_id, p_exam_id, p_actor_id, v_initial_section, v_initial_locks)
    on conflict (exam_id, student_id) do nothing;

    select * into strict attempt from public.methus_exam_attempts
    where exam_id = p_exam_id and student_id = p_actor_id;
    return attempt;
end;
$$;

create or replace function public.methus_exam_viva_read(p_actor_id uuid, p_attempt_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
    if not exists (
        select 1 from public.methus_exam_attempts a
        join public.methus_exam_sessions e on e.id = a.exam_id
        where a.id = p_attempt_id and (
            (a.student_id = p_actor_id and (
                e.visibility <> 'class' or exists (
                    select 1 from public.class_students c
                    where c.class_id = e.class_id and c.student_id = p_actor_id and c.status = 'active'
                )
            ))
            or (
                e.lecturer_id = p_actor_id
                and (
                    a.status in ('written_submitted', 'written_viva_completed', 'scored')
                    or (
                        a.status in ('tf_viva_completed', 'mcq_viva_completed')
                        and a.current_section = 'done'
                    )
                )
            )
        )
    ) then
        raise exception 'Viva is outside the actor scope' using errcode = '42501';
    end if;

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

create or replace function public.methus_exam_get_grading_context(p_actor_id uuid, p_attempt_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    grading_context jsonb;
    written_total numeric;
    written_count integer;
begin
    select * into attempt from public.methus_exam_attempts
    where id = p_attempt_id and student_id = p_actor_id;
    if not found then
        raise exception 'Exam attempt is not available to this student' using errcode = '42501';
    end if;

    if attempt.status in ('objective_submitted', 'mcq_submitted', 'tf_submitted') then
        select jsonb_object_agg(i.id::text, jsonb_build_object(
            'submission_type', i.submission_type,
            'selected', outcome.value->'selected',
            'correct', outcome.value->'correct',
            'wrong_sub_items', coalesce(outcome.value->'wrong_sub_items', '[]'::jsonb),
            'solution', selected.reference->'solution',
            'rubric', selected.reference->'rubric',
            'source_problem', selected.reference->>'source_problem',
            'expected_answer_sympy', k.expected_answer_sympy,
            'core_viva_prompts', k.core_viva_prompts,
            'reference', jsonb_build_object(
                'skill_ids', selected.reference->'skill_ids',
                'topic', selected.reference->'topic'
            ),
            'viva', coalesce(
                selected.reference->'viva'->(case when outcome.value->>'correct' = 'true'
                    then 'correct' else 'incorrect' end),
                '{}'::jsonb
            ) || case when part.label is null then '{}'::jsonb else jsonb_build_object('part', part.label) end
        )) into grading_context
        from public.methus_exam_items i
        join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
        cross join lateral (select attempt.objective_result->'items'->i.id::text as value) outcome
        left join lateral (
            select s->>'label' as label
            from jsonb_array_elements(
                coalesce(
                    case when jsonb_typeof(i.options) = 'object' then i.options->'statements' end,
                    '[]'::jsonb
                )
            ) s
            order by (outcome.value->'selected'->(s->>'label') is distinct from k.reference->'group_answers'->(s->>'label')) desc,
                s->>'label'
            limit 1
        ) part on true
        cross join lateral (select coalesce(k.reference->'viva_parts'->part.label, k.reference) as reference) selected
        where i.exam_id = attempt.exam_id
          and (
              (attempt.status = 'objective_submitted' and i.submission_type <> 'written')
              or (attempt.status = 'mcq_submitted' and i.submission_type = 'multiple_choice')
              or (attempt.status = 'tf_submitted' and i.submission_type = 'true_false')
          );
    elsif attempt.status = 'written_submitted' then
        select (scoring->>'written')::numeric into written_total
        from public.methus_exam_sessions where id = attempt.exam_id;
        select count(*) into written_count
        from public.methus_exam_items
        where exam_id = attempt.exam_id and submission_type = 'written';

        select jsonb_object_agg(i.id::text, jsonb_build_object(
            'answer_text', attempt.written_answers->i.id::text,
            'reference', k.reference,
            'expected_answer_sympy', k.expected_answer_sympy,
            'rubric_steps', k.rubric_steps,
            'core_viva_prompts', k.core_viva_prompts,
            'max_score', coalesce(
                i.points,
                case
                    when written_count = 3 then methus_private.exam_written_item_max(i.position, written_total, k.reference)
                    when written_count > 0 then round(written_total / written_count, 2)
                    else 0
                end
            )
        )) into grading_context
        from public.methus_exam_items i
        join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
        where i.exam_id = attempt.exam_id and i.submission_type = 'written';
    else
        raise exception 'No assessment due at this stage' using errcode = '22023';
    end if;

    return grading_context;
end;
$$;

create or replace function public.methus_exam_submit_written(
    p_actor_id uuid,
    p_attempt_id uuid,
    p_answers jsonb
)
returns public.methus_exam_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    v_written_count integer;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if attempt.status not in ('viva_completed', 'mcq_viva_completed', 'tf_viva_completed')
        and not (attempt.status = 'draft' and attempt.current_section = 'written')
    then
        if attempt.written_answers = p_answers then return attempt; end if;
        raise exception 'Written answers require completed viva and can be submitted only once' using errcode = '22023';
    end if;
    if jsonb_typeof(p_answers) is distinct from 'object' then
        raise exception 'Written answers must be an object' using errcode = '22023';
    end if;

    select count(*) into v_written_count
    from public.methus_exam_items
    where exam_id = attempt.exam_id and submission_type = 'written';

    if v_written_count = 0
        or (select count(*) from jsonb_object_keys(p_answers)) <> v_written_count
        or exists (
            select 1 from public.methus_exam_items i
            where i.exam_id = attempt.exam_id and i.submission_type = 'written' and (
                jsonb_typeof(p_answers->i.id::text) is distinct from 'string'
                or length(trim(p_answers->>i.id::text)) not between 1 and 12000
            )
        )
    then
        raise exception 'Write an answer for each written item' using errcode = '22023';
    end if;

    update public.methus_exam_attempts
    set written_answers = p_answers,
        status = 'written_submitted',
        section_locks = coalesce(section_locks, '{}'::jsonb) || jsonb_build_object('written', 'locked'),
        updated_at = now()
    where id = attempt.id
    returning * into attempt;
    return attempt;
end;
$$;

create or replace function public.methus_exam_record_written(
    p_actor_id uuid,
    p_attempt_id uuid,
    p_assessments jsonb
)
returns public.methus_exam_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    entry record;
    written_total numeric;
    written_count integer;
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

    select count(*) into written_count
    from public.methus_exam_items
    where exam_id = attempt.exam_id and submission_type = 'written';

    if written_count = 0 or (select count(*) from jsonb_object_keys(p_assessments)) <> written_count then
        raise exception 'Written assessments require all written questions' using errcode = '22023';
    end if;

    select (scoring->>'written')::numeric into written_total
    from public.methus_exam_sessions where id = attempt.exam_id;

    for entry in select * from jsonb_each(p_assessments) loop
        if not (attempt.written_answers ? entry.key)
            or jsonb_typeof(entry.value) is distinct from 'object'
            or (entry.value - 'status' - 'score' - 'feedback') is distinct from '{}'::jsonb
            or (entry.value->>'status' in ('assessed', 'unverified')) is not true
            or jsonb_typeof(entry.value->'feedback') is distinct from 'string'
        then
            raise exception 'Invalid written assessment' using errcode = '22023';
        end if;
        select coalesce(
            i.points,
            case
                when written_count = 3 then methus_private.exam_written_item_max(i.position, written_total, k.reference)
                else round(written_total / written_count, 2)
            end
        )
        into written_item_max
        from public.methus_exam_items i
        join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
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

    update public.methus_exam_attempts
    set written_assessment = p_assessments, updated_at = now()
    where id = attempt.id
    returning * into attempt;
    return attempt;
end;
$$;

create or replace function public.methus_exam_finalize(
    p_actor_id uuid,
    p_attempt_id uuid,
    p_score numeric,
    p_feedback text
)
returns public.methus_exam_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    v_scoring_scale numeric(6,2);
begin
    select a.*
    into attempt
    from public.methus_exam_attempts a
    join public.methus_exam_sessions e on e.id = a.exam_id
    join public.profiles p on p.id = e.lecturer_id
    where a.id = p_attempt_id and p.id = p_actor_id and p.role = 'lecturer'
    for update of a;

    if not found then
        raise exception 'Exam attempt is not available to this lecturer' using errcode = '42501';
    end if;

    select e.scoring_scale into strict v_scoring_scale
    from public.methus_exam_sessions e
    where e.id = attempt.exam_id;

    if attempt.status = 'scored'
        and attempt.final_score = p_score
        and attempt.final_feedback is not distinct from p_feedback then
        return attempt;
    end if;

    if not (
            attempt.status = 'written_viva_completed'
            or (attempt.status = 'written_submitted' and attempt.written_assessment is not null)
            or (
                attempt.status in ('tf_viva_completed', 'mcq_viva_completed')
                and attempt.current_section = 'done'
            )
        )
        or p_score is null
        or p_score < 0
        or p_score > v_scoring_scale
        or scale(p_score) > 2
        or coalesce(length(p_feedback), 0) > 5000
    then
        raise exception 'A completed exam stage and a final score between 0 and % are required', v_scoring_scale
            using errcode = '22023';
    end if;

    -- Preserves raw_total_score and understanding_pct untouched.
    update public.methus_exam_attempts
    set final_score = p_score,
        final_feedback = p_feedback,
        status = 'scored',
        current_section = 'done',
        updated_at = now()
    where id = attempt.id
    returning * into attempt;
    return attempt;
end;
$$;

-- ============================================================================
-- 6. Sectioned Submission & Viva Completion Orchestrator RPCs
-- ============================================================================

create or replace function methus_private.exam_submit_section_impl(
    p_actor_id uuid,
    p_attempt_id uuid,
    p_section text,
    p_answers jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    exam public.methus_exam_sessions;
    v_submission_type text;
    v_item_count integer;
    v_normalized jsonb;
    v_invalid_count integer;
    v_section_items jsonb;
    v_section_earned numeric(6,2);
    v_section_possible numeric(6,2);
    v_answered_count integer;
    v_correct_count integer;
    v_merged_items jsonb;
    v_merged_sections jsonb;
    v_total_earned numeric(6,2);
    v_total_possible numeric(6,2);
    v_objective_result jsonb;
    v_new_locks jsonb;
    v_entry record;
begin
    if p_section not in ('mcq', 'true_false', 'written') then
        raise exception 'Unsupported exam section' using errcode = '22023';
    end if;
    if jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text) > 524288 then
        raise exception 'Section answers must be a valid JSON object' using errcode = '22023';
    end if;

    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    select * into strict exam from public.methus_exam_sessions where id = attempt.exam_id;

    -- Server-side section lock enforcement.
    if attempt.current_section is distinct from p_section then
        raise exception 'Section % is locked; current section is %', p_section, attempt.current_section
            using errcode = '22023';
    end if;
    if coalesce(attempt.section_locks->>p_section, 'unlocked') in ('locked', 'completed', 'disabled') then
        raise exception 'Section % is locked or already submitted', p_section using errcode = '22023';
    end if;

    if p_section = 'mcq' then
        if attempt.status <> 'draft' then
            raise exception 'MCQ section has already been submitted' using errcode = '22023';
        end if;
        v_submission_type := 'multiple_choice';
    elsif p_section = 'true_false' then
        if attempt.status not in ('draft', 'mcq_viva_completed') then
            raise exception 'True/False section is not open for submission' using errcode = '22023';
        end if;
        v_submission_type := 'true_false';
    else
        if attempt.status not in ('draft', 'mcq_viva_completed', 'tf_viva_completed', 'viva_completed') then
            raise exception 'Written section is not open for submission' using errcode = '22023';
        end if;
        v_submission_type := 'written';
    end if;

    select count(*) into v_item_count
    from public.methus_exam_items
    where exam_id = attempt.exam_id and submission_type = v_submission_type;

    if v_item_count = 0 then
        raise exception 'Exam has no items in section %', p_section using errcode = '22023';
    end if;

    -- Reject any answer keys that do not belong to the target section of this exam.
    if exists (
        select 1
        from jsonb_object_keys(p_answers) as a(item_id)
        where not exists (
            select 1 from public.methus_exam_items i
            where i.exam_id = attempt.exam_id
              and i.submission_type = v_submission_type
              and i.id::text = a.item_id
        )
    ) then
        raise exception 'Answers include items outside section %', p_section using errcode = '22023';
    end if;

    if p_section in ('mcq', 'true_false') then
        select
            jsonb_object_agg(i.id::text, s.selected),
            count(*) filter (where s.selected is null)
        into v_normalized, v_invalid_count
        from public.methus_exam_items i
        cross join lateral (
            select methus_private.exam_normalize_selection(
                i.options,
                coalesce(p_answers->i.id::text, 'null'::jsonb)
            ) as selected
        ) s
        where i.exam_id = attempt.exam_id and i.submission_type = v_submission_type;

        if v_invalid_count > 0 then
            raise exception 'Invalid answer selection in section %', p_section using errcode = '22023';
        end if;

        -- Grade against private keys:
        -- MCQ: exact option label match.
        -- T/F grouped: ALL-OR-NOTHING per question (all 5 statements A-E must match).
        with marked as (
            select
                i.id,
                v_normalized->i.id::text as selected,
                coalesce(
                    i.points,
                    (exam.scoring->>v_submission_type)::numeric / v_item_count
                ) as item_points,
                case
                    when jsonb_typeof(i.options) = 'object'
                        then (k.reference->'group_answers' = v_normalized->i.id::text)
                    else (k.answer = v_normalized->>i.id::text)
                end as correct,
                case
                    when jsonb_typeof(i.options) = 'object' then coalesce(
                        (
                            select jsonb_agg(sub.key order by sub.key)
                            from jsonb_each(k.reference->'group_answers') as sub(key, expected_val)
                            where (
                                case
                                    when jsonb_typeof(v_normalized->i.id::text) = 'object'
                                        then (v_normalized->i.id::text->sub.key) is distinct from sub.expected_val
                                    else true
                                end
                            )
                        ),
                        '[]'::jsonb
                    )
                    else '[]'::jsonb
                end as wrong_sub_items,
                case
                    when jsonb_typeof(i.options) = 'object'
                        then exists (
                            select 1 from jsonb_each(
                                case
                                    when jsonb_typeof(v_normalized->i.id::text) = 'object'
                                        then v_normalized->i.id::text
                                    else '{}'::jsonb
                                end
                            ) st
                            where st.value <> 'null'::jsonb
                        )
                    else (v_normalized->i.id::text is not null and v_normalized->i.id::text <> 'null'::jsonb)
                end as answered
            from public.methus_exam_items i
            join methus_private.exam_item_keys k
                on k.exam_id = i.exam_id and k.question_id = i.id
            where i.exam_id = attempt.exam_id and i.submission_type = v_submission_type
        )
        select
            jsonb_object_agg(
                id::text,
                jsonb_build_object(
                    'selected', selected,
                    'correct', correct,
                    'wrong_sub_items', wrong_sub_items,
                    'points_earned', case when correct then round(item_points, 2) else 0 end,
                    'points_possible', round(item_points, 2)
                )
            ),
            round(coalesce(sum(case when correct then item_points else 0 end), 0), 2),
            round(coalesce(sum(item_points), 0), 2),
            count(*) filter (where answered),
            count(*) filter (where correct)
        into v_section_items, v_section_earned, v_section_possible, v_answered_count, v_correct_count
        from marked;

        v_merged_items := coalesce(attempt.objective_result->'items', '{}'::jsonb) || coalesce(v_section_items, '{}'::jsonb);
        v_merged_sections := coalesce(attempt.objective_result->'sections', '{}'::jsonb) || jsonb_build_object(
            p_section,
            jsonb_build_object(
                'points_earned', v_section_earned,
                'points_possible', v_section_possible,
                'answered_count', v_answered_count,
                'correct_count', v_correct_count,
                'total_count', v_item_count
            )
        );

        v_total_earned := round(
            coalesce((v_merged_sections->'mcq'->>'points_earned')::numeric, 0)
            + coalesce((v_merged_sections->'true_false'->>'points_earned')::numeric, 0),
            2
        );
        v_total_possible := round(
            coalesce((v_merged_sections->'mcq'->>'points_possible')::numeric, 0)
            + coalesce((v_merged_sections->'true_false'->>'points_possible')::numeric, 0),
            2
        );

        v_objective_result := jsonb_build_object(
            'points_earned', v_total_earned,
            'points_possible', v_total_possible,
            'items', v_merged_items,
            'sections', v_merged_sections
        );

        -- Lock all sections while section viva is active.
        if p_section = 'mcq' then
            v_new_locks := coalesce(attempt.section_locks, '{}'::jsonb)
                || jsonb_build_object('mcq', 'locked', 'true_false', 'locked', 'written', 'locked');
        else
            v_new_locks := coalesce(attempt.section_locks, '{}'::jsonb)
                || jsonb_build_object(
                    'mcq', coalesce(attempt.section_locks->>'mcq', 'disabled'),
                    'true_false', 'locked',
                    'written', 'locked'
                );
        end if;

        update public.methus_exam_attempts
        set objective_result = v_objective_result,
            raw_total_score = v_total_earned,
            status = case when p_section = 'mcq' then 'mcq_submitted' else 'tf_submitted' end,
            section_locks = v_new_locks,
            updated_at = now()
        where id = attempt.id
        returning * into attempt;

        return jsonb_build_object(
            'attempt_id', attempt.id,
            'exam_id', attempt.exam_id,
            'section', p_section,
            'status', attempt.status,
            'current_section', attempt.current_section,
            'section_locks', attempt.section_locks,
            'raw_total_score', attempt.raw_total_score,
            'points_earned', v_section_earned,
            'points_possible', v_section_possible,
            'answered_count', v_answered_count,
            'correct_count', v_correct_count,
            'total_count', v_item_count,
            'items', v_section_items
        );
    else
        -- Written section: accept either plain string or structured {text, ocr_text, latex, ...} object per item.
        for v_entry in select * from jsonb_each(p_answers) loop
            if jsonb_typeof(v_entry.value) = 'string' then
                if length(v_entry.value #>> '{}') > 20000 then
                    raise exception 'Written answer exceeds length limit' using errcode = '22023';
                end if;
            elsif jsonb_typeof(v_entry.value) = 'object' then
                if octet_length(v_entry.value::text) > 40000 then
                    raise exception 'Written answer payload exceeds size limit' using errcode = '22023';
                end if;
            else
                raise exception 'Written answer must be a string or structured OCR object' using errcode = '22023';
            end if;
        end loop;

        v_new_locks := coalesce(attempt.section_locks, '{}'::jsonb)
            || jsonb_build_object('written', 'locked');

        update public.methus_exam_attempts
        set written_answers = p_answers,
            status = 'written_submitted',
            section_locks = v_new_locks,
            updated_at = now()
        where id = attempt.id
        returning * into attempt;

        return jsonb_build_object(
            'attempt_id', attempt.id,
            'exam_id', attempt.exam_id,
            'section', 'written',
            'status', attempt.status,
            'current_section', attempt.current_section,
            'section_locks', attempt.section_locks,
            'raw_total_score', attempt.raw_total_score,
            'submitted_count', (select count(*) from jsonb_object_keys(p_answers)),
            'total_count', v_item_count
        );
    end if;
end;
$$;

-- Student-callable 3-arg RPC (verifies student_id = auth.uid(); runs SECURITY DEFINER to read private keys).
create or replace function public.methus_exam_submit_section(
    p_attempt_id uuid,
    p_section text,
    p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_caller_id uuid := auth.uid();
begin
    if v_caller_id is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;
    return methus_private.exam_submit_section_impl(v_caller_id, p_attempt_id, p_section, p_answers);
end;
$$;

-- Server-callable 4-arg overload for Next.js service_role API routes passing verified p_actor_id.
create or replace function public.methus_exam_submit_section(
    p_actor_id uuid,
    p_attempt_id uuid,
    p_section text,
    p_answers jsonb
)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
    select methus_private.exam_submit_section_impl(p_actor_id, p_attempt_id, p_section, p_answers);
$$;

-- Service-role-only section viva completion & state transition orchestrator.
create or replace function public.methus_exam_complete_section_viva(
    p_attempt_id uuid,
    p_section text,
    p_section_understanding numeric,
    p_viva_flags jsonb,
    p_orchestrator jsonb,
    p_sympy_results jsonb default null,
    p_written_ai_score numeric default null
)
returns public.methus_exam_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    exam public.methus_exam_sessions;
    v_has_tf boolean;
    v_has_written boolean;
    v_section_understanding jsonb;
    v_understanding_pct numeric(5,2);
    v_viva_flags jsonb;
    v_orchestrator jsonb;
    v_sympy jsonb;
    v_locks jsonb;
    v_next_status text;
    v_next_section text;
    v_objective_raw numeric(6,2);
    v_raw_total numeric(6,2);
    v_final_score numeric(6,2);
begin
    if p_section not in ('mcq', 'true_false', 'written') then
        raise exception 'Unsupported exam section' using errcode = '22023';
    end if;
    if p_section_understanding is not null and (p_section_understanding < 0 or p_section_understanding > 100) then
        raise exception 'Section understanding must be between 0 and 100' using errcode = '22023';
    end if;
    if p_viva_flags is not null and jsonb_typeof(p_viva_flags) is distinct from 'array' then
        raise exception 'Viva flags must be a JSON array' using errcode = '22023';
    end if;
    if p_orchestrator is not null and jsonb_typeof(p_orchestrator) is distinct from 'object' then
        raise exception 'Orchestrator decision payload must be a JSON object' using errcode = '22023';
    end if;
    if p_sympy_results is not null and jsonb_typeof(p_sympy_results) not in ('object', 'array') then
        raise exception 'SymPy results must be a JSON object or array' using errcode = '22023';
    end if;

    select * into attempt from public.methus_exam_attempts where id = p_attempt_id for update;
    if not found then
        raise exception 'Exam attempt not found' using errcode = '22023';
    end if;
    select * into strict exam from public.methus_exam_sessions where id = attempt.exam_id;

    if p_written_ai_score is not null and (p_written_ai_score < 0 or p_written_ai_score > exam.scoring_scale) then
        raise exception 'Written AI score outside exam scoring scale' using errcode = '22023';
    end if;

    if (p_section = 'mcq' and attempt.status <> 'mcq_submitted')
        or (p_section = 'true_false' and attempt.status <> 'tf_submitted')
        or (p_section = 'written' and attempt.status <> 'written_submitted')
    then
        raise exception 'Attempt is not awaiting viva completion for section %', p_section using errcode = '22023';
    end if;

    select
        exists (select 1 from public.methus_exam_items where exam_id = attempt.exam_id and submission_type = 'true_false'),
        exists (select 1 from public.methus_exam_items where exam_id = attempt.exam_id and submission_type = 'written')
    into v_has_tf, v_has_written;

    v_section_understanding := coalesce(attempt.section_understanding, '{}'::jsonb)
        || case
            when p_section_understanding is not null
                then jsonb_build_object(p_section, round(p_section_understanding, 2))
            else '{}'::jsonb
        end;

    select round(avg(e.value::numeric), 2)
    into v_understanding_pct
    from jsonb_each_text(v_section_understanding) as e(key, value)
    where e.value ~ '^[0-9]+(\.[0-9]+)?$';

    v_viva_flags := coalesce(attempt.viva_flags, '[]'::jsonb) || coalesce(p_viva_flags, '[]'::jsonb);

    v_orchestrator := coalesce(attempt.orchestrator_decisions, '{}'::jsonb)
        || case
            when p_orchestrator is not null then jsonb_build_object(p_section, p_orchestrator)
            else '{}'::jsonb
        end;

    v_sympy := coalesce(attempt.section_sympy_results, '{}'::jsonb)
        || case
            when p_sympy_results is not null then jsonb_build_object(p_section, p_sympy_results)
            else '{}'::jsonb
        end;

    v_objective_raw := coalesce((attempt.objective_result->>'points_earned')::numeric, coalesce(attempt.raw_total_score, 0));
    v_raw_total := coalesce(attempt.raw_total_score, v_objective_raw);
    v_locks := coalesce(attempt.section_locks, '{}'::jsonb);
    v_final_score := attempt.final_score;

    if p_section = 'mcq' then
        if v_has_tf then
            v_next_status := 'mcq_viva_completed';
            v_next_section := 'true_false';
            v_locks := v_locks || jsonb_build_object(
                'mcq', 'completed',
                'true_false', 'unlocked',
                'written', case when v_has_written then 'locked' else 'disabled' end
            );
        elsif v_has_written then
            v_next_status := 'mcq_viva_completed';
            v_next_section := 'written';
            v_locks := v_locks || jsonb_build_object(
                'mcq', 'completed',
                'true_false', 'disabled',
                'written', 'unlocked'
            );
        else
            v_next_section := 'done';
            v_raw_total := round(coalesce(v_objective_raw, 0), 2);
            if exam.visibility = 'shared' then
                v_next_status := 'scored';
                v_final_score := least(exam.scoring_scale, v_raw_total);
            else
                v_next_status := 'mcq_viva_completed';
                v_final_score := null;
            end if;
            v_locks := v_locks || jsonb_build_object(
                'mcq', 'completed',
                'true_false', 'disabled',
                'written', 'disabled'
            );
        end if;
    elsif p_section = 'true_false' then
        if v_has_written then
            v_next_status := 'tf_viva_completed';
            v_next_section := 'written';
            v_locks := v_locks || jsonb_build_object(
                'true_false', 'completed',
                'written', 'unlocked'
            );
        else
            -- Objective-only exams (e.g. midterm: 10 MCQ + 5 T/F + 0 Written):
            -- shared -> auto-scored with original raw score; assigned/class -> await lecturer review/finalization.
            v_next_section := 'done';
            v_raw_total := round(coalesce(v_objective_raw, 0), 2);
            if exam.visibility = 'shared' then
                v_next_status := 'scored';
                v_final_score := least(exam.scoring_scale, v_raw_total);
            else
                v_next_status := 'tf_viva_completed';
                v_final_score := null;
            end if;
            v_locks := v_locks || jsonb_build_object(
                'true_false', 'completed',
                'written', 'disabled'
            );
        end if;
    else
        -- Written section viva completed.
        v_next_section := 'done';
        v_locks := v_locks || jsonb_build_object('written', 'completed');
        if p_written_ai_score is not null then
            v_raw_total := round(least(exam.scoring_scale, coalesce(v_objective_raw, 0) + p_written_ai_score), 2);
        else
            v_raw_total := round(coalesce(v_raw_total, 0), 2);
        end if;

        if exam.visibility = 'shared' then
            -- Shared self-study exam: auto-scored without deducting raw score for viva understanding.
            v_next_status := 'scored';
            v_final_score := least(exam.scoring_scale, v_raw_total);
        else
            -- Assigned / class exam: awaits lecturer review and custom finalization.
            v_next_status := 'written_viva_completed';
            v_final_score := null;
        end if;
    end if;

    update public.methus_exam_attempts
    set status = v_next_status,
        current_section = v_next_section,
        section_locks = v_locks,
        raw_total_score = v_raw_total,
        understanding_pct = v_understanding_pct,
        section_understanding = v_section_understanding,
        section_sympy_results = v_sympy,
        orchestrator_decisions = v_orchestrator,
        viva_flags = v_viva_flags,
        final_score = v_final_score,
        updated_at = now()
    where id = attempt.id
    returning * into attempt;

    return attempt;
end;
$$;

-- ============================================================================
-- 7. Service-role-only Serious-Attempt Error Rate Analytics RPC
-- ============================================================================

create or replace function public.methus_exam_serious_error_stats(
    p_exam_id uuid,
    p_section text
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    v_submission_type text;
    v_total_items integer;
    v_serious_sample_count integer := 0;
    v_items jsonb := '[]'::jsonb;
begin
    if p_section not in ('mcq', 'true_false', 'written') then
        raise exception 'Unsupported exam section' using errcode = '22023';
    end if;

    v_submission_type := case p_section
        when 'mcq' then 'multiple_choice'
        when 'true_false' then 'true_false'
        else 'written'
    end;

    select count(*) into v_total_items
    from public.methus_exam_items
    where exam_id = p_exam_id and submission_type = v_submission_type;

    if v_total_items = 0 then
        return jsonb_build_object(
            'serious_sample_count', 0,
            'stats_eligible', false,
            'items', '[]'::jsonb
        );
    end if;

    if p_section in ('mcq', 'true_false') then
        with section_items as (
            select id, position, options
            from public.methus_exam_items
            where exam_id = p_exam_id and submission_type = v_submission_type
        ),
        completed_attempts as (
            select a.id as attempt_id, a.objective_result->'items' as result_items
            from public.methus_exam_attempts a
            where a.exam_id = p_exam_id
              and a.objective_result is not null
              and jsonb_typeof(a.objective_result->'items') = 'object'
              and (
                  (p_section = 'mcq' and a.status in (
                      'mcq_submitted', 'mcq_viva_completed', 'tf_submitted', 'tf_viva_completed',
                      'objective_submitted', 'viva_completed', 'written_submitted', 'written_viva_completed', 'scored'
                  ))
                  or (p_section = 'true_false' and a.status in (
                      'tf_submitted', 'tf_viva_completed',
                      'objective_submitted', 'viva_completed', 'written_submitted', 'written_viva_completed', 'scored'
                  ))
              )
        ),
        serious_attempts as (
            select ca.attempt_id, ca.result_items
            from completed_attempts ca
            cross join lateral (
                select count(*) filter (
                    where case
                        when jsonb_typeof(si.options) = 'object' then
                            exists (
                                select 1 from jsonb_each(
                                    case
                                        when jsonb_typeof(ca.result_items->si.id::text->'selected') = 'object'
                                            then ca.result_items->si.id::text->'selected'
                                        else '{}'::jsonb
                                    end
                                ) st
                                where st.value <> 'null'::jsonb
                            )
                        else
                            (ca.result_items->si.id::text->'selected') is not null
                            and (ca.result_items->si.id::text->'selected') <> 'null'::jsonb
                    end
                ) as answered_count
                from section_items si
            ) metrics
            where (metrics.answered_count::numeric / v_total_items::numeric) >= 0.70
        ),
        per_item as (
            select
                si.id as item_id,
                si.position,
                count(sa.attempt_id)::integer as total_count,
                count(sa.attempt_id) filter (
                    where coalesce(sa.result_items->si.id::text->>'correct', 'false') is distinct from 'true'
                )::integer as wrong_count
            from section_items si
            left join serious_attempts sa on sa.result_items ? si.id::text
            group by si.id, si.position
        )
        select
            (select count(*)::integer from serious_attempts),
            coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object(
                            'item_id', p.item_id,
                            'wrong_rate', case when p.total_count > 0 then round(p.wrong_count::numeric / p.total_count::numeric, 4) else 0 end,
                            'wrong_count', p.wrong_count,
                            'total_count', p.total_count
                        )
                        order by p.position
                    )
                    from per_item p
                ),
                '[]'::jsonb
            )
        into v_serious_sample_count, v_items;
    else
        with section_items as (
            select id, position
            from public.methus_exam_items
            where exam_id = p_exam_id and submission_type = 'written'
        ),
        completed_attempts as (
            select a.id as attempt_id, a.written_answers, a.written_assessment, a.section_sympy_results
            from public.methus_exam_attempts a
            where a.exam_id = p_exam_id
              and a.written_answers is not null
              and jsonb_typeof(a.written_answers) = 'object'
              and a.status in ('written_submitted', 'written_viva_completed', 'scored')
        ),
        serious_attempts as (
            select ca.attempt_id, ca.written_assessment, ca.section_sympy_results
            from completed_attempts ca
            cross join lateral (
                select count(*) filter (
                    where case
                        when jsonb_typeof(ca.written_answers->si.id::text) = 'string'
                            then length(trim(ca.written_answers->>si.id::text)) > 0
                        when jsonb_typeof(ca.written_answers->si.id::text) = 'object'
                            then length(trim(coalesce(
                                ca.written_answers->si.id::text->>'text',
                                ca.written_answers->si.id::text->>'ocr_text',
                                ca.written_answers->si.id::text->>'latex',
                                ''
                            ))) > 0
                        else false
                    end
                ) as answered_count
                from section_items si
            ) metrics
            where (metrics.answered_count::numeric / v_total_items::numeric) >= 0.70
        ),
        per_item as (
            select
                si.id as item_id,
                si.position,
                count(sa.attempt_id)::integer as total_count,
                count(sa.attempt_id) filter (
                    where (
                        coalesce(sa.section_sympy_results->'written'->si.id::text->>'is_correct', '') = 'false'
                        or (
                            sa.written_assessment is not null
                            and sa.written_assessment->si.id::text->>'status' = 'assessed'
                            and coalesce((sa.written_assessment->si.id::text->>'score')::numeric, 0) = 0
                        )
                    )
                )::integer as wrong_count
            from section_items si
            left join serious_attempts sa on true
            group by si.id, si.position
        )
        select
            (select count(*)::integer from serious_attempts),
            coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object(
                            'item_id', p.item_id,
                            'wrong_rate', case when p.total_count > 0 then round(p.wrong_count::numeric / p.total_count::numeric, 4) else 0 end,
                            'wrong_count', p.wrong_count,
                            'total_count', p.total_count
                        )
                        order by p.position
                    )
                    from per_item p
                ),
                '[]'::jsonb
            )
        into v_serious_sample_count, v_items;
    end if;

    return jsonb_build_object(
        'serious_sample_count', v_serious_sample_count,
        'stats_eligible', (v_serious_sample_count >= 10),
        'items', v_items
    );
end;
$$;

-- ============================================================================
-- 8. Privileges (strict least privilege; keep private & orchestrator RPCs server-only)
-- ============================================================================

revoke all on function
    methus_private.exam_valid_scoring(jsonb),
    methus_private.exam_valid_snapshot_key(text, jsonb, text, jsonb),
    methus_private.exam_submit_section_impl(uuid, uuid, text, jsonb),
    public.methus_exam_configure(uuid, uuid, jsonb, boolean),
    public.methus_exam_create(uuid, uuid, uuid, text, text, jsonb),
    public.methus_exam_create_scoped(uuid, uuid, uuid, text, text, jsonb, uuid),
    public.methus_exam_create_scoped(uuid, uuid, uuid, text, text, jsonb, uuid, text, numeric, jsonb),
    public.methus_exam_import_scoped(uuid, uuid, text, text, text, jsonb, uuid, jsonb),
    public.methus_exam_import_scoped(uuid, uuid, text, text, text, jsonb, uuid, jsonb, text, numeric, jsonb),
    public.methus_exam_start(uuid, uuid, uuid),
    public.methus_exam_viva_read(uuid, uuid),
    public.methus_exam_get_grading_context(uuid, uuid),
    public.methus_exam_submit_written(uuid, uuid, jsonb),
    public.methus_exam_record_written(uuid, uuid, jsonb),
    public.methus_exam_finalize(uuid, uuid, numeric, text),
    public.methus_exam_submit_section(uuid, text, jsonb),
    public.methus_exam_submit_section(uuid, uuid, text, jsonb),
    public.methus_exam_complete_section_viva(uuid, text, numeric, jsonb, jsonb, jsonb, numeric),
    public.methus_exam_serious_error_stats(uuid, text)
from public, anon, authenticated;

grant execute on function
    methus_private.exam_valid_scoring(jsonb),
    methus_private.exam_valid_snapshot_key(text, jsonb, text, jsonb),
    methus_private.exam_submit_section_impl(uuid, uuid, text, jsonb),
    public.methus_exam_configure(uuid, uuid, jsonb, boolean),
    public.methus_exam_create(uuid, uuid, uuid, text, text, jsonb),
    public.methus_exam_create_scoped(uuid, uuid, uuid, text, text, jsonb, uuid),
    public.methus_exam_create_scoped(uuid, uuid, uuid, text, text, jsonb, uuid, text, numeric, jsonb),
    public.methus_exam_import_scoped(uuid, uuid, text, text, text, jsonb, uuid, jsonb),
    public.methus_exam_import_scoped(uuid, uuid, text, text, text, jsonb, uuid, jsonb, text, numeric, jsonb),
    public.methus_exam_start(uuid, uuid, uuid),
    public.methus_exam_viva_read(uuid, uuid),
    public.methus_exam_get_grading_context(uuid, uuid),
    public.methus_exam_submit_written(uuid, uuid, jsonb),
    public.methus_exam_record_written(uuid, uuid, jsonb),
    public.methus_exam_finalize(uuid, uuid, numeric, text),
    public.methus_exam_submit_section(uuid, uuid, text, jsonb),
    public.methus_exam_complete_section_viva(uuid, text, numeric, jsonb, jsonb, jsonb, numeric),
    public.methus_exam_serious_error_stats(uuid, text)
to service_role;

-- Server-only privileges (no SECURITY DEFINER exposed to anon/authenticated).
grant execute on function
    public.methus_exam_submit_section(uuid, text, jsonb)
to service_role;
