begin;

create temporary table visibility_fixture on commit drop as
select e.id as legacy_exam, e.lecturer_id as teacher, e.scoring,
    (select id from public.profiles where role = 'lecturer' and id <> e.lecturer_id order by id limit 1) as other_teacher,
    (select student_id from public.methus_exam_enrollments where exam_id = e.id order by student_id limit 1) as member,
    (select p.id from public.profiles p where p.role = 'student' and not exists (
        select 1 from public.methus_exam_enrollments a where a.exam_id = e.id and a.student_id = p.id
    ) order by p.id limit 1) as outsider,
    gen_random_uuid() as class_id, gen_random_uuid() as other_class_id,
    gen_random_uuid() as shared_exam, gen_random_uuid() as class_exam, gen_random_uuid() as imported_exam,
    gen_random_uuid() as shared_attempt, gen_random_uuid() as member_attempt, gen_random_uuid() as rejected_exam
from public.methus_exam_sessions e where e.code = 'GT1-C3-LIM2-EXAM-DEMO';

grant select on visibility_fixture to service_role, authenticated;

set local role service_role;
do $fixture$
declare
    sample visibility_fixture;
    today bigint := 700000000000000000 + (extract(epoch from clock_timestamp()) * 1000000)::bigint;
    member_attempt public.methus_exam_attempts;
    imported_items jsonb;
    invalid_items jsonb;
    valid_rubric jsonb := '[{"criterion_id":"method","description":"Giải thích phương pháp","max_score":1}]';
    options jsonb;
    answer text;
    reference jsonb;
    position integer;
begin
    select * into strict sample from visibility_fixture;
    if sample.member is null or sample.outsider is null or sample.other_teacher is null then
        raise exception 'Visibility test requires two students and two lecturers';
    end if;
    if has_table_privilege('anon','public.methus_exam_sessions','select')
        or has_table_privilege('authenticated','methus_private.exam_item_keys','select')
        or has_function_privilege('authenticated','public.methus_exam_create_scoped(uuid,uuid,uuid,text,text,jsonb,uuid)','execute')
        or has_function_privilege('authenticated','public.methus_exam_import_scoped(uuid,uuid,text,text,text,jsonb,uuid,jsonb)','execute')
    then raise exception 'An unauthorized database role received privileges'; end if;

    insert into public.classes (id, class_code, lecturer_id, name, semester)
    values (sample.class_id, today, sample.other_teacher, 'Visibility test class', 'Test'),
           (sample.other_class_id, today + 1, sample.teacher, 'Other test class', 'Test');
    insert into public.class_students (class_id, student_id)
    values (sample.class_id, sample.member), (sample.other_class_id, sample.outsider);

    perform public.methus_exam_create(sample.teacher, sample.shared_exam, sample.legacy_exam,
        'S-' || sample.shared_exam::text, 'Shared test exam', sample.scoring);
    perform public.methus_exam_configure(sample.teacher, sample.shared_exam, sample.scoring, true);
    update public.methus_exam_sessions set visibility = 'shared' where id = sample.shared_exam;
    perform public.methus_exam_create_scoped(sample.other_teacher, sample.class_exam, sample.shared_exam,
        'C-' || sample.class_exam::text, 'Class test exam', sample.scoring, sample.class_id);
    perform public.methus_exam_create_scoped(sample.other_teacher, sample.class_exam, sample.shared_exam,
        'C-' || sample.class_exam::text, 'Class test exam', sample.scoring, sample.class_id);
    begin
        perform public.methus_exam_start(sample.member, sample.class_exam, sample.member_attempt);
        raise exception 'A student started a class draft';
    exception when insufficient_privilege then null;
    end;
    perform public.methus_exam_configure(sample.other_teacher, sample.class_exam, sample.scoring, true);

    begin
        perform public.methus_exam_create_scoped(sample.teacher, sample.rejected_exam, sample.shared_exam,
            'R-' || sample.rejected_exam::text, 'Invalid class', sample.scoring, sample.class_id);
        raise exception 'Created an exam in another lecturer''s class';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_create_scoped(sample.teacher, sample.rejected_exam, sample.class_exam,
            'R-' || sample.rejected_exam::text, 'Invalid source', sample.scoring, sample.other_class_id);
        raise exception 'Copied another lecturer''s private exam';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_enroll(sample.other_teacher, sample.class_exam, sample.outsider);
        raise exception 'An outsider was added to a class exam';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_start(sample.outsider, sample.class_exam, gen_random_uuid());
        raise exception 'Student from a different class started the exam';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_start(sample.outsider, sample.legacy_exam, gen_random_uuid());
        raise exception 'Legacy exam start no longer requires explicit assignment';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_start(sample.other_teacher, sample.shared_exam, gen_random_uuid());
        raise exception 'Lecturer role started a student attempt';
    exception when insufficient_privilege then null;
    end;

    perform public.methus_exam_start(sample.outsider, sample.shared_exam, sample.shared_attempt);
    member_attempt := public.methus_exam_start(sample.member, sample.class_exam, sample.member_attempt);
    if member_attempt.id is distinct from (public.methus_exam_start(sample.member, sample.class_exam, gen_random_uuid())).id then
        raise exception 'Starting the class exam twice created extra attempts';
    end if;

    imported_items := '[]';
    for position in 1..13 loop
        options := case when position <= 5 then
                '[{"label":"A","text":"A"},{"label":"B","text":"B"},{"label":"C","text":"C"},{"label":"D","text":"D"}]'::jsonb
            when position <= 10 then '[{"label":"true","text":"Đúng"},{"label":"false","text":"Sai"}]'::jsonb
            else null end;
        answer := case when position <= 5 then 'A' when position <= 10 then 'true' else null end;
        reference := jsonb_build_object('solution', 'Answer stays on the server', 'rubric', valid_rubric);
        if position <= 10 then
            reference := reference || jsonb_build_object('viva', jsonb_build_object(
                'correct', jsonb_build_object('prompt_text','Explain the result','rubric',valid_rubric),
                'incorrect', jsonb_build_object('prompt_text','Identify the mistake','rubric',valid_rubric)
            ));
        end if;
        imported_items := imported_items || jsonb_build_array(jsonb_build_object(
            'problem_text', 'Imported question ' || position::text,
            'options', options, 'answer', answer, 'reference', reference
        ));
    end loop;
    invalid_items := jsonb_set(imported_items, '{12,reference,rubric,0,max_score}', '2');
    begin
        perform public.methus_exam_import_scoped(sample.other_teacher, sample.rejected_exam,
            'R-' || sample.rejected_exam::text, 'Rejected import', 'calculus_1', sample.scoring, sample.class_id, invalid_items);
        raise exception 'Invalid rubric accepted';
    exception when invalid_parameter_value then null;
    end;
    if exists (select 1 from public.methus_exam_sessions where id = sample.rejected_exam) then
        raise exception 'An invalid late question left a partial exam';
    end if;
    perform public.methus_exam_import_scoped(sample.other_teacher, sample.imported_exam,
        'I-' || sample.imported_exam::text, 'Imported exam', 'linear_algebra', sample.scoring, sample.class_id, imported_items);
    perform public.methus_exam_import_scoped(sample.other_teacher, sample.imported_exam,
        'I-' || sample.imported_exam::text, 'Imported exam', 'linear_algebra', sample.scoring, sample.class_id, imported_items);
    if (select count(*) from public.methus_exam_items where exam_id = sample.imported_exam) <> 13
        or (select count(*) from methus_private.exam_item_keys where exam_id = sample.imported_exam) <> 13
    then raise exception 'Incorrect import snapshot'; end if;
    if exists (select 1 from public.methus_exam_items i where exam_id = sample.imported_exam
        and i::text like '%Answer stays on the server%')
    then raise exception 'Import leaked a private key or reference'; end if;
    perform public.methus_exam_configure(sample.other_teacher, sample.imported_exam, sample.scoring, true);
end;
$fixture$;

set local role authenticated;
do $visible$
declare
    sample visibility_fixture;
begin
    select * into strict sample from visibility_fixture;
    perform set_config('request.jwt.claim.sub', sample.outsider::text, true);
    if (select count(*) from public.methus_exam_items where exam_id = sample.shared_exam) <> 13
        or exists (select 1 from public.methus_exam_sessions where id in (sample.class_exam, sample.legacy_exam, sample.imported_exam))
        or exists (select 1 from public.methus_exam_items where exam_id in (sample.class_exam, sample.imported_exam))
        or exists (select 1 from public.methus_exam_attempts where id = sample.member_attempt)
    then raise exception 'Outsider visibility is incorrect'; end if;

    perform set_config('request.jwt.claim.sub', sample.teacher::text, true);
    if (select count(*) from public.methus_exam_items where exam_id = sample.shared_exam) <> 13
        or exists (select 1 from public.methus_exam_items where exam_id in (sample.class_exam, sample.imported_exam))
    then raise exception 'Other lecturer visibility is incorrect'; end if;

    perform set_config('request.jwt.claim.sub', sample.member::text, true);
    if (select count(*) from public.methus_exam_items where exam_id in (
        sample.legacy_exam, sample.class_exam, sample.shared_exam, sample.imported_exam
    )) <> 52
        or not exists (select 1 from public.methus_exam_attempts where id = sample.member_attempt)
    then raise exception 'Active class member visibility is incorrect'; end if;
end;
$visible$;

set local role service_role;
delete from public.class_students where (class_id, student_id) in (select class_id, member from visibility_fixture);
do $removed$
declare
    sample visibility_fixture;
begin
    select * into strict sample from visibility_fixture;
    if not exists (select 1 from public.methus_exam_enrollments where exam_id = sample.class_exam and student_id = sample.member) then
        raise exception 'Test requires a previous attempt enrollment';
    end if;
    begin
        perform public.methus_exam_start(sample.member, sample.class_exam, gen_random_uuid());
        raise exception 'Removed member resumed a class exam';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_submit_objective(sample.member, sample.member_attempt, '{}');
        raise exception 'Removed member wrote to an existing class attempt';
    exception when insufficient_privilege then null;
    end;
    begin
        perform public.methus_exam_viva_read(sample.member, sample.member_attempt);
        raise exception 'Removed member read class viva history';
    exception when insufficient_privilege then null;
    end;
end;
$removed$;

set local role authenticated;
do $removed_read$
declare
    sample visibility_fixture;
begin
    select * into strict sample from visibility_fixture;
    perform set_config('request.jwt.claim.sub', sample.member::text, true);
    if exists (select 1 from public.methus_exam_items where exam_id in (sample.class_exam, sample.imported_exam))
        or exists (select 1 from public.methus_exam_attempts where id = sample.member_attempt)
        or (select count(*) from public.methus_exam_items where exam_id in (sample.legacy_exam, sample.shared_exam)) <> 26
    then raise exception 'Removing a class member did not update exam access'; end if;
end;
$removed_read$;

select 'passed' as exam_visibility, true as rollback;
rollback;
