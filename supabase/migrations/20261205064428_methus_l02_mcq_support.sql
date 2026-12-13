alter table public.practice_questions
    add column collection_code text,
    add column options jsonb;

update public.practice_questions
set submission_type = 'written', collection_code = 'GT1-C1-DEMO'
where code = 'GT1-C1-DEMO-01' and submission_type is null;

update public.practice_questions
set collection_code = 'GT1-C3-LIM2'
where code in ('GT1-C3-LIM2-3A', 'GT1-C3-LIM2-3B', 'GT1-C3-LIM2-3C', 'GT1-C3-LIM2-3D', 'GT1-C3-LIM2-3E');

alter table public.practice_questions
    alter column submission_type set default 'written',
    alter column submission_type set not null,
    add constraint practice_questions_id_submission_type_key unique (id, submission_type),
    add constraint practice_questions_options_match_type check (
        (submission_type = 'written' and options is null) or (
            submission_type = 'multiple_choice' and options is not null
            and options = jsonb_build_array(
                jsonb_build_object('label', 'A', 'text', options #>> '{0,text}'),
                jsonb_build_object('label', 'B', 'text', options #>> '{1,text}'),
                jsonb_build_object('label', 'C', 'text', options #>> '{2,text}'),
                jsonb_build_object('label', 'D', 'text', options #>> '{3,text}')
            )
            and nullif(btrim(options #>> '{0,text}'), '') is not null
            and nullif(btrim(options #>> '{1,text}'), '') is not null
            and nullif(btrim(options #>> '{2,text}'), '') is not null
            and nullif(btrim(options #>> '{3,text}'), '') is not null
        )
    );

create index practice_questions_published_collection_idx
    on public.practice_questions (collection_code, code) where published;

alter table public.practice_attempts
    add column submission_type text not null default 'written',
    add column selected_option text check (selected_option in ('A', 'B', 'C', 'D')),
    drop constraint practice_attempts_question_id_fkey,
    add constraint practice_attempts_question_id_fkey
        foreign key (question_id, submission_type) references public.practice_questions (id, submission_type),
    drop constraint practice_attempt_state,
    add constraint practice_attempt_state check (
        ((status = 'completed') = (result is not null))
        and ((status = 'completed') = (completed_at is not null))
        and (
            (submission_type = 'written' and selected_option is null
             and ((status <> 'draft') = (image_path is not null))
             and ((status <> 'draft') = (confirmed_steps is not null)))
            or
            (submission_type = 'multiple_choice' and image_path is null and confirmed_steps is null
             and ((status <> 'draft') = (selected_option is not null)))
        )
    );

grant insert (submission_type) on public.practice_attempts to authenticated;

alter policy methus_practice_images_insert_own on storage.objects with check (
    bucket_id = 'methus-practice-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
        select 1 from public.practice_attempts as a
        where a.student_id = (select auth.uid()) and a.status = 'draft' and a.submission_type = 'written'
          and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
    )
);

alter policy methus_practice_images_replace_draft on storage.objects using (
    bucket_id = 'methus-practice-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
        select 1 from public.practice_attempts as a
        where a.student_id = (select auth.uid()) and a.status = 'draft' and a.submission_type = 'written'
          and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
    )
) with check (
    bucket_id = 'methus-practice-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
        select 1 from public.practice_attempts as a
        where a.student_id = (select auth.uid()) and a.status = 'draft' and a.submission_type = 'written'
          and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
    )
);

create function public.methus_confirm_mcq_choice(p_student_id uuid, p_attempt_id uuid, p_option text)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
declare
    attempt public.practice_attempts%rowtype;
    choice text := upper(btrim(p_option));
begin
    if choice is null or choice not in ('A', 'B', 'C', 'D') then
        raise exception using errcode = '22023', message = 'Choose A, B, C or D';
    end if;

    select * into attempt from public.practice_attempts
    where id = p_attempt_id and student_id = p_student_id and submission_type = 'multiple_choice'
    for update;
    if not found then
        raise exception using errcode = 'P0002', message = 'Attempt not found';
    end if;

    if attempt.status = 'draft' then
        update public.practice_attempts set status = 'confirmed', selected_option = choice
        where id = attempt.id returning * into attempt;
    elsif attempt.selected_option is distinct from choice then
        raise exception using errcode = '22023', message = 'The choice is already confirmed';
    end if;

    return jsonb_build_object('id', attempt.id, 'status', attempt.status, 'selected_option', attempt.selected_option);
end;
$$;

create function public.methus_finish_mcq_attempt(
    p_student_id uuid, p_attempt_id uuid, p_viva_verdict text default null, p_viva_rubric_score numeric default null
)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
declare
    attempt public.practice_attempts%rowtype;
    correct_option text;
begin
    if p_viva_verdict is not null and p_viva_verdict not in ('pass', 'partial', 'fail', 'unverifiable') then
        raise exception using errcode = '22023', message = 'Invalid viva verdict';
    end if;
    if p_viva_rubric_score is not null and (p_viva_verdict is null or p_viva_rubric_score not between 0 and 1) then
        raise exception using errcode = '22023', message = 'Invalid viva rubric score';
    end if;

    select * into attempt from public.practice_attempts
    where id = p_attempt_id and student_id = p_student_id and submission_type = 'multiple_choice'
    for update;
    if not found then
        raise exception using errcode = 'P0002', message = 'Attempt not found';
    end if;
    if attempt.status = 'draft' then
        raise exception using errcode = '22023', message = 'Confirm the choice before finishing';
    elsif attempt.status = 'completed' then
        return attempt.result;
    end if;

    select reference ->> 'mcq_answer' into correct_option
    from methus_private.practice_references where question_id = attempt.question_id;
    if correct_option is null or correct_option not in ('A', 'B', 'C', 'D') then
        raise exception using errcode = '22023', message = 'Question answer is unavailable';
    end if;

    update public.practice_attempts
    set status = 'completed', completed_at = now(),
        result = jsonb_build_object(
            'source', 'methus_mcq',
            'selected_option', attempt.selected_option,
            'choice_is_correct', attempt.selected_option = correct_option,
            'viva', jsonb_build_object('verdict', coalesce(p_viva_verdict, 'not_run'), 'rubric_score', p_viva_rubric_score)
        )
    where id = attempt.id returning * into attempt;
    return attempt.result;
end;
$$;

revoke all on function public.methus_confirm_mcq_choice(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.methus_finish_mcq_attempt(uuid, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.methus_confirm_mcq_choice(uuid, uuid, text) to service_role;
grant execute on function public.methus_finish_mcq_attempt(uuid, uuid, text, numeric) to service_role;
