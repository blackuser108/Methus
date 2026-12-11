alter table public.methus_exam_sessions
    add column visibility text not null default 'assigned',
    add column class_id uuid references public.classes(id),
    add constraint methus_exam_visibility_scope_check check (
        (visibility in ('assigned', 'shared') and class_id is null)
        or (visibility = 'class' and class_id is not null)
    );

create index methus_exam_sessions_class_idx on public.methus_exam_sessions (class_id)
    where class_id is not null;

alter policy methus_exam_session_read_scope on public.methus_exam_sessions
    using (
        lecturer_id = (select auth.uid()) or (
            status = 'published' and (
                (visibility = 'shared' and exists (
                    select 1 from public.profiles p where p.id = (select auth.uid())
                ))
                or (visibility = 'class' and exists (
                    select 1 from public.class_students c
                    where c.class_id = methus_exam_sessions.class_id
                        and c.student_id = (select auth.uid()) and c.status = 'active'
                ))
                or (visibility = 'assigned' and exists (
                    select 1 from public.methus_exam_enrollments e
                    where e.exam_id = methus_exam_sessions.id and e.student_id = (select auth.uid())
                ))
            )
        )
    );

alter policy methus_exam_attempt_read_scope on public.methus_exam_attempts
    using (
        exists (
            select 1 from public.methus_exam_sessions e
            where e.id = methus_exam_attempts.exam_id and (
                student_id = (select auth.uid())
                or (e.lecturer_id = (select auth.uid()) and methus_exam_attempts.status in ('written_submitted', 'scored'))
            )
        )
    );

create function methus_private.exam_require_owned_class(p_actor_id uuid, p_class_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
    perform 1 from public.classes c
    join public.profiles p on p.id = c.lecturer_id
    where c.id = p_class_id and c.lecturer_id = p_actor_id and p.role = 'lecturer'
    for share of c;
    if not found then raise exception 'Class is not available to this lecturer' using errcode = '42501'; end if;
end;
$$;

create function methus_private.exam_require_active_member(p_class_id uuid, p_student_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
    perform 1 from public.class_students c
    where c.class_id = p_class_id and c.student_id = p_student_id and c.status = 'active'
    for share of c;
    if not found then raise exception 'Class is not available to this student' using errcode = '42501'; end if;
end;
$$;

-- Attempt updates may use the server role, so keep the membership guard at the transaction boundary.
create or replace function methus_private.exam_attempt_lock(p_actor_id uuid, p_attempt_id uuid)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    attempt public.methus_exam_attempts;
    class_scope uuid;
begin
    select * into attempt from public.methus_exam_attempts
    where id = p_attempt_id and student_id = p_actor_id for update;
    if not found then raise exception 'Exam attempt is not available to this student' using errcode = '42501'; end if;
    select class_id into class_scope from public.methus_exam_sessions where id = attempt.exam_id;
    if class_scope is not null then
        perform methus_private.exam_require_active_member(class_scope, p_actor_id);
    end if;
    return attempt;
end;
$$;

create or replace function public.methus_exam_start(p_actor_id uuid, p_exam_id uuid, p_attempt_id uuid)
returns public.methus_exam_attempts
language plpgsql security invoker set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
    attempt public.methus_exam_attempts;
begin
    select * into exam from public.methus_exam_sessions
    where id = p_exam_id and status = 'published'
        and exists (select 1 from public.profiles where id = p_actor_id and role = 'student')
    for share;
    if not found then raise exception 'Published exam is not available to this student' using errcode = '42501'; end if;
    if exam.visibility = 'class' then
        perform methus_private.exam_require_active_member(exam.class_id, p_actor_id);
    end if;
    if exam.visibility = 'assigned' then
        if not exists (
            select 1 from public.methus_exam_enrollments where exam_id = p_exam_id and student_id = p_actor_id
        ) then raise exception 'Published exam is not assigned to this student' using errcode = '42501'; end if;
    else
        insert into public.methus_exam_enrollments (exam_id, student_id)
        values (p_exam_id, p_actor_id) on conflict (exam_id, student_id) do nothing;
    end if;
    insert into public.methus_exam_attempts (id, exam_id, student_id)
    values (p_attempt_id, p_exam_id, p_actor_id)
    on conflict (exam_id, student_id) do nothing;
    select * into strict attempt from public.methus_exam_attempts
    where exam_id = p_exam_id and student_id = p_actor_id;
    return attempt;
end;
$$;

create or replace function public.methus_exam_enroll(p_actor_id uuid, p_exam_id uuid, p_student_id uuid)
returns public.methus_exam_enrollments
language plpgsql security invoker set search_path = ''
as $$
declare
    exam public.methus_exam_sessions;
    enrollment public.methus_exam_enrollments;
begin
    select e.* into exam from public.methus_exam_sessions e join public.profiles p on e.lecturer_id = p.id
    where e.id = p_exam_id and p.id = p_actor_id and p.role = 'lecturer' for share of e;
    if not found then raise exception 'Exam is not available to this lecturer' using errcode = '42501'; end if;
    if not exists (select 1 from public.profiles where id = p_student_id and role = 'student') then
        raise exception 'Student role required for enrollment' using errcode = '22023';
    end if;
    if exam.visibility = 'class' then
        perform methus_private.exam_require_owned_class(p_actor_id, exam.class_id);
        perform methus_private.exam_require_active_member(exam.class_id, p_student_id);
    end if;
    insert into public.methus_exam_enrollments (exam_id, student_id)
    values (p_exam_id, p_student_id) on conflict (exam_id, student_id) do nothing;
    select * into strict enrollment from public.methus_exam_enrollments
    where exam_id = p_exam_id and student_id = p_student_id;
    return enrollment;
end;
$$;

-- Match the current A05 history payload and constrain a learner's class history to active membership.
create or replace function public.methus_exam_viva_read(p_actor_id uuid, p_attempt_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = ''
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
            or (e.lecturer_id = p_actor_id and a.status in ('written_submitted', 'scored'))
        )
    ) then raise exception 'Viva is outside the actor scope' using errcode = '42501'; end if;
    return (
        select jsonb_build_object('turns', v.turns, 'pending', v.pending, 'selectedItems', v.selected_items)
        from methus_private.exam_viva_progress v where v.attempt_id = p_attempt_id
    );
end;
$$;

create function public.methus_exam_create_scoped(
    p_actor_id uuid, p_exam_id uuid, p_source_exam_id uuid, p_code text, p_title text, p_scoring jsonb, p_class_id uuid
)
returns public.methus_exam_sessions
language plpgsql security invoker set search_path = ''
as $$
declare
    source_exam public.methus_exam_sessions;
    exam public.methus_exam_sessions;
begin
    perform methus_private.exam_require_owned_class(p_actor_id, p_class_id);
    select * into source_exam from public.methus_exam_sessions
    where id = p_source_exam_id and status = 'published'
        and (visibility = 'shared' or lecturer_id = p_actor_id)
    for share;
    if not found then raise exception 'Published source exam is not available to this lecturer' using errcode = '42501'; end if;
    if not methus_private.exam_valid_scoring(p_scoring)
        or coalesce(length(trim(p_code)), 0) not between 1 and 80
        or coalesce(length(trim(p_title)), 0) not between 1 and 200
    then raise exception 'Invalid exam code, title or section scores' using errcode = '22023'; end if;

    insert into public.methus_exam_sessions (id, code, lecturer_id, source_exam_id, subject, topic,
        title, scoring, visibility, class_id)
    values (p_exam_id, trim(p_code), p_actor_id, p_source_exam_id, source_exam.subject, source_exam.topic,
        trim(p_title), p_scoring, 'class', p_class_id)
    on conflict (id) do nothing returning * into exam;
    if not found then
        select * into exam from public.methus_exam_sessions where id = p_exam_id and lecturer_id = p_actor_id;
        if not found or exam.code is distinct from trim(p_code) or exam.title is distinct from trim(p_title)
            or exam.source_exam_id is distinct from p_source_exam_id or exam.class_id is distinct from p_class_id
        then raise exception 'Exam identifier already in use' using errcode = '23505'; end if;
        return exam;
    end if;

    insert into public.methus_exam_items (exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options)
    select p_exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options
    from public.methus_exam_items where exam_id = p_source_exam_id;
    insert into methus_private.exam_item_keys (exam_id, question_id, answer, reference)
    select p_exam_id, question_id, answer, reference
    from methus_private.exam_item_keys where exam_id = p_source_exam_id;
    return exam;
end;
$$;

create function methus_private.exam_valid_import_rubric(p_rubric jsonb)
returns boolean
language plpgsql immutable security invoker set search_path = ''
as $$
begin
    if jsonb_typeof(p_rubric) is distinct from 'array' then return false; end if;
    return jsonb_array_length(p_rubric) between 1 and 20 and not exists (
        select 1 from jsonb_array_elements(p_rubric) r(value)
        where jsonb_typeof(r.value) is distinct from 'object'
            or jsonb_typeof(r.value->'criterion_id') is distinct from 'string'
            or length(trim(r.value->>'criterion_id')) not between 1 and 32
            or jsonb_typeof(r.value->'description') is distinct from 'string'
            or length(trim(r.value->>'description')) not between 1 and 500
            or case when jsonb_typeof(r.value->'max_score') = 'number'
                then (r.value->>'max_score')::numeric not between 0 and 1 else true end
    ) and (
        select count(distinct r.value->>'criterion_id') from jsonb_array_elements(p_rubric) r(value)
    ) = jsonb_array_length(p_rubric);
end;
$$;

create function public.methus_exam_import_scoped(
    p_actor_id uuid, p_exam_id uuid, p_code text, p_title text, p_subject text, p_scoring jsonb,
    p_class_id uuid, p_items jsonb
)
returns public.methus_exam_sessions
language plpgsql security invoker set search_path = ''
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
    item_id uuid;
begin
    perform methus_private.exam_require_owned_class(p_actor_id, p_class_id);
    if not methus_private.exam_valid_scoring(p_scoring)
        or (p_subject in ('calculus_1', 'linear_algebra')) is not true
        or coalesce(length(trim(p_code)), 0) not between 1 and 80
        or coalesce(length(trim(p_title)), 0) not between 1 and 200
        or jsonb_typeof(p_items) is distinct from 'array'
        or octet_length(p_items::text) > 262144
    then raise exception 'Invalid exam information or question file' using errcode = '22023'; end if;
    if jsonb_array_length(p_items) <> 13 then
        raise exception 'Import requires thirteen questions: five multiple choice, five true/false, three written' using errcode = '22023';
    end if;

    insert into public.methus_exam_sessions (id, code, lecturer_id, subject, topic, title, scoring, visibility, class_id)
    values (p_exam_id, trim(p_code), p_actor_id, p_subject, trim(p_title), trim(p_title), p_scoring, 'class', p_class_id)
    on conflict (id) do nothing returning * into exam;
    created := found;
    if not created then
        select * into exam from public.methus_exam_sessions where id = p_exam_id and lecturer_id = p_actor_id;
        if not found or exam.code is distinct from trim(p_code) or exam.title is distinct from trim(p_title)
            or exam.subject is distinct from p_subject or exam.source_exam_id is not null
            or exam.class_id is distinct from p_class_id
        then raise exception 'Exam identifier already in use' using errcode = '23505'; end if;
    end if;

    for entry in select * from jsonb_array_elements(p_items) with ordinality loop
        item := entry.value;
        item_type := case when entry.ordinality <= 5 then 'multiple_choice'
            when entry.ordinality <= 10 then 'true_false' else 'written' end;
        item_options := nullif(item->'options', 'null'::jsonb);
        item_reference := item->'reference';
        item_answer := item->>'answer';
        if jsonb_typeof(item) is distinct from 'object'
            or jsonb_typeof(item->'problem_text') is distinct from 'string'
            or length(trim(item->>'problem_text')) not between 1 and 4000
            or coalesce(jsonb_typeof(item->'problem_latex'), 'null') not in ('string', 'null')
            or coalesce(length(item->>'problem_latex'), 0) > 4000
            or coalesce(jsonb_typeof(item->'answer'), 'null') not in ('string', 'null')
            or jsonb_typeof(item_reference) is distinct from 'object'
            or jsonb_typeof(item_reference->'solution') is distinct from 'string'
            or not methus_private.exam_valid_options(item_type, item_options)
            or not methus_private.exam_valid_snapshot_key(item_type, item_options, item_answer, item_reference)
            or (item_type = 'written' and not methus_private.exam_valid_import_rubric(item_reference->'rubric'))
            or (coalesce(jsonb_typeof(item_options), '') = 'array' and exists (
                select 1 from unnest(array['correct', 'incorrect']) b(name)
                where not methus_private.exam_valid_import_rubric(item_reference->'viva'->b.name->'rubric')
                    or coalesce(length(trim(item_reference->'viva'->b.name->>'prompt_text')), 0) not between 1 and 4000
                    or coalesce(jsonb_typeof(item_reference->'viva'->b.name->'question_id'), 'string') <> 'string'
                    or coalesce(length(item_reference->'viva'->b.name->>'question_id'), 1) not between 1 and 64
            ))
            or (coalesce(jsonb_typeof(item_options), '') = 'object' and exists (
                select 1 from unnest(array['A','B','C','D','E']) part(label)
                cross join unnest(array['correct', 'incorrect']) b(name)
                where not methus_private.exam_valid_import_rubric(item_reference->'viva_parts'->part.label->'viva'->b.name->'rubric')
                    or length(item_reference->'viva_parts'->part.label->'viva'->b.name->>'prompt_text') > 4000
                    or coalesce(jsonb_typeof(item_reference->'viva_parts'->part.label->'viva'->b.name->'question_id'), 'string') <> 'string'
                    or coalesce(length(item_reference->'viva_parts'->part.label->'viva'->b.name->>'question_id'), 1) not between 1 and 64
            ))
        then raise exception 'Invalid question or answer reference at position %', entry.ordinality using errcode = '22023'; end if;

        if created then
            item_id := gen_random_uuid();
            insert into public.methus_exam_items (exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options)
            values (p_exam_id, item_id, 'Q' || lpad(entry.ordinality::text, 2, '0'), entry.ordinality,
                item_type, 'Câu ' || entry.ordinality::text, trim(item->>'problem_text'), item->>'problem_latex', item_options);
            insert into methus_private.exam_item_keys (exam_id, question_id, answer, reference)
            values (p_exam_id, item_id, item_answer, item_reference);
        elsif not exists (
            select 1 from public.methus_exam_items i
            join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
            where i.exam_id = p_exam_id and i.position = entry.ordinality
                and i.problem_text = trim(item->>'problem_text')
                and i.problem_latex is not distinct from (item->>'problem_latex')
                and i.options is not distinct from item_options
                and k.answer is not distinct from item_answer and k.reference = item_reference
        ) then raise exception 'Question file differs from the existing exam' using errcode = '23505'; end if;
    end loop;
    return exam;
end;
$$;

revoke all on function methus_private.exam_require_owned_class(uuid, uuid),
    methus_private.exam_require_active_member(uuid, uuid), methus_private.exam_valid_import_rubric(jsonb),
    public.methus_exam_create_scoped(uuid, uuid, uuid, text, text, jsonb, uuid),
    public.methus_exam_import_scoped(uuid, uuid, text, text, text, jsonb, uuid, jsonb)
    from public, anon, authenticated;
grant execute on function methus_private.exam_require_owned_class(uuid, uuid),
    methus_private.exam_require_active_member(uuid, uuid), methus_private.exam_valid_import_rubric(jsonb),
    public.methus_exam_create_scoped(uuid, uuid, uuid, text, text, jsonb, uuid),
    public.methus_exam_import_scoped(uuid, uuid, text, text, text, jsonb, uuid, jsonb)
    to service_role;
