alter table public.practice_questions
    add column submission_type text,
    add constraint practice_questions_submission_type_check
        check (submission_type in ('written', 'multiple_choice'));

do $migration$
declare
    typed_count integer;
begin
    update public.practice_questions
    set submission_type = 'written'
    where subject = 'calculus_1'
      and topic = 'Giới hạn hàm hai biến'
      and code in (
          'GT1-C3-LIM2-3A', 'GT1-C3-LIM2-3B', 'GT1-C3-LIM2-3C',
          'GT1-C3-LIM2-3D', 'GT1-C3-LIM2-3E'
      );

    get diagnostics typed_count = row_count;
    if typed_count <> 5 then
        raise exception 'Expected five GT1-C3-LIM2 questions, updated %', typed_count;
    end if;
end
$migration$;
