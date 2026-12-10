-- Run after the production web supports grouped true/false and both snapshots have passed verification.
do $publish_q03_exams$
declare
    exam public.methus_exam_sessions;
    exam_code text;
begin
    foreach exam_code in array array['GT1-Q03-EXAM', 'DSTT-Q03-EXAM'] loop
        select e.* into strict exam from public.methus_exam_sessions e
        join public.methus_q03_bank_sources b on b.id = e.id and b.code = e.code and b.lecturer_id = e.lecturer_id
        where e.code = exam_code;
        if not exists (select 1 from public.methus_exam_enrollments where exam_id = exam.id) then
            raise exception 'Missing demo roster for %', exam_code;
        end if;
        perform public.methus_exam_configure(exam.lecturer_id, exam.id, exam.scoring, true);
    end loop;
end;
$publish_q03_exams$;
