-- Optional SQL migration for B05 learning loop persistence (FSRS state, target exam dates, comprehensive test attempts & private keys)
-- and server-only Q03 question pool RPC.
-- Production web routes automatically fall back to private Supabase Storage and server-only fallback pool when this migration has not been applied yet.

create table if not exists public.methus_student_learning_state (
    student_id uuid primary key references public.profiles(id) on delete cascade,
    state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object'),
    updated_at timestamptz not null default now()
);

create table if not exists public.methus_comprehensive_test_keys (
    attempt_id uuid primary key,
    student_id uuid not null references public.profiles(id) on delete cascade,
    subject text not null check (subject in ('calculus_1', 'linear_algebra')),
    keys jsonb not null default '{}'::jsonb check (jsonb_typeof(keys) = 'object'),
    created_at timestamptz not null default now()
);

create index if not exists methus_comp_keys_student_idx
    on public.methus_comprehensive_test_keys (student_id);

alter table public.methus_student_learning_state enable row level security;
alter table public.methus_comprehensive_test_keys enable row level security;

revoke all on public.methus_student_learning_state from public, anon, authenticated;
revoke all on public.methus_comprehensive_test_keys from public, anon, authenticated;

grant select, insert, update on public.methus_student_learning_state to service_role;
grant select, insert, update, delete on public.methus_comprehensive_test_keys to service_role;

do $$
begin
    if not exists (
        select 1 from pg_policies
        where schemaname = 'public'
          and tablename = 'methus_student_learning_state'
          and policyname = 'methus_learning_state_own_read'
    ) then
        create policy methus_learning_state_own_read
            on public.methus_student_learning_state
            for select to authenticated
            using (student_id = (select auth.uid()));
    end if;
end $$;

-- Server-only RPC to read verified Q03 items + private answer keys inside PostgreSQL (never callable by anon/authenticated).
create or replace function public.methus_b05_load_question_pool(p_subject text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
    result jsonb;
begin
    if p_subject not in ('calculus_1', 'linear_algebra') then
        raise exception 'Unsupported subject' using errcode = '22023';
    end if;

    select coalesce(jsonb_agg(
        jsonb_build_object(
            'id', i.id,
            'code', i.code,
            'subject', b.subject,
            'topic', i.topic,
            'submission_type', i.submission_type,
            'title', i.title,
            'problem_text', i.problem_text,
            'problem_latex', i.problem_latex,
            'options', i.options,
            'answer', k.answer
        ) order by i.position
    ), '[]'::jsonb)
    into result
    from public.methus_q03_bank_sources b
    join public.methus_q03_bank_items i on i.bank_id = b.id
    join methus_private.q03_bank_keys k on k.bank_id = i.bank_id and k.question_id = i.id
    where b.subject = p_subject
      and i.review_status = 'verified'
      and i.submission_type <> 'written'
      and k.answer is not null;

    return result;
end;
$$;

revoke all on function public.methus_b05_load_question_pool(text) from public, anon, authenticated;
grant execute on function public.methus_b05_load_question_pool(text) to service_role;
