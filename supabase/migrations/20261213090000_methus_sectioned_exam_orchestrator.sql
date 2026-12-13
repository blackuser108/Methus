-- Sectioned Exam Orchestrator & Flexible Templates (topic / midterm / final)
-- Idempotent migration: safe to re-apply; preserves backward compatibility with existing RPCs and tests.

-- ============================================================================
-- 1. public.methus_exam_sessions: template, flexible scoring scale, section config
-- ============================================================================

alter table public.methus_exam_sessions
    add column if not exists exam_template text not null default 'topic',
    add column if not exists scoring_scale numeric(6,2) not null default 13,
    add column if not exists section_config jsonb not null default '{}'::jsonb;

do $$
begin
    alter table public.methus_exam_sessions
        drop constraint if exists methus_exam_sessions_exam_template_check;
    alter table public.methus_exam_sessions
        add constraint methus_exam_sessions_exam_template_check
        check (exam_template in ('topic', 'midterm', 'final'));

    alter table public.methus_exam_sessions
        drop constraint if exists methus_exam_sessions_scoring_scale_check;
    alter table public.methus_exam_sessions
        add constraint methus_exam_sessions_scoring_scale_check
        check (scoring_scale > 0 and scoring_scale <= 1000);

    alter table public.methus_exam_sessions
        drop constraint if exists methus_exam_sessions_section_config_check;
    alter table public.methus_exam_sessions
        add constraint methus_exam_sessions_section_config_check
        check (jsonb_typeof(section_config) = 'object');
end $$;

-- Relax scoring validator to allow 0-point disabled sections and flexible total scales (10, 13, 30, custom).
create or replace function methus_private.exam_valid_scoring(p_scoring jsonb)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
    key text;
    points numeric;
    total numeric := 0;
begin
    if jsonb_typeof(p_scoring) is distinct from 'object'
        or (p_scoring - 'multiple_choice' - 'true_false' - 'written') is distinct from '{}'::jsonb then
        return false;
    end if;
    foreach key in array array['multiple_choice', 'true_false', 'written'] loop
        if jsonb_typeof(p_scoring->key) is distinct from 'number' then
            return false;
        end if;
        points := (p_scoring->>key)::numeric;
        if points < 0 or points > 1000 or scale(points) > 2 then
            return false;
        end if;
        total := total + points;
    end loop;
    return total > 0 and total <= 1000;
end;
$$;

-- Sync legacy sessions' scoring_scale with their actual scoring sum (e.g. 10) without touching configured sessions.
update public.methus_exam_sessions
set scoring_scale = round(
    (scoring->>'multiple_choice')::numeric
    + (scoring->>'true_false')::numeric
    + (scoring->>'written')::numeric,
    2
)
where section_config = '{}'::jsonb
  and methus_private.exam_valid_scoring(scoring)
  and scoring_scale is distinct from round(
      (scoring->>'multiple_choice')::numeric
      + (scoring->>'true_false')::numeric
      + (scoring->>'written')::numeric,
      2
  );

-- ============================================================================
-- 2. public.methus_exam_attempts: sectioned status, locks, raw score & understanding
-- ============================================================================

alter table public.methus_exam_attempts
    add column if not exists current_section text not null default 'mcq',
    add column if not exists section_locks jsonb not null default '{}'::jsonb,
    add column if not exists raw_total_score numeric(6,2),
    add column if not exists understanding_pct numeric(5,2),
    add column if not exists section_understanding jsonb not null default '{}'::jsonb,
    add column if not exists section_sympy_results jsonb not null default '{}'::jsonb,
    add column if not exists orchestrator_decisions jsonb not null default '{}'::jsonb,
    add column if not exists viva_flags jsonb not null default '[]'::jsonb;

do $$
begin
    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_status_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_status_check
        check (status in (
            'draft',
            'mcq_submitted',
            'mcq_viva_completed',
            'tf_submitted',
            'tf_viva_completed',
            'objective_submitted',
            'viva_completed',
            'written_submitted',
            'written_viva_completed',
            'scored'
        ));

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_final_score_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_final_score_check
        check (final_score is null or (final_score >= 0 and final_score <= 1000));

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_current_section_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_current_section_check
        check (current_section in ('mcq', 'true_false', 'written', 'done'));

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_section_locks_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_section_locks_check
        check (jsonb_typeof(section_locks) = 'object');

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_raw_total_score_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_raw_total_score_check
        check (raw_total_score is null or (raw_total_score >= 0 and raw_total_score <= 1000));

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_understanding_pct_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_understanding_pct_check
        check (understanding_pct is null or (understanding_pct >= 0 and understanding_pct <= 100));

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_section_understanding_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_section_understanding_check
        check (jsonb_typeof(section_understanding) = 'object');

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_section_sympy_results_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_section_sympy_results_check
        check (jsonb_typeof(section_sympy_results) = 'object');

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_orchestrator_decisions_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_orchestrator_decisions_check
        check (jsonb_typeof(orchestrator_decisions) = 'object');

    alter table public.methus_exam_attempts
        drop constraint if exists methus_exam_attempts_viva_flags_check;
    alter table public.methus_exam_attempts
        add constraint methus_exam_attempts_viva_flags_check
        check (jsonb_typeof(viva_flags) = 'array');
end $$;

update public.methus_exam_attempts
set current_section = 'done'
where status = 'scored' and current_section <> 'done';

create index if not exists methus_exam_attempts_exam_status_idx
    on public.methus_exam_attempts (exam_id, status);

-- Allow lecturers to inspect attempts awaiting finalization in written_viva_completed as well.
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
                                methus_exam_attempts.status in ('written_submitted', 'written_viva_completed', 'scored')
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

-- ============================================================================
-- 3. public.methus_exam_items & methus_private.exam_item_keys: flexible items & SymPy/viva keys
-- ============================================================================

alter table public.methus_exam_items
    add column if not exists points numeric(6,2);

do $$
begin
    alter table public.methus_exam_items
        drop constraint if exists methus_exam_items_check;
    alter table public.methus_exam_items
        add constraint methus_exam_items_check
        check (
            position >= 1 and position <= 200
            and (
                (submission_type in ('multiple_choice', 'true_false') and options is not null)
                or (submission_type = 'written' and options is null)
            )
        );

    alter table public.methus_exam_items
        drop constraint if exists methus_exam_items_points_check;
    alter table public.methus_exam_items
        add constraint methus_exam_items_points_check
        check (points is null or (points > 0 and points <= 1000));
end $$;

alter table methus_private.exam_item_keys
    add column if not exists expected_answer_sympy text,
    add column if not exists rubric_steps jsonb,
    add column if not exists core_viva_prompts jsonb;

do $$
begin
    alter table methus_private.exam_item_keys
        drop constraint if exists exam_item_keys_rubric_steps_check;
    alter table methus_private.exam_item_keys
        add constraint exam_item_keys_rubric_steps_check
        check (rubric_steps is null or jsonb_typeof(rubric_steps) in ('array', 'object'));

    alter table methus_private.exam_item_keys
        drop constraint if exists exam_item_keys_core_viva_prompts_check;
    alter table methus_private.exam_item_keys
        add constraint exam_item_keys_core_viva_prompts_check
        check (core_viva_prompts is null or jsonb_typeof(core_viva_prompts) in ('array', 'object'));
end $$;

-- Allow objective keys to omit static viva scripts when dynamic orchestrator viva is used,
-- while still strictly validating viva/viva_parts whenever present.
create or replace function methus_private.exam_valid_snapshot_key(
    p_type text,
    p_options jsonb,
    p_answer text,
    p_reference jsonb
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
    answers jsonb := p_reference->'group_answers';
    parts jsonb := p_reference->'viva_parts';
begin
    if jsonb_typeof(p_reference) is distinct from 'object'
        or length(trim(coalesce(p_reference->>'solution', ''))) = 0
        or (jsonb_typeof(p_reference->'rubric') in ('array', 'object')) is not true then
        return false;
    end if;
    if p_type = 'written' then
        return p_answer is null;
    end if;
    if jsonb_typeof(p_options) = 'object' then
        if p_answer is not null
            or jsonb_typeof(answers) is distinct from 'object'
            or methus_private.exam_normalize_selection(p_options, answers) is distinct from answers
            or exists (select 1 from jsonb_each(answers) where value = 'null'::jsonb)
        then
            return false;
        end if;
        if parts is not null and parts <> 'null'::jsonb then
            if jsonb_typeof(parts) is distinct from 'object'
                or (parts - array['A', 'B', 'C', 'D', 'E']) <> '{}'::jsonb then
                return false;
            end if;
            return not exists (
                select 1 from unnest(array['A', 'B', 'C', 'D', 'E']) as part(label)
                where not methus_private.exam_valid_viva_pair(parts->part.label->'viva')
            );
        end if;
        return true;
    end if;
    if p_answer is null
        or methus_private.exam_normalize_selection(p_options, to_jsonb(p_answer)) is null then
        return false;
    end if;
    if p_reference ? 'viva' and p_reference->'viva' <> 'null'::jsonb then
        return jsonb_typeof(p_reference->'viva') = 'object'
            and nullif(p_reference->'viva'->'correct', 'null'::jsonb) is not null
            and nullif(p_reference->'viva'->'incorrect', 'null'::jsonb) is not null;
    end if;
    return true;
end;
$$;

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
