-- Reuse the two verified banks already present in Methus. The source bank UUID also identifies its exam snapshot.
do $seed_q03_exams$
declare
    bank public.methus_q03_bank_sources;
    exam public.methus_exam_sessions;
    snapshot record;
    scoring constant jsonb := '{"multiple_choice":3.33,"true_false":3.33,"written":3.34}';
    bank_codes constant text[] := array['GT1-Q03-EXAM', 'DSTT-Q03-EXAM'];
    roster_exam_id uuid;
    bank_code text;
begin
    select id into strict roster_exam_id from public.methus_exam_sessions where code = 'GT1-C3-LIM2-EXAM-DEMO';
    if not exists (select 1 from public.methus_exam_enrollments where exam_id = roster_exam_id) then
        raise exception 'The existing Methus demo roster is empty';
    end if;

    foreach bank_code in array bank_codes loop
        select * into strict bank from public.methus_q03_bank_sources b where b.code = bank_code;
        if (select count(*) from public.methus_q03_bank_items i
            join methus_private.q03_bank_keys k on k.bank_id = i.bank_id and k.question_id = i.id
            where i.bank_id = bank.id and i.review_status = 'verified') <> 33 then
            raise exception 'Expected 33 verified source items with private keys for %', bank_code;
        end if;
        insert into public.methus_exam_sessions (id, code, lecturer_id, subject, topic, title, scoring)
        values (bank.id, bank.code, bank.lecturer_id, bank.subject, 'Đề thử giữa kỳ Q03', bank.title, scoring)
        on conflict (id) do nothing;
        select * into strict exam from public.methus_exam_sessions e where e.id = bank.id;
        if (exam.code, exam.lecturer_id, exam.subject, exam.topic, exam.title, exam.scoring, exam.source_exam_id)
            is distinct from (bank.code, bank.lecturer_id, bank.subject, 'Đề thử giữa kỳ Q03'::text, bank.title, scoring, null::uuid)
        then raise exception 'Existing exam differs from the verified source identity: %', bank_code; end if;

        for snapshot in
            with source_items as (
                select i.*, k.answer, k.reference || jsonb_build_object(
                    'topic', i.topic, 'skill_ids', coalesce(i.source_metadata->'skill_ids', '[]'::jsonb),
                    'source_problem', concat_ws(E'\n', nullif(i.problem_latex, ''), i.problem_text),
                    'source_metadata', i.source_metadata
                ) as reference
                from public.methus_q03_bank_items i join methus_private.q03_bank_keys k
                    on k.bank_id = i.bank_id and k.question_id = i.id
                where i.bank_id = bank.id and i.review_status = 'verified'
            )
            select s.id, s.code, s.source_group as position, s.submission_type, s.title,
                s.problem_text, s.problem_latex, s.options, s.answer, s.reference ||
                    case when s.submission_type = 'written' then '{"written_scoring":"q03_3_3_4"}'::jsonb
                        else '{}'::jsonb end as reference
            from source_items s
            where s.submission_type <> 'true_false'
            union all
            select (min(s.id::text) filter (where s.source_part = 'A'))::uuid,
                regexp_replace(max(s.code) filter (where s.source_part = 'A'), 'A$', ''),
                s.source_group, 'true_false', format('Câu %s', s.source_group),
                'Xác định đúng hay sai cho từng ý A–E.', null::text,
                jsonb_build_object('statements', jsonb_agg(jsonb_build_object(
                    'label', s.source_part, 'text', s.problem_text
                ) order by s.source_part)),
                null::text, jsonb_build_object(
                    'group_answers', jsonb_object_agg(s.source_part, s.answer),
                    'viva_parts', jsonb_object_agg(s.source_part, s.reference),
                    'solution', string_agg(s.source_part || '. ' || (s.reference->>'solution'), E'\n' order by s.source_part),
                    'rubric', jsonb_object_agg(s.source_part, s.reference->'rubric')
                )
            from source_items s where s.submission_type = 'true_false'
            group by s.source_group
            order by position
        loop
            if not methus_private.exam_valid_snapshot_key(snapshot.submission_type, snapshot.options, snapshot.answer, snapshot.reference)
            then raise exception 'Invalid Q03 private key in % at position %', bank_code, snapshot.position; end if;
            if exam.status = 'draft' then
                insert into public.methus_exam_items (
                    exam_id, id, code, position, submission_type, title, problem_text, problem_latex, options
                )
                values (exam.id, snapshot.id, snapshot.code, snapshot.position, snapshot.submission_type,
                    snapshot.title, snapshot.problem_text, snapshot.problem_latex, snapshot.options)
                on conflict (exam_id, id) do nothing;
                insert into methus_private.exam_item_keys (exam_id, question_id, answer, reference)
                values (exam.id, snapshot.id, snapshot.answer, snapshot.reference)
                on conflict (exam_id, question_id) do nothing;
            end if;
            if not exists (
                select 1 from public.methus_exam_items i join methus_private.exam_item_keys k
                    on k.exam_id = i.exam_id and k.question_id = i.id
                where i.exam_id = exam.id and i.id = snapshot.id and (
                    i.code, i.position, i.submission_type, i.title, i.problem_text, i.problem_latex, i.options, k.answer, k.reference
                ) is not distinct from (
                    snapshot.code, snapshot.position, snapshot.submission_type, snapshot.title, snapshot.problem_text,
                    snapshot.problem_latex, snapshot.options, snapshot.answer, snapshot.reference
                )
            ) then raise exception 'Q03 exam snapshot differs from source in % at position %', bank_code, snapshot.position; end if;
        end loop;
        if (select count(*) from public.methus_exam_items i where i.exam_id = exam.id) <> 13 then
            raise exception 'Expected 13 exam items for %', bank_code;
        end if;
        insert into public.methus_exam_enrollments (exam_id, student_id)
        select exam.id, e.student_id from public.methus_exam_enrollments e
        where e.exam_id = roster_exam_id
        on conflict (exam_id, student_id) do nothing;
    end loop;
end;
$seed_q03_exams$;
