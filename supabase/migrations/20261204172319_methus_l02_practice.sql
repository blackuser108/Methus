create schema methus_private;
revoke all on schema methus_private from public, anon, authenticated;
grant usage on schema methus_private to service_role;

create table public.profiles (
    id uuid primary key references auth.users (id) on delete cascade,
    full_name text not null,
    role text not null check (role in ('student', 'lecturer'))
);

create table public.practice_questions (
    id uuid primary key,
    code text not null unique,
    subject text not null,
    topic text not null,
    title text not null,
    problem_text text not null,
    problem_latex text not null,
    published boolean not null default false
);

create table methus_private.practice_references (
    question_id uuid primary key references public.practice_questions (id) on delete cascade,
    reference jsonb not null check (jsonb_typeof(reference) = 'object')
);

create table public.practice_attempts (
    id uuid primary key default gen_random_uuid(),
    student_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
    question_id uuid not null references public.practice_questions (id),
    status text not null default 'draft' check (status in ('draft', 'confirmed', 'completed')),
    image_path text,
    confirmed_steps jsonb check (jsonb_typeof(confirmed_steps) = 'array'),
    result jsonb check (jsonb_typeof(result) = 'object'),
    created_at timestamptz not null default now(),
    completed_at timestamptz,
    constraint practice_attempt_image_path check (
        image_path is null or image_path ~ (
            '^' || student_id::text || '/' || id::text || '/solution\.(png|jpg|jpeg|webp)$'
        )
    ),
    constraint practice_attempt_state check (
        (status = 'draft' and image_path is null and confirmed_steps is null and result is null and completed_at is null) or
        (status = 'confirmed' and image_path is not null and confirmed_steps is not null and result is null and completed_at is null) or
        (status = 'completed' and image_path is not null and confirmed_steps is not null and result is not null and completed_at is not null)
    )
);

create index practice_attempts_student_created_idx on public.practice_attempts (student_id, created_at desc);
create index practice_attempts_question_idx on public.practice_attempts (question_id);

alter table public.profiles enable row level security;
alter table public.practice_questions enable row level security;
alter table public.practice_attempts enable row level security;
alter table methus_private.practice_references enable row level security;

revoke all on public.profiles, public.practice_questions, public.practice_attempts from public, anon, authenticated;
revoke all on methus_private.practice_references from public, anon, authenticated;
grant select on public.profiles, public.practice_questions, public.practice_attempts to authenticated;
grant insert (id, question_id) on public.practice_attempts to authenticated;
grant select, insert, update on public.profiles, public.practice_questions, public.practice_attempts to service_role;
grant select, insert, update on methus_private.practice_references to service_role;

create policy profiles_read_self on public.profiles
    for select to authenticated using (id = (select auth.uid()));

create policy practice_questions_read_published on public.practice_questions
    for select to authenticated using (
        published and exists (
            select 1 from public.profiles
            where id = (select auth.uid())
        )
    );

create policy practice_attempts_read_own on public.practice_attempts
    for select to authenticated using (student_id = (select auth.uid()));

create policy practice_attempts_start_own on public.practice_attempts
    for insert to authenticated with check (
        student_id = (select auth.uid())
        and exists (
            select 1 from public.profiles
            where id = (select auth.uid()) and role = 'student'
        )
        and exists (
            select 1 from public.practice_questions
            where id = question_id and published
        )
    );

create function public.methus_get_practice_reference(p_question_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
    select reference
    from methus_private.practice_references
    where question_id = p_question_id;
$$;

revoke all on function public.methus_get_practice_reference(uuid) from public, anon, authenticated;
grant execute on function public.methus_get_practice_reference(uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('methus-practice-images', 'methus-practice-images', false, 8388608, array['image/png', 'image/jpeg', 'image/webp']);

create policy methus_practice_images_read_own on storage.objects
    for select to authenticated using (
        bucket_id = 'methus-practice-images'
        and (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
            select 1 from public.practice_attempts as a
            where a.student_id = (select auth.uid())
              and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
        )
    );

create policy methus_practice_images_insert_own on storage.objects
    for insert to authenticated with check (
        bucket_id = 'methus-practice-images'
        and (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
            select 1 from public.practice_attempts as a
            where a.student_id = (select auth.uid()) and a.status = 'draft'
              and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
        )
    );

create policy methus_practice_images_replace_draft on storage.objects
    for update to authenticated
    using (
        bucket_id = 'methus-practice-images'
        and (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
            select 1 from public.practice_attempts as a
            where a.student_id = (select auth.uid()) and a.status = 'draft'
              and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
        )
    )
    with check (
        bucket_id = 'methus-practice-images'
        and (storage.foldername(name))[1] = (select auth.uid())::text
        and exists (
            select 1 from public.practice_attempts as a
            where a.student_id = (select auth.uid()) and a.status = 'draft'
              and name ~ ('^' || a.student_id::text || '/' || a.id::text || '/solution\.(png|jpg|jpeg|webp)$')
        )
    );
