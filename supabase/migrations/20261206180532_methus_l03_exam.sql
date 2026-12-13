create table public.methus_exam_sessions (
    id uuid primary key,
    code text not null unique check (length(trim(code)) > 0),
    lecturer_id uuid not null references public.profiles (id),
    source_exam_id uuid references public.methus_exam_sessions (id),
    subject text not null check (length(trim(subject)) > 0),
    topic text not null check (length(trim(topic)) > 0),
    title text not null check (length(trim(title)) > 0),
    status text not null default 'draft' check (status in ('draft', 'published')),
    scoring jsonb not null default '{"multiple_choice":4,"true_false":2,"written":4}',
    published_at timestamptz,
    check ((status = 'published') = (published_at is not null))
);

create index methus_exam_sessions_lecturer_idx on public.methus_exam_sessions (lecturer_id);
create index methus_exam_sessions_source_idx on public.methus_exam_sessions (source_exam_id)
    where source_exam_id is not null;

create table public.methus_exam_items (
    exam_id uuid not null references public.methus_exam_sessions (id) on delete cascade,
    id uuid not null,
    code text not null check (length(trim(code)) > 0),
    position smallint not null,
    submission_type text not null,
    title text not null check (length(trim(title)) > 0),
    problem_text text not null check (length(trim(problem_text)) > 0),
    problem_latex text,
    options jsonb,
    primary key (exam_id, id),
    unique (exam_id, code),
    unique (exam_id, position),
    check (
        (position between 1 and 5 and submission_type = 'multiple_choice' and options is not null) or
        (position between 6 and 10 and submission_type = 'true_false' and options is not null) or
        (position between 11 and 13 and submission_type = 'written' and options is null)
    )
);

create table methus_private.exam_item_keys (
    exam_id uuid not null,
    question_id uuid not null,
    answer text,
    reference jsonb not null check (jsonb_typeof(reference) = 'object'),
    primary key (exam_id, question_id),
    foreign key (exam_id, question_id)
        references public.methus_exam_items (exam_id, id) on delete cascade
);

create table public.methus_exam_enrollments (
    exam_id uuid not null references public.methus_exam_sessions (id) on delete cascade,
    student_id uuid not null references public.profiles (id),
    primary key (exam_id, student_id)
);

create index methus_exam_enrollments_student_idx on public.methus_exam_enrollments (student_id);

create table public.methus_exam_attempts (
    id uuid primary key,
    exam_id uuid not null,
    student_id uuid not null,
    status text not null default 'draft'
        check (status in ('draft', 'objective_submitted', 'viva_completed', 'written_submitted', 'scored')),
    objective_result jsonb,
    viva_result jsonb,
    written_answers jsonb,
    written_assessment jsonb,
    final_score numeric check (final_score between 0 and 10),
    final_feedback text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    foreign key (exam_id, student_id) references public.methus_exam_enrollments (exam_id, student_id),
    unique (exam_id, student_id),
    check ((status = 'scored') = (final_score is not null))
);

create index methus_exam_attempts_student_idx on public.methus_exam_attempts (student_id);

alter table public.methus_exam_sessions enable row level security;
alter table public.methus_exam_items enable row level security;
alter table public.methus_exam_enrollments enable row level security;
alter table public.methus_exam_attempts enable row level security;
alter table methus_private.exam_item_keys enable row level security;

revoke all on public.methus_exam_sessions, public.methus_exam_items,
    public.methus_exam_enrollments, public.methus_exam_attempts,
    methus_private.exam_item_keys from public, anon, authenticated;
grant select on public.methus_exam_sessions, public.methus_exam_items,
    public.methus_exam_enrollments, public.methus_exam_attempts to authenticated;
grant select, insert, update on public.methus_exam_sessions, public.methus_exam_items,
    public.methus_exam_enrollments, public.methus_exam_attempts,
    methus_private.exam_item_keys to service_role;

create policy methus_exam_enrollment_read_own on public.methus_exam_enrollments
    for select to authenticated using (student_id = (select auth.uid()));

create policy methus_exam_session_read_scope on public.methus_exam_sessions
    for select to authenticated using (
        lecturer_id = (select auth.uid()) or (
            status = 'published' and exists (
                select 1 from public.methus_exam_enrollments e
                where e.exam_id = methus_exam_sessions.id and e.student_id = (select auth.uid())
            )
        )
    );

create policy methus_exam_item_read_scope on public.methus_exam_items
    for select to authenticated using (
        exists (select 1 from public.methus_exam_sessions e where e.id = methus_exam_items.exam_id)
    );

create policy methus_exam_attempt_read_scope on public.methus_exam_attempts
    for select to authenticated using (
        student_id = (select auth.uid()) or exists (
            select 1 from public.methus_exam_sessions e
            where e.id = methus_exam_attempts.exam_id and e.lecturer_id = (select auth.uid())
                and methus_exam_attempts.status in ('written_submitted', 'scored')
        )
    );

-- Internal guards are available to the server role only.
create function methus_private.exam_valid_scoring(p_scoring jsonb)
returns boolean
language plpgsql immutable security invoker set search_path = ''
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
        if jsonb_typeof(p_scoring->key) is distinct from 'number' then return false; end if;
        points := (p_scoring->>key)::numeric;
        if points <= 0 or points > 10 or scale(points) > 2 or (key = 'written' and points < 0.03)
        then return false; end if;
        total := total + points;
    end loop;
    return total = 10;
end;
$$;

create function methus_private.exam_valid_options(p_type text, p_options jsonb)
returns boolean
language plpgsql immutable security invoker set search_path = ''
as $$
declare
    labels text[];
begin
    if p_type = 'written' then return p_options is null; end if;
    if jsonb_typeof(p_options) is distinct from 'array' then return false; end if;
    if exists (
        select 1 from jsonb_array_elements(p_options) o(value)
        where jsonb_typeof(o.value) is distinct from 'object'
            or (o.value - 'label' - 'text') is distinct from '{}'::jsonb
            or jsonb_typeof(o.value->'label') is distinct from 'string'
            or jsonb_typeof(o.value->'text') is distinct from 'string'
            or length(trim(o.value->>'text')) = 0
    ) then return false; end if;
    select array_agg(o.value->>'label' order by o.ordinality) into labels
    from jsonb_array_elements(p_options) with ordinality o(value, ordinality);
    return case p_type
        when 'multiple_choice' then labels is not distinct from array['A', 'B', 'C', 'D']
        when 'true_false' then labels is not distinct from array['true', 'false']
        else false
    end;
end;
$$;

alter table public.methus_exam_sessions
    add constraint methus_exam_sessions_scoring_check check (methus_private.exam_valid_scoring(scoring));
alter table public.methus_exam_items
    add constraint methus_exam_items_options_check check (methus_private.exam_valid_options(submission_type, options));

create function methus_private.exam_attempt_lock(p_actor_id uuid, p_attempt_id uuid)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
begin
    select * into attempt from public.methus_exam_attempts
    where id = p_attempt_id and student_id = p_actor_id
    for update;
    if not found then raise exception 'Exam attempt is not available to this student' using errcode = '42501'; end if;
    return attempt;
end;
$$;

-- An instructor creates a draft from a published question snapshot. Scoring may change until publish.
create function public.methus_exam_create(
    p_actor_id uuid, p_exam_id uuid, p_source_exam_id uuid, p_code text, p_title text, p_scoring jsonb
)
returns public.methus_exam_sessions
language plpgsql security invoker set search_path = ''
as $$
declare
    source_exam public.methus_exam_sessions;
    new_exam public.methus_exam_sessions;
begin
    if not exists (select 1 from public.profiles where id = p_actor_id and role = 'lecturer') then
        raise exception 'Lecturer role required' using errcode = '42501';
    end if;
    select * into source_exam from public.methus_exam_sessions
    where id = p_source_exam_id and status = 'published' and lecturer_id = p_actor_id;
    if not found then raise exception 'Published source exam unavailable to this lecturer' using errcode = '42501'; end if;
    if not methus_private.exam_valid_scoring(p_scoring) then
        raise exception 'Section scores must sum to ten, with at least 0.03 for the written section' using errcode = '22023';
    end if;
    insert into public.methus_exam_sessions (id, code, lecturer_id, source_exam_id, subject, topic, title, scoring)
    values (p_exam_id, p_code, p_actor_id, p_source_exam_id, source_exam.subject, source_exam.topic, p_title, p_scoring)
    on conflict (id) do nothing returning * into new_exam;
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
        exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options
    )
    select p_exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options
    from public.methus_exam_items where exam_id = p_source_exam_id;
    insert into methus_private.exam_item_keys (exam_id, question_id, answer, reference)
    select p_exam_id, question_id, answer, reference
    from methus_private.exam_item_keys where exam_id = p_source_exam_id;
    return new_exam;
end;
$$;

create function public.methus_exam_configure(p_actor_id uuid, p_exam_id uuid, p_scoring jsonb, p_publish boolean)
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
                length(trim(coalesce(k.reference->>'solution', ''))) = 0 or
                (jsonb_typeof(k.reference->'rubric') in ('array', 'object')) is not true or
                (i.submission_type = 'written' and k.answer is not null) or
                (i.submission_type <> 'written' and (
                    k.answer is null or
                    jsonb_typeof(k.reference->'viva') is distinct from 'object' or
                    nullif(k.reference->'viva'->'correct', 'null'::jsonb) is null or
                    nullif(k.reference->'viva'->'incorrect', 'null'::jsonb) is null or
                    not exists (
                        select 1 from jsonb_array_elements(i.options) o(value)
                        where o.value->>'label' = k.answer
                    )
                ))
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

create function public.methus_exam_enroll(p_actor_id uuid, p_exam_id uuid, p_student_id uuid)
returns public.methus_exam_enrollments
language plpgsql security invoker set search_path = ''
as $$
declare
    enrollment public.methus_exam_enrollments;
begin
    if not exists (
        select 1 from public.methus_exam_sessions e join public.profiles p on e.lecturer_id = p.id
        where e.id = p_exam_id and p.id = p_actor_id and p.role = 'lecturer'
    ) then raise exception 'Exam is not available to this lecturer' using errcode = '42501'; end if;
    if not exists (select 1 from public.profiles where id = p_student_id and role = 'student') then
        raise exception 'Student role required for enrollment' using errcode = '22023';
    end if;
    insert into public.methus_exam_enrollments (exam_id, student_id)
    values (p_exam_id, p_student_id) on conflict (exam_id, student_id) do nothing;
    select * into enrollment from public.methus_exam_enrollments
    where exam_id = p_exam_id and student_id = p_student_id;
    return enrollment;
end;
$$;

create function public.methus_exam_start(p_actor_id uuid, p_exam_id uuid, p_attempt_id uuid)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
begin
    if not exists (
        select 1 from public.methus_exam_enrollments s
        join public.methus_exam_sessions e on e.id = s.exam_id
        join public.profiles p on p.id = s.student_id
        where s.exam_id = p_exam_id and s.student_id = p_actor_id
            and p.role = 'student' and e.status = 'published'
    ) then raise exception 'Published exam is not available to this student' using errcode = '42501'; end if;
    insert into public.methus_exam_attempts (id, exam_id, student_id)
    values (p_attempt_id, p_exam_id, p_actor_id)
    on conflict (exam_id, student_id) do nothing;
    select * into attempt from public.methus_exam_attempts
    where exam_id = p_exam_id and student_id = p_actor_id;
    return attempt;
end;
$$;

create function public.methus_exam_submit_objective(p_actor_id uuid, p_attempt_id uuid, p_answers jsonb)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    scoring jsonb;
    result jsonb;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if attempt.status <> 'draft' then
        if (select jsonb_object_agg(key, value->'selected') from jsonb_each(attempt.objective_result->'items'))
            = p_answers then return attempt; end if;
        raise exception 'Objective answers are locked' using errcode = '22023';
    end if;
    if jsonb_typeof(p_answers) is distinct from 'object' then
        raise exception 'Objective answers must be an object' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_object_keys(p_answers)) <> 10 or exists (
        select 1 from public.methus_exam_items i
        where i.exam_id = attempt.exam_id and i.submission_type <> 'written' and (
            not (p_answers ? i.id::text) or (
                p_answers->i.id::text <> 'null'::jsonb and (
                    jsonb_typeof(p_answers->i.id::text) is distinct from 'string' or not exists (
                        select 1 from jsonb_array_elements(i.options) o(value)
                        where o.value->>'label' = p_answers->>i.id::text
                    )
                )
            )
        )
    ) then raise exception 'Supply exactly 10 objective answer slots with valid choices or null' using errcode = '22023'; end if;
    select e.scoring into scoring from public.methus_exam_sessions e where e.id = attempt.exam_id;
    select jsonb_build_object(
        'points_earned', round(
            count(*) filter (where i.submission_type = 'multiple_choice' and k.answer = p_answers->>i.id::text)
                * (scoring->>'multiple_choice')::numeric / 5
            + count(*) filter (where i.submission_type = 'true_false' and k.answer = p_answers->>i.id::text)
                * (scoring->>'true_false')::numeric / 5, 3
        ),
        'points_possible', (scoring->>'multiple_choice')::numeric + (scoring->>'true_false')::numeric,
        'items', jsonb_object_agg(i.id::text, jsonb_build_object(
            'selected', p_answers->i.id::text, 'correct', k.answer = p_answers->>i.id::text
        ))
    ) into result
    from public.methus_exam_items i join methus_private.exam_item_keys k
        on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = attempt.exam_id and i.submission_type <> 'written';
    update public.methus_exam_attempts set objective_result = result,
        status = 'objective_submitted', updated_at = now()
    where id = attempt.id returning * into attempt;
    return attempt;
end;
$$;

create function public.methus_exam_get_grading_context(p_actor_id uuid, p_attempt_id uuid)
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
            'selected', attempt.objective_result->'items'->i.id::text->'selected',
            'correct', attempt.objective_result->'items'->i.id::text->'correct',
            'solution', k.reference->'solution', 'rubric', k.reference->'rubric',
            'viva', k.reference->'viva'->(case
                when attempt.objective_result->'items'->i.id::text->>'correct' = 'true'
                then 'correct' else 'incorrect' end)
        )) into grading_context
        from public.methus_exam_items i join methus_private.exam_item_keys k
            on k.exam_id = i.exam_id and k.question_id = i.id
        where i.exam_id = attempt.exam_id and i.submission_type <> 'written';
    elsif attempt.status = 'written_submitted' then
        select (scoring->>'written')::numeric into written_total
        from public.methus_exam_sessions where id = attempt.exam_id;
        select jsonb_object_agg(i.id::text, jsonb_build_object(
            'answer_text', attempt.written_answers->i.id::text, 'reference', k.reference,
            'max_score', case when i.position = 11 then written_total - 2 * trunc(written_total / 3, 2)
                else trunc(written_total / 3, 2) end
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

create function public.methus_exam_record_viva(p_actor_id uuid, p_attempt_id uuid, p_results jsonb)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    entry record;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if attempt.status <> 'objective_submitted' then
        if attempt.viva_result = p_results then return attempt; end if;
        raise exception 'Exam is not awaiting viva results' using errcode = '22023';
    end if;
    if jsonb_typeof(p_results) is distinct from 'object' then
        raise exception 'Viva results must be an object' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_object_keys(p_results)) <> 10 then
        raise exception 'Viva results require 10 objective items' using errcode = '22023';
    end if;
    for entry in select * from jsonb_each(p_results) loop
        if not (attempt.objective_result->'items' ? entry.key)
            or jsonb_typeof(entry.value) is distinct from 'object'
            or (entry.value - 'verdict' - 'rubric_score' - 'feedback' - 'first_error_step'
                - 'student_response') is distinct from '{}'::jsonb
            or (entry.value->>'verdict' in ('pass', 'partial', 'fail', 'unverified')) is not true
            or jsonb_typeof(entry.value->'feedback') is distinct from 'string'
            or (entry.value ? 'student_response' and jsonb_typeof(entry.value->'student_response') is distinct from 'string')
        then raise exception 'Invalid viva result' using errcode = '22023'; end if;
        if entry.value->>'verdict' = 'unverified' then
            if entry.value->'rubric_score' is distinct from 'null'::jsonb then
                raise exception 'Unverified viva has a null score' using errcode = '22023';
            end if;
        elsif jsonb_typeof(entry.value->'rubric_score') is distinct from 'number' then
            raise exception 'Verified viva needs a numeric score' using errcode = '22023';
        elsif (entry.value->>'rubric_score')::numeric not between 0 and 1 then
            raise exception 'Viva score must be between zero and one' using errcode = '22023';
        end if;
        if entry.value->'first_error_step' is not null and entry.value->'first_error_step' <> 'null'::jsonb then
            if jsonb_typeof(entry.value->'first_error_step') is distinct from 'number'
                or coalesce(entry.value->>'first_error_step', '') !~ '^[1-9][0-9]*$'
                or entry.value->>'verdict' = 'unverified'
                or attempt.objective_result->'items'->entry.key->>'correct' = 'true' then
                raise exception 'First error step requires assessed evidence on a missed objective question' using errcode = '22023';
            end if;
        end if;
    end loop;
    update public.methus_exam_attempts set viva_result = p_results,
        status = 'viva_completed', updated_at = now()
    where id = attempt.id returning * into attempt;
    return attempt;
end;
$$;

create function public.methus_exam_submit_written(p_actor_id uuid, p_attempt_id uuid, p_answers jsonb)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
begin
    attempt := methus_private.exam_attempt_lock(p_actor_id, p_attempt_id);
    if attempt.status <> 'viva_completed' then
        if attempt.written_answers = p_answers then return attempt; end if;
        raise exception 'Written answers require completed viva and can be submitted only once' using errcode = '22023';
    end if;
    if jsonb_typeof(p_answers) is distinct from 'object' then
        raise exception 'Written answers must be an object' using errcode = '22023';
    end if;
    if (select count(*) from jsonb_object_keys(p_answers)) <> 3 or exists (
        select 1 from public.methus_exam_items i
        where i.exam_id = attempt.exam_id and i.submission_type = 'written' and (
            jsonb_typeof(p_answers->i.id::text) is distinct from 'string' or
            length(trim(p_answers->>i.id::text)) not between 1 and 12000
        )
    ) then raise exception 'Write an answer for each of the 3 written items' using errcode = '22023'; end if;
    update public.methus_exam_attempts set written_answers = p_answers,
        status = 'written_submitted', updated_at = now()
    where id = attempt.id returning * into attempt;
    return attempt;
end;
$$;

create function public.methus_exam_record_written(p_actor_id uuid, p_attempt_id uuid, p_assessments jsonb)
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
        select case when position = 11 then written_total - 2 * trunc(written_total / 3, 2)
            else trunc(written_total / 3, 2) end
        into written_item_max from public.methus_exam_items
        where exam_id = attempt.exam_id and id::text = entry.key;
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

create function public.methus_exam_finalize(p_actor_id uuid, p_attempt_id uuid, p_score numeric, p_feedback text)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
begin
    select a.* into attempt
    from public.methus_exam_attempts a
    join public.methus_exam_sessions e on e.id = a.exam_id
    join public.profiles p on p.id = e.lecturer_id
    where a.id = p_attempt_id and p.id = p_actor_id and p.role = 'lecturer'
    for update of a;
    if not found then raise exception 'Exam attempt is not available to this lecturer' using errcode = '42501'; end if;
    if attempt.status = 'scored' and attempt.final_score = p_score
        and attempt.final_feedback is not distinct from p_feedback then return attempt; end if;
    if attempt.status <> 'written_submitted' or attempt.written_assessment is null
        or p_score is null or p_score not between 0 and 10 or scale(p_score) > 2
        or coalesce(length(p_feedback), 0) > 5000
    then raise exception 'A ready assessment and a final score from zero to ten are required' using errcode = '22023'; end if;
    update public.methus_exam_attempts
    set final_score = p_score, final_feedback = p_feedback, status = 'scored', updated_at = now()
    where id = attempt.id returning * into attempt;
    return attempt;
end;
$$;

revoke execute on function methus_private.exam_valid_scoring(jsonb),
    methus_private.exam_valid_options(text, jsonb), methus_private.exam_attempt_lock(uuid, uuid),
    public.methus_exam_create(uuid, uuid, uuid, text, text, jsonb),
    public.methus_exam_configure(uuid, uuid, jsonb, boolean), public.methus_exam_enroll(uuid, uuid, uuid),
    public.methus_exam_start(uuid, uuid, uuid), public.methus_exam_submit_objective(uuid, uuid, jsonb),
    public.methus_exam_get_grading_context(uuid, uuid), public.methus_exam_record_viva(uuid, uuid, jsonb),
    public.methus_exam_submit_written(uuid, uuid, jsonb), public.methus_exam_record_written(uuid, uuid, jsonb),
    public.methus_exam_finalize(uuid, uuid, numeric, text)
from public, anon, authenticated;

grant execute on function methus_private.exam_valid_scoring(jsonb),
    methus_private.exam_valid_options(text, jsonb), methus_private.exam_attempt_lock(uuid, uuid),
    public.methus_exam_create(uuid, uuid, uuid, text, text, jsonb),
    public.methus_exam_configure(uuid, uuid, jsonb, boolean), public.methus_exam_enroll(uuid, uuid, uuid),
    public.methus_exam_start(uuid, uuid, uuid), public.methus_exam_submit_objective(uuid, uuid, jsonb),
    public.methus_exam_get_grading_context(uuid, uuid), public.methus_exam_record_viva(uuid, uuid, jsonb),
    public.methus_exam_submit_written(uuid, uuid, jsonb), public.methus_exam_record_written(uuid, uuid, jsonb),
    public.methus_exam_finalize(uuid, uuid, numeric, text)
to service_role;
