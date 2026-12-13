-- Sectioned Exam Orchestrator Security & Integrity Hardening (SA-6 ECC Audit)
-- Idempotent migration: safe to re-apply; preserves backward compatibility with legacy 13-item flows.

-- ============================================================================
-- 1. [CRITICAL] Prevent sectioned attempts from bypassing part-by-part locks via legacy submit_objective
-- ============================================================================

create or replace function public.methus_exam_submit_objective(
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
    scoring jsonb;
    normalized jsonb;
    invalid_count integer;
    result jsonb;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);

    if coalesce(attempt.section_locks, '{}'::jsonb) <> '{}'::jsonb then
        raise exception 'Sectioned exam must submit part-by-part via methus_exam_submit_section'
            using errcode = '22023';
    end if;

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

    update public.methus_exam_attempts
    set objective_result = result,
        status = 'objective_submitted',
        updated_at = now()
    where id = attempt.id
    returning * into attempt;
    return attempt;
end;
$$;

-- ============================================================================
-- 2. [HIGH] Enforce strict section lock check in methus_exam_submit_written
-- ============================================================================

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

    if not (
        attempt.status = 'viva_completed'
        or (
            attempt.current_section = 'written'
            and coalesce(attempt.section_locks->>'written', 'unlocked') = 'unlocked'
            and attempt.status in ('draft', 'mcq_viva_completed', 'tf_viva_completed')
        )
    ) then
        if attempt.written_answers = p_answers then return attempt; end if;
        raise exception 'Written answers require unlocked written section and can be submitted only once'
            using errcode = '22023';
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

-- ============================================================================
-- 3. [HIGH] Coerce missing/null written entries to "" in exam_submit_section_impl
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
    v_normalized_written jsonb;
    v_written_answered_count integer;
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
                            from jsonb_each(
                                case
                                    when jsonb_typeof(k.reference->'group_answers') = 'object'
                                        then k.reference->'group_answers'
                                    else '{}'::jsonb
                                end
                            ) as sub(key, expected_val)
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
        -- Written section: accept string, structured OCR object, or null (coerced to "").
        for v_entry in select * from jsonb_each(p_answers) loop
            if jsonb_typeof(v_entry.value) = 'null' then
                continue;
            elsif jsonb_typeof(v_entry.value) = 'string' then
                if length(v_entry.value #>> '{}') > 20000 then
                    raise exception 'Written answer exceeds length limit' using errcode = '22023';
                end if;
            elsif jsonb_typeof(v_entry.value) = 'object' then
                if octet_length(v_entry.value::text) > 40000 then
                    raise exception 'Written answer payload exceeds size limit' using errcode = '22023';
                end if;
            else
                raise exception 'Written answer must be a string, structured OCR object, or null'
                    using errcode = '22023';
            end if;
        end loop;

        -- Coerce missing or JSON null entries for ALL written items of this exam to "".
        select
            coalesce(
                jsonb_object_agg(
                    i.id::text,
                    case
                        when p_answers ? i.id::text
                            and p_answers->i.id::text is not null
                            and p_answers->i.id::text <> 'null'::jsonb
                            then p_answers->i.id::text
                        else to_jsonb(''::text)
                    end
                ),
                '{}'::jsonb
            ),
            count(*) filter (
                where p_answers ? i.id::text
                  and (
                      (jsonb_typeof(p_answers->i.id::text) = 'string'
                          and length(trim(p_answers->>i.id::text)) > 0)
                      or (jsonb_typeof(p_answers->i.id::text) = 'object'
                          and length(trim(coalesce(
                              p_answers->i.id::text->>'text',
                              p_answers->i.id::text->>'ocr_text',
                              p_answers->i.id::text->>'latex',
                              ''
                          ))) > 0)
                  )
            )::integer
        into v_normalized_written, v_written_answered_count
        from public.methus_exam_items i
        where i.exam_id = attempt.exam_id and i.submission_type = 'written';

        v_new_locks := coalesce(attempt.section_locks, '{}'::jsonb)
            || jsonb_build_object('written', 'locked');

        update public.methus_exam_attempts
        set written_answers = v_normalized_written,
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
            'submitted_count', v_written_answered_count,
            'total_count', v_item_count
        );
    end if;
end;
$$;

-- ============================================================================
-- 4. [HIGH] Atomic FOR UPDATE section viva progress advance RPC (optimistic revision lock)
-- ============================================================================

create or replace function public.methus_exam_section_viva_advance(
    p_attempt_id uuid,
    p_section text,
    p_expected_revision integer,
    p_next_progress jsonb,
    p_viva_result_patch jsonb default null
)
returns public.methus_exam_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    v_current_revision integer;
    v_section_obj jsonb;
    v_effective_progress jsonb;
    v_next_decisions jsonb;
    v_next_viva_result jsonb;
begin
    if p_section not in ('mcq', 'true_false', 'written') then
        raise exception 'Unsupported exam section' using errcode = '22023';
    end if;
    if p_expected_revision is null or p_expected_revision < 0 then
        raise exception 'Expected revision must be a non-negative integer' using errcode = '22023';
    end if;
    if jsonb_typeof(p_next_progress) is distinct from 'object' then
        raise exception 'Next progress payload must be a JSON object' using errcode = '22023';
    end if;
    if p_viva_result_patch is not null and jsonb_typeof(p_viva_result_patch) is distinct from 'object' then
        raise exception 'Viva result patch must be a JSON object' using errcode = '22023';
    end if;

    select * into attempt
    from public.methus_exam_attempts
    where id = p_attempt_id
    for update;

    if not found then
        raise exception 'Exam attempt not found' using errcode = '22023';
    end if;

    v_current_revision := coalesce(
        (attempt.orchestrator_decisions->p_section->'_progress'->>'revision')::integer,
        0
    );

    if v_current_revision is distinct from p_expected_revision then
        raise exception 'Section viva revision conflict: expected %, found %',
            p_expected_revision, v_current_revision
            using errcode = '40001';
    end if;

    v_section_obj := case
        when jsonb_typeof(attempt.orchestrator_decisions->p_section) = 'object'
            then attempt.orchestrator_decisions->p_section
        else '{}'::jsonb
    end;

    v_effective_progress := case
        when p_next_progress ? 'revision' then p_next_progress
        else p_next_progress || jsonb_build_object('revision', p_expected_revision + 1)
    end;

    v_next_decisions := coalesce(attempt.orchestrator_decisions, '{}'::jsonb)
        || jsonb_build_object(
            p_section,
            v_section_obj || jsonb_build_object('_progress', v_effective_progress)
        );

    v_next_viva_result := case
        when p_viva_result_patch is not null
            then coalesce(attempt.viva_result, '{}'::jsonb) || p_viva_result_patch
        else attempt.viva_result
    end;

    update public.methus_exam_attempts
    set orchestrator_decisions = v_next_decisions,
        viva_result = v_next_viva_result,
        updated_at = now()
    where id = attempt.id
    returning * into attempt;

    return attempt;
end;
$$;

-- ============================================================================
-- 5. [MEDIUM] Exclude current attempt from methus_exam_serious_error_stats (2-arg compatible)
-- ============================================================================

-- Drop legacy 2-arg overload first to avoid overload ambiguity with default-null 3rd param.
drop function if exists public.methus_exam_serious_error_stats(uuid, text);

create or replace function public.methus_exam_serious_error_stats(
    p_exam_id uuid,
    p_section text,
    p_exclude_attempt_id uuid default null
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
              and a.id is distinct from p_exclude_attempt_id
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
              and a.id is distinct from p_exclude_attempt_id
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
-- 6. [MEDIUM] Guard finalize & lecturer read scope while Part 3 sectioned viva is in-flight
-- ============================================================================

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
            or (
                attempt.status = 'written_submitted'
                and attempt.written_assessment is not null
                and not (coalesce(attempt.orchestrator_decisions, '{}'::jsonb) ? 'written')
            )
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

do $$
begin
    if exists (
        select 1 from pg_policies
        where schemaname = 'public'
          and tablename = 'methus_exam_attempts'
          and policyname = 'methus_exam_attempt_read_scope'
    ) then
        alter policy methus_exam_attempt_read_scope on public.methus_exam_attempts
            using (
                exists (
                    select 1 from public.methus_exam_sessions e
                    where e.id = methus_exam_attempts.exam_id and (
                        student_id = (select auth.uid())
                        or (
                            e.lecturer_id = (select auth.uid())
                            and (
                                methus_exam_attempts.status in ('written_viva_completed', 'scored')
                                or (
                                    methus_exam_attempts.status = 'written_submitted'
                                    and not (coalesce(methus_exam_attempts.orchestrator_decisions, '{}'::jsonb) ? 'written')
                                )
                                or (
                                    methus_exam_attempts.status in ('tf_viva_completed', 'mcq_viva_completed')
                                    and methus_exam_attempts.current_section = 'done'
                                )
                            )
                        )
                    )
                )
            );
    end if;
end $$;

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
                    a.status in ('written_viva_completed', 'scored')
                    or (
                        a.status = 'written_submitted'
                        and not (coalesce(a.orchestrator_decisions, '{}'::jsonb) ? 'written')
                    )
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

-- ============================================================================
-- 7. Privileges (strict service_role-only on all modified/new RPCs)
-- ============================================================================

revoke all on function
    methus_private.exam_submit_section_impl(uuid, uuid, text, jsonb),
    public.methus_exam_submit_objective(uuid, uuid, jsonb),
    public.methus_exam_submit_written(uuid, uuid, jsonb),
    public.methus_exam_section_viva_advance(uuid, text, integer, jsonb, jsonb),
    public.methus_exam_serious_error_stats(uuid, text, uuid),
    public.methus_exam_finalize(uuid, uuid, numeric, text),
    public.methus_exam_viva_read(uuid, uuid)
from public, anon, authenticated;

grant execute on function
    methus_private.exam_submit_section_impl(uuid, uuid, text, jsonb),
    public.methus_exam_submit_objective(uuid, uuid, jsonb),
    public.methus_exam_submit_written(uuid, uuid, jsonb),
    public.methus_exam_section_viva_advance(uuid, text, integer, jsonb, jsonb),
    public.methus_exam_serious_error_stats(uuid, text, uuid),
    public.methus_exam_finalize(uuid, uuid, numeric, text),
    public.methus_exam_viva_read(uuid, uuid)
to service_role;
