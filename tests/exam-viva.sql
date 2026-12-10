begin;

create temporary table viva_fixture on commit drop as
select (select id from public.methus_exam_sessions where status = 'published' order by code limit 1) as source_id,
    (select id from public.profiles where role = 'student' order by id limit 1) as student_id;
grant select on viva_fixture to service_role;
set local role service_role;

do $test$
declare
    actor uuid := (select student_id from viva_fixture);
    source public.methus_exam_sessions;
    lecturer uuid;
    exam uuid := gen_random_uuid();
    attempt_id uuid := gen_random_uuid();
    revision integer := 0;
    item record;
    tier integer;
    step jsonb;
    pending jsonb;
    state jsonb;
    objective jsonb;
    summary jsonb;
    written jsonb;
    assessments jsonb;
begin
    if has_function_privilege('anon', 'public.methus_exam_viva_read(uuid,uuid)', 'execute')
        or has_function_privilege('authenticated', 'public.methus_exam_viva_read(uuid,uuid)', 'execute')
        or has_function_privilege('authenticated', 'public.methus_exam_viva_advance(uuid,uuid,integer,jsonb,jsonb,jsonb)', 'execute')
        or has_table_privilege('authenticated', 'methus_private.exam_viva_progress', 'select')
    then raise exception 'Private viva has public access'; end if;

    select * into strict source from public.methus_exam_sessions where id = (select source_id from viva_fixture);
    lecturer := source.lecturer_id;
    perform public.methus_exam_create(lecturer, exam, source.id, 'VIVA-' || exam::text, 'Viva smoke test', source.scoring);
    perform public.methus_exam_configure(lecturer, exam, source.scoring, true);
    perform public.methus_exam_enroll(lecturer, exam, actor);
    perform public.methus_exam_start(actor, exam, attempt_id);
    select jsonb_object_agg(i.id, k.answer) into objective from public.methus_exam_items i
    join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = exam and i.submission_type <> 'written';
    perform public.methus_exam_submit_objective(actor, attempt_id, objective);

    if public.methus_exam_viva_read(actor, attempt_id) is not null then
        raise exception 'A new attempt already has progress';
    end if;
    begin
        perform public.methus_exam_viva_read(lecturer, attempt_id);
        raise exception 'Lecturer can read unfinished viva';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_viva_read(gen_random_uuid(), attempt_id);
        raise exception 'Unrelated actor can read viva';
    exception when insufficient_privilege then null;
    end;

    select jsonb_object_agg(i.id, jsonb_build_object('verdict', 'pass', 'rubric_score', 0.8,
        'feedback', 'Smoke test', 'student_response', 'Synthetic reasoning'))
    into summary from public.methus_exam_items i where i.exam_id = exam and i.submission_type <> 'written';
    for item in select id, position from public.methus_exam_items
        where exam_id = exam and submission_type <> 'written' order by position
    loop
        for tier in 1 .. (case when item.position = 1 then 3 else 2 end) loop
            step := jsonb_build_object('itemId', item.id, 'tier', tier, 'questionId', 'fixture-' || tier,
                'prompt', 'Synthetic prompt', 'answer', 'Synthetic answer', 'score', 0.8, 'verdict', 'pass',
                'feedback', 'Synthetic feedback', 'grader', 'test-only');
            pending := case when tier = 1 or (tier = 2 and item.position = 1) then
                jsonb_build_object('itemId', item.id, 'tier', tier + 1,
                    'variant', jsonb_build_object('expectedAnswer', 'private-reference')) else null end;
            if revision = 0 then
                begin
                    perform public.methus_exam_viva_advance(actor, attempt_id, revision, step, null, summary);
                    raise exception 'Finished without completing tiers';
                exception when invalid_parameter_value then null;
                end;
            end if;
            revision := public.methus_exam_viva_advance(actor, attempt_id, revision, step, pending,
                case when item.position = 10 and tier = 2 then summary else null end);
            state := public.methus_exam_viva_read(actor, attempt_id);
            if jsonb_array_length(state->'turns') is distinct from revision
                or state->'turns'->-1->>'savedAt' is null
                or state->'turns'->-1 ? 'expectedAnswer'
                or state->'pending' is distinct from coalesce(pending, 'null'::jsonb)
            then raise exception 'Saved turn or resumption state is wrong'; end if;
            if revision = 1 then
                begin
                    perform public.methus_exam_viva_advance(actor, attempt_id, 0, step, pending, null);
                    raise exception 'Replay appended a duplicate';
                exception when invalid_parameter_value then null;
                end;
                begin
                    perform public.methus_exam_viva_advance(gen_random_uuid(), attempt_id, revision, step, pending, null);
                    raise exception 'Unrelated actor can write viva';
                exception when insufficient_privilege then null;
                end;
                begin
                    perform public.methus_exam_submit_written(actor, attempt_id, '{}'::jsonb);
                    raise exception 'Written step is open while viva is active';
                exception when invalid_parameter_value then null;
                end;
            end if;
        end loop;
    end loop;
    if revision <> 21 or (select status from public.methus_exam_attempts where id = attempt_id) <> 'viva_completed' then
        raise exception 'Viva did not complete atomically after 21 turns';
    end if;

    select jsonb_object_agg(id, 'Synthetic written answer'::text),
        jsonb_object_agg(id, jsonb_build_object('status', 'assessed', 'score', 0, 'feedback', 'Test'))
    into written, assessments from public.methus_exam_items where exam_id = exam and submission_type = 'written';
    perform public.methus_exam_submit_written(actor, attempt_id, written);
    perform public.methus_exam_record_written(actor, attempt_id, assessments);
    if jsonb_array_length(public.methus_exam_viva_read(lecturer, attempt_id)->'turns') is distinct from revision then
        raise exception 'Lecturer cannot read the submitted history';
    end if;
    perform public.methus_exam_finalize(lecturer, attempt_id, 8.25, 'Test only');
    if (select final_score from public.methus_exam_attempts where id = attempt_id) is distinct from 8.25 then
        raise exception 'Lecturer final score did not persist';
    end if;
end;
$test$;

select 'passed' as viva_database_smoke, 21 as saved_turns, true as rollback;
rollback;
