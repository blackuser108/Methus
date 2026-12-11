begin;
do $selection$
declare
    source public.methus_exam_sessions;
    student uuid;
    session_id uuid := gen_random_uuid();
    attempt_id uuid := gen_random_uuid();
    first_item text;
    answers jsonb;
    one_selected jsonb;
    answer_step jsonb;
    pending jsonb;
    summary jsonb;
begin
    select * into strict source from public.methus_exam_sessions where code = 'GT1-C3-LIM2-EXAM-DEMO';
    select student_id into strict student from public.methus_exam_enrollments
    where exam_id = source.id order by student_id limit 1;
    perform public.methus_exam_create(source.lecturer_id, session_id, source.id, 'A05-' || session_id::text, 'A05 regression', source.scoring);
    perform public.methus_exam_enroll(source.lecturer_id, session_id, student);
    perform public.methus_exam_configure(source.lecturer_id, session_id, source.scoring, true);
    perform public.methus_exam_start(student, session_id, attempt_id);

    select id::text into first_item from public.methus_exam_items where exam_id = session_id and position = 1;
    select jsonb_object_agg(i.id, case when i.position = 1 then null else k.answer end) into answers
    from public.methus_exam_items i join methus_private.exam_item_keys k on k.exam_id = i.exam_id and k.question_id = i.id
    where i.exam_id = session_id and i.position <= 10;
    perform public.methus_exam_submit_objective(student, attempt_id, answers);
    one_selected := jsonb_build_array(first_item);
    answer_step := jsonb_build_object('itemId', first_item, 'tier', 1, 'questionId', 'fixture',
      'prompt', 'Synthetic prompt', 'answer', 'Synthetic response', 'feedback', 'Synthetic feedback',
      'verdict', 'pass', 'score', 0.8);
    pending := jsonb_build_object('itemId', first_item, 'tier', 2, 'variant', '{}'::jsonb);
    begin
        perform public.methus_exam_viva_advance(student, attempt_id, 0, answer_step, pending, null,
          (select jsonb_build_array(id::text) from public.methus_exam_items where exam_id = session_id and position = 2));
        raise exception 'Selection skipped a missed question';
    exception when invalid_parameter_value then null;
    end;

    perform public.methus_exam_viva_advance(student, attempt_id, 0, answer_step, pending, null, one_selected);
    if public.methus_exam_viva_read(student, attempt_id)->'selectedItems' is distinct from one_selected then
        raise exception 'Selection did not persist';
    end if;
    select jsonb_object_agg(i.id, case when i.position = 1 then
        '{"verdict":"pass","rubric_score":0.8,"feedback":"Assessed"}'::jsonb
        else '{"verdict":"unverified","rubric_score":null,"feedback":"Not selected"}'::jsonb end)
    into summary from public.methus_exam_items i where i.exam_id = session_id and i.position <= 10;
    perform public.methus_exam_viva_advance(student, attempt_id, 1, answer_step || '{"tier":2}'::jsonb, null, summary);
    if (select status from public.methus_exam_attempts where id = attempt_id) is distinct from 'viva_completed' then
        raise exception 'Selective exam did not complete after its last chosen turn';
    end if;
end;
$selection$;
select 'passed' as a05_selection_rpc;
rollback;
