begin;
create temporary table q03_fixture on commit drop as
select (select student_id from public.methus_exam_enrollments
        where exam_id = (select id from public.methus_exam_sessions where code = 'GT1-C3-LIM2-EXAM-DEMO')
        order by student_id limit 1) as student_id,
    gen_random_uuid() as outsider_id;
grant select on q03_fixture to authenticated, service_role;
set local role service_role;

do $test$
declare
    student uuid := (select student_id from q03_fixture);
    source public.methus_exam_sessions;
    scenario text;
    fixture_exam uuid;
    fixture_attempt uuid;
    marked public.methus_exam_attempts;
    selections jsonb;
    changed jsonb;
    published_keys jsonb;
    group_id text;
    context jsonb;
    groups integer;
    written jsonb;
    caps jsonb;
begin
    if has_table_privilege('authenticated', 'methus_private.exam_item_keys', 'select')
        or has_table_privilege('authenticated', 'methus_private.q03_bank_keys', 'select')
        or has_function_privilege('authenticated', 'public.methus_exam_submit_objective(uuid,uuid,jsonb)', 'execute')
        or has_function_privilege('authenticated', 'public.methus_exam_get_grading_context(uuid,uuid)', 'execute')
        or has_function_privilege('anon', 'public.methus_exam_get_grading_context(uuid,uuid)', 'execute')
        or has_function_privilege('anon', 'methus_private.exam_valid_snapshot_key(text,jsonb,text,jsonb)', 'execute')
    then raise exception 'Private exam data can be queried from a client role'; end if;
    if (select array_agg(methus_private.exam_written_item_max(p::smallint, 0.03, '{"written_scoring":"q03_3_3_4"}')
        order by p) from generate_series(11, 13) p) <> array[0.01, 0.01, 0.01]
    then raise exception 'The minimum supported written total must give every question a positive cap'; end if;

    for source in select * from public.methus_exam_sessions where code in ('GT1-Q03-EXAM', 'DSTT-Q03-EXAM')
    loop
        if source.status <> 'published' then raise exception 'Fixture source has not been published'; end if;
        select count(*) into groups from public.methus_exam_items
        where exam_id = source.id and submission_type = 'true_false'
            and jsonb_array_length(options->'statements') = 5;
        if groups <> 5 then raise exception 'Expected five true/false groups with 25 statements'; end if;
        if exists (
            select 1 from public.methus_q03_bank_items b
            join methus_private.q03_bank_keys bk on bk.bank_id = b.bank_id and bk.question_id = b.id
            join public.methus_exam_items i on i.exam_id = b.bank_id and i.position = b.source_group
            join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
            where b.bank_id = source.id and (
                case when b.submission_type = 'true_false' then
                    i.options->'statements'->(ascii(b.source_part) - ascii('A'))->>'text' is distinct from b.problem_text
                    or k.reference->'group_answers'->>b.source_part is distinct from bk.answer
                    or k.reference->'viva_parts'->b.source_part->'viva' is distinct from bk.reference->'viva'
                else i.problem_text is distinct from b.problem_text or k.answer is distinct from bk.answer
                    or k.reference->>'solution' is distinct from bk.reference->>'solution'
                end
            )
        ) then raise exception 'A published field or private reference differs from source'; end if;
        foreach scenario in array array['all-correct', 'miss-one', 'skip-one'] loop
            fixture_exam := gen_random_uuid();
            fixture_attempt := gen_random_uuid();
            perform public.methus_exam_create(source.lecturer_id, fixture_exam, source.id,
                'Q03-SQL-' || fixture_exam::text, 'Q03 5×5 isolated test', source.scoring);
            perform public.methus_exam_configure(source.lecturer_id, fixture_exam, source.scoring, true);
            perform public.methus_exam_enroll(source.lecturer_id, fixture_exam, student);
            perform public.methus_exam_start(student, fixture_exam, fixture_attempt);
            select jsonb_object_agg(i.id::text, coalesce(k.reference->'group_answers', to_jsonb(k.answer))),
                min(i.id::text) filter (where i.position = 6)
            into published_keys, group_id
            from public.methus_exam_items i join methus_private.exam_item_keys k
            on k.exam_id = i.exam_id and k.question_id = i.id
            where i.exam_id = fixture_exam and i.submission_type <> 'written';
            selections := published_keys;
            if scenario = 'miss-one' then
                changed := case when selections->group_id->>'C' = 'true' then '"false"' else '"true"' end;
                selections := jsonb_set(selections, array[group_id, 'C'], changed);
            elsif scenario = 'skip-one' then
                selections := jsonb_set(selections, array[group_id], (selections->group_id) - 'B');
            end if;
            begin
                perform public.methus_exam_submit_objective(student, fixture_attempt,
                    jsonb_set(selections, array[group_id, 'X'], '"true"'));
                raise exception 'Extra group label accepted';
            exception when invalid_parameter_value then null;
            end;
            begin
                perform public.methus_exam_submit_objective(student, fixture_attempt,
                    jsonb_set(selections, array[group_id, 'A'], 'true'));
                raise exception 'JSON boolean accepted as a group choice';
            exception when invalid_parameter_value then null;
            end;
            marked := public.methus_exam_submit_objective(student, fixture_attempt, selections);
            if (marked.objective_result->>'points_earned')::numeric is distinct from
                (case when scenario = 'all-correct' then 6.660 else 5.994 end)
                or (marked.objective_result->'items'->group_id->>'correct')::boolean
                    is distinct from (scenario = 'all-correct')
            then raise exception 'Incorrect objective group scoring for %', scenario; end if;
            if scenario = 'skip-one' then
                if marked.objective_result->'items'->group_id->'selected'->'B' is distinct from 'null'::jsonb then
                    raise exception 'Missing selection was not saved as JSON null';
                end if;
                perform public.methus_exam_submit_objective(student, fixture_attempt, selections);
                perform public.methus_exam_submit_objective(student, fixture_attempt,
                    jsonb_set(selections, array[group_id, 'B'], 'null'));
            end if;
            context := public.methus_exam_get_grading_context(student, fixture_attempt);
            if context->group_id->'viva'->>'part' is distinct from
                (case scenario when 'miss-one' then 'C' when 'skip-one' then 'B' else 'A' end)
                or coalesce(length(context->group_id->>'source_problem'), 0) = 0
                or coalesce(length(context->group_id->'reference'->>'topic'), 0) = 0
            then raise exception 'Tier 1 did not pick the expected statement in %', scenario; end if;
            if scenario = 'all-correct' then
                perform public.methus_exam_record_viva(student, fixture_attempt, (
                    select jsonb_object_agg(id, '{"verdict":"unverified","rubric_score":null,"feedback":"Test"}'::jsonb)
                    from public.methus_exam_items where exam_id = fixture_exam and submission_type <> 'written'
                ));
                select jsonb_object_agg(id, 'Isolated fixture'::text)
                into written from public.methus_exam_items where exam_id = fixture_exam and submission_type = 'written';
                perform public.methus_exam_submit_written(student, fixture_attempt, written);
                context := public.methus_exam_get_grading_context(student, fixture_attempt);
                select jsonb_agg((context->id::text->>'max_score')::numeric order by position),
                    jsonb_object_agg(id, jsonb_build_object('status','assessed',
                        'score', (context->id::text->>'max_score')::numeric, 'feedback','test'))
                into written, caps from public.methus_exam_items where exam_id = fixture_exam and submission_type = 'written';
                if written <> '[1.00,1.00,1.34]'::jsonb then raise exception 'Incorrect Q03 written weighting'; end if;
                perform public.methus_exam_record_written(student, fixture_attempt, caps);
            end if;
        end loop;
    end loop;
end;
$test$;

set local role authenticated;
select set_config('request.jwt.claim.sub', (select student_id::text from q03_fixture), true);
do $student$
begin
    if (select count(*) from public.methus_exam_sessions where code in ('GT1-Q03-EXAM', 'DSTT-Q03-EXAM')) <> 2 then
        raise exception 'Demo student cannot access both published exams';
    end if;
    if (select count(*) from public.methus_exam_items i join public.methus_exam_sessions e on e.id = i.exam_id
        where e.code in ('GT1-Q03-EXAM', 'DSTT-Q03-EXAM')) <> 26
    then raise exception 'Demo student cannot read both 13-item exams'; end if;
end;
$student$;
select set_config('request.jwt.claim.sub', (select outsider_id::text from q03_fixture), true);
do $outsider$
begin
    if exists (select 1 from public.methus_exam_sessions where code in ('GT1-Q03-EXAM', 'DSTT-Q03-EXAM')) then
        raise exception 'An unrelated authenticated actor can read the demo exams';
    end if;
end;
$outsider$;

rollback;
select 'passed' as q03_sql, 2 as subjects, 25 as statements_per_exam, 3 as scenarios_per_subject;
