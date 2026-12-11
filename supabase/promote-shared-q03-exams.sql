-- Publish only the two approved Q03 papers to the signed-in question library.
do $promote_q03$
declare
    eligible integer;
begin
    update public.methus_exam_sessions
    set visibility = 'shared'
    where code in ('GT1-Q03-EXAM', 'DSTT-Q03-EXAM') and status = 'published'
        and visibility in ('assigned', 'shared') and class_id is null;
    get diagnostics eligible = row_count;
    if eligible <> 2 then raise exception 'Both published Q03 exams are required to open the shared library'; end if;
end;
$promote_q03$;
