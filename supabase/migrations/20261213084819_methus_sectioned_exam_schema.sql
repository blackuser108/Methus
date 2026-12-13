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

