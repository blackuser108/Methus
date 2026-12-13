-- Q03 source-bank snapshot. Existing L02 practice and L03 practice-exam objects are unchanged.
create table public.methus_q03_bank_sources (
    id uuid primary key,
    code text not null unique check (length(trim(code)) > 0),
    subject text not null check (length(trim(subject)) > 0),
    title text not null check (length(trim(title)) > 0),
    source_url text not null check (source_url like 'https://%'),
    lecturer_id uuid not null references public.profiles (id),
    metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object')
);

create index methus_q03_bank_sources_lecturer_idx on public.methus_q03_bank_sources (lecturer_id);

create table public.methus_q03_bank_items (
    bank_id uuid not null references public.methus_q03_bank_sources (id) on delete cascade,
    id uuid not null,
    code text not null check (length(trim(code)) > 0),
    position smallint not null check (position between 1 and 33),
    submission_type text not null check (submission_type in ('multiple_choice', 'true_false', 'written')),
    topic text not null check (length(trim(topic)) > 0),
    title text not null check (length(trim(title)) > 0),
    problem_text text not null check (length(trim(problem_text)) > 0),
    problem_latex text,
    options jsonb,
    source_group smallint not null check (source_group between 1 and 13),
    source_part text,
    review_status text not null check (review_status in ('verified', 'needs_review')),
    source_metadata jsonb not null default '{}' check (jsonb_typeof(source_metadata) = 'object'),
    primary key (bank_id, id),
    unique (bank_id, code),
    unique (bank_id, position),
    unique (bank_id, submission_type, source_group, source_part),
    check (methus_private.exam_valid_options(submission_type, options)),
    check (
        (submission_type = 'multiple_choice' and source_part is null
            and source_group between 1 and 5 and position = source_group) or
        (submission_type = 'true_false' and source_part in ('A', 'B', 'C', 'D', 'E')
            and source_part is not null and source_group between 6 and 10
            and position = 6 + 5 * (source_group - 6) + ascii(source_part) - ascii('A')) or
        (submission_type = 'written' and source_part is null
            and source_group between 11 and 13 and position = source_group + 20)
    )
);

create table methus_private.q03_bank_keys (
    bank_id uuid not null,
    question_id uuid not null,
    answer text check (answer in ('A', 'B', 'C', 'D', 'true', 'false')),
    reference jsonb not null check (jsonb_typeof(reference) = 'object'),
    primary key (bank_id, question_id),
    foreign key (bank_id, question_id)
        references public.methus_q03_bank_items (bank_id, id) on delete cascade
);

alter table public.methus_q03_bank_sources enable row level security;
alter table public.methus_q03_bank_items enable row level security;
alter table methus_private.q03_bank_keys enable row level security;

revoke all on public.methus_q03_bank_sources, public.methus_q03_bank_items,
    methus_private.q03_bank_keys from public, anon, authenticated;
grant select on public.methus_q03_bank_sources, public.methus_q03_bank_items to authenticated;
grant select, insert, update on public.methus_q03_bank_sources, public.methus_q03_bank_items,
    methus_private.q03_bank_keys to service_role;

create policy methus_q03_source_own_lecturer on public.methus_q03_bank_sources
for select to authenticated using (
    lecturer_id = (select auth.uid()) and exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.role = 'lecturer'
    )
);

create policy methus_q03_item_own_lecturer on public.methus_q03_bank_items
for select to authenticated using (
    exists (select 1 from public.methus_q03_bank_sources b where b.id = methus_q03_bank_items.bank_id)
);
