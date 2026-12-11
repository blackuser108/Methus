-- Used only by the standalone PGlite preflight. Production already owns these tables.
create table public.classes (
    id uuid primary key,
    class_code bigint not null unique,
    lecturer_id uuid not null references public.profiles (id),
    name text not null,
    semester text not null,
    status text not null default 'active'
);

create table public.class_students (
    id uuid primary key default gen_random_uuid(),
    class_id uuid not null references public.classes (id),
    student_id uuid not null references public.profiles (id),
    status text not null default 'active',
    unique (class_id, student_id)
);

alter table public.classes enable row level security;
alter table public.class_students enable row level security;
grant select on public.classes, public.class_students to authenticated;
grant select, insert, update, delete on public.classes, public.class_students to service_role;

create policy test_class_student_select on public.class_students
    for select to authenticated using (student_id = (select auth.uid()));

insert into auth.users (id, email)
values ('3d46ac44-d489-453a-bb26-972d32e6c89f', 'methus.class.teacher2@example.com');
insert into public.profiles (id, full_name, role)
values ('3d46ac44-d489-453a-bb26-972d32e6c89f', 'Test second lecturer', 'lecturer');
