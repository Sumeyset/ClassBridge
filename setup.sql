-- English class website: database setup.
-- Paste ALL of this into Supabase > SQL Editor > New query, then press Run.
-- Safe to run again after an update: it keeps your materials, students and results.

create extension if not exists pgcrypto;

-- Tables ------------------------------------------------------------
create table if not exists public.settings(
  id int primary key default 1 check (id = 1),
  teacher uuid,
  class_code text
);
insert into public.settings(id) values (1) on conflict do nothing;

create table if not exists public.materials(
  id uuid primary key default gen_random_uuid(),
  position double precision not null default 0,
  visible boolean not null default true,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.students(
  id uuid primary key default gen_random_uuid(),
  name text not null,
  token uuid not null unique default gen_random_uuid(),
  joined_at timestamptz not null default now()
);

create table if not exists public.submissions(
  student_id uuid not null references public.students(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete cascade,
  rec jsonb not null,
  grade numeric,
  feedback text,
  submitted_at timestamptz not null default now(),
  primary key (student_id, material_id)
);

-- Classes: each has its own code; a material can belong to several classes.
create table if not exists public.classes(
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  created_at timestamptz not null default now()
);
alter table public.students  add column if not exists class_id uuid references public.classes(id) on delete cascade;
alter table public.materials add column if not exists class_ids uuid[] not null default '{}';
create index if not exists students_class on public.students(class_id);
-- How writing is graded in this class (used when the AI suggests a grade).
alter table public.classes add column if not exists rubric text;

-- From the one-class version: the old class code becomes the first class, with its students and materials.
do $$ declare v_code text; v_id uuid; begin
  if not exists (select 1 from public.classes) then
    select class_code into v_code from public.settings where id = 1;
    if v_code is not null then
      insert into public.classes(name, code) values ('My class', v_code) returning id into v_id;
      update public.students set class_id = v_id where class_id is null;
      update public.materials set class_ids = array[v_id] where class_ids = '{}';
    end if;
  end if;
end $$;

-- Teachers ------------------------------------------------------------
-- Several teachers can use the site. Each one sees only their own classes, materials, students and results.
-- The main teacher (is_admin) adds other teachers by email under Class settings.
create table if not exists public.teachers(
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null default '',
  user_id uuid unique,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.classes   add column if not exists owner uuid default auth.uid();
alter table public.materials add column if not exists owner uuid default auth.uid();
create index if not exists classes_owner on public.classes(owner);
create index if not exists materials_owner on public.materials(owner);

-- From the one-teacher version: that teacher becomes the main teacher and keeps everything.
do $$ declare v_old uuid; begin
  select teacher into v_old from public.settings where id = 1;
  if v_old is not null then
    if not exists (select 1 from public.teachers) then
      insert into public.teachers(email, user_id, is_admin)
      select lower(coalesce(u.email, '')), u.id, true from auth.users u where u.id = v_old;
    end if;
    update public.classes   set owner = v_old where owner is null;
    update public.materials set owner = v_old where owner is null;
  end if;
end $$;

create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.teachers where user_id = auth.uid());
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.teachers where user_id = auth.uid() and is_admin);
$$;

-- On sign-in: the very first account becomes the main teacher; later accounts must be on the teacher list.
create or replace function public.claim_teacher() returns boolean
language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  if auth.uid() is null then return false; end if;
  if public.is_teacher() then return true; end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if not exists (select 1 from public.teachers) then
    insert into public.teachers(email, user_id, is_admin) values (coalesce(v_email, ''), auth.uid(), true);
    update public.classes   set owner = auth.uid() where owner is null;
    update public.materials set owner = auth.uid() where owner is null;
  elsif v_email is not null then
    update public.teachers set user_id = auth.uid() where email = v_email and user_id is null;
  end if;
  return public.is_teacher();
end $$;

-- Row security: each teacher works only with their own rows; students go through the functions below.
alter table public.settings    enable row level security;
alter table public.teachers    enable row level security;
alter table public.classes     enable row level security;
alter table public.materials   enable row level security;
alter table public.students    enable row level security;
alter table public.submissions enable row level security;

drop policy if exists settings_teacher on public.settings;
create policy settings_teacher on public.settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists teachers_read on public.teachers;
create policy teachers_read on public.teachers for select to authenticated
  using (public.is_admin() or user_id = auth.uid());
drop policy if exists teachers_add on public.teachers;
create policy teachers_add on public.teachers for insert to authenticated
  with check (public.is_admin());
drop policy if exists teachers_change on public.teachers;
create policy teachers_change on public.teachers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists teachers_remove on public.teachers;
create policy teachers_remove on public.teachers for delete to authenticated
  using (public.is_admin() and user_id is distinct from auth.uid());

drop policy if exists classes_teacher on public.classes;
create policy classes_teacher on public.classes for all to authenticated
  using (public.is_teacher() and owner = auth.uid())
  with check (public.is_teacher() and owner = auth.uid());

drop policy if exists materials_read on public.materials;
drop policy if exists materials_write on public.materials;
create policy materials_write on public.materials for all to authenticated
  using (public.is_teacher() and owner = auth.uid())
  with check (public.is_teacher() and owner = auth.uid()
    and class_ids <@ coalesce((select array_agg(c.id) from public.classes c where c.owner = auth.uid()), '{}'));

drop policy if exists students_teacher on public.students;
create policy students_teacher on public.students for all to authenticated
  using (public.is_teacher() and exists (select 1 from public.classes c where c.id = class_id and c.owner = auth.uid()))
  with check (public.is_teacher() and exists (select 1 from public.classes c where c.id = class_id and c.owner = auth.uid()));

drop policy if exists submissions_teacher on public.submissions;
create policy submissions_teacher on public.submissions for all to authenticated
  using (public.is_teacher() and exists (select 1 from public.materials m where m.id = material_id and m.owner = auth.uid()))
  with check (public.is_teacher() and exists (select 1 from public.materials m where m.id = material_id and m.owner = auth.uid()));

-- Student actions (no account needed) ----------------------------------
create or replace function public.join_class(p_name text, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_class uuid; v_name text; v_token uuid;
begin
  if not exists (select 1 from public.classes) then raise exception 'no_code'; end if;
  select id into v_class from public.classes where code = upper(regexp_replace(coalesce(p_code,''), '\s', '', 'g'));
  if v_class is null then raise exception 'bad_code'; end if;
  v_name := left(btrim(regexp_replace(coalesce(p_name,''), '\s+', ' ', 'g')), 80);
  if v_name = '' then raise exception 'no_name'; end if;
  -- same name + code again (e.g. a new phone) gets the same place back
  select token into v_token from public.students where class_id = v_class and lower(name) = lower(v_name) limit 1;
  if v_token is null then
    insert into public.students(name, class_id) values (v_name, v_class) returning token into v_token;
  end if;
  return v_token;
end $$;

create or replace function public.student_me(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', s.name,
    'class', (select c.name from public.classes c where c.id = s.class_id),
    'answers', coalesce((
      select jsonb_object_agg(x.material_id::text,
        x.rec || jsonb_build_object('grade', x.grade, 'fb', coalesce(x.feedback,'')))
      from public.submissions x where x.student_id = s.id), '{}'::jsonb))
  from public.students s where s.token = p_token;
$$;

-- Marks answers on the server, so scores cannot be faked.
create or replace function public.norm_answer(t text) returns text
language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(replace(lower(coalesce(t,'')), '’', ''''), '[.,!?;:"]+', ' ', 'g'), '\s+', ' ', 'g'));
$$;

create or replace function public.submit_answer(p_token uuid, p_material uuid, p_rec jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_sid uuid; v_cid uuid; v_data jsonb; v_q jsonb; v_given jsonb; v_i int := 0; v_score int := 0; v_n int; v_rec jsonb;
begin
  select id, class_id into v_sid, v_cid from public.students where token = p_token;
  if v_sid is null then raise exception 'no_student'; end if;
  select data into v_data from public.materials where id = p_material and visible and v_cid = any(class_ids);
  if v_data is null then raise exception 'no_material'; end if;
  if length(p_rec::text) > 100000 then raise exception 'too_long'; end if;
  v_rec := p_rec - 'grade' - 'fb' - 'score' - 'max';
  -- HTML activities mark themselves inside the student's browser: their score is kept as sent (a number from 0 to max).
  if v_data->>'type' = 'html' and jsonb_typeof(p_rec->'score') = 'number' and jsonb_typeof(p_rec->'max') = 'number'
     and (p_rec->>'max')::numeric between 1 and 1000 and (p_rec->>'score')::numeric between 0 and (p_rec->>'max')::numeric then
    v_rec := v_rec || jsonb_build_object('score', round((p_rec->>'score')::numeric, 1), 'max', round((p_rec->>'max')::numeric));
  end if;
  v_n := coalesce(jsonb_array_length(v_data->'questions'), 0);
  if v_n > 0 and v_data->>'type' in ('quiz','reading','listening','exam') then
    for v_q in select * from jsonb_array_elements(v_data->'questions') loop
      v_given := p_rec->'answers'->v_i;
      if v_q->>'kind' = 'open' then
        v_n := v_n - 1; -- open questions are checked by the teacher, not marked here
      elsif v_q->>'kind' = 'mc' then
        if jsonb_typeof(v_given) = 'number' and (v_given)::int = (v_q->>'ans')::int then v_score := v_score + 1; end if;
      elsif public.norm_answer(v_given #>> '{}') <> '' and exists (
        select 1 from unnest(string_to_array(coalesce(v_q->>'acc',''), '|')) a
        where public.norm_answer(a) = public.norm_answer(v_given #>> '{}')) then
        v_score := v_score + 1;
      end if;
      v_i := v_i + 1;
    end loop;
    v_rec := v_rec || jsonb_build_object('score', v_score, 'max', v_n);
  end if;
  insert into public.submissions(student_id, material_id, rec)
    values (v_sid, p_material, v_rec)
    on conflict do nothing;
  if not found then raise exception 'already'; end if;
  return true;
end $$;

-- Materials for students: answer keys are hidden until the student has submitted that task.
create or replace function public.student_materials(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'position', m.position, 'visible', true,
    'data', case when exists (select 1 from public.submissions x join public.students s on s.id = x.student_id
                              where s.token = p_token and x.material_id = m.id)
            then m.data - 'pagesAll' - 'keyPages'
            else (m.data - 'pagesAll' - 'keyPages') || jsonb_build_object('questions', coalesce((
                   select jsonb_agg(q - 'ans' - 'acc' order by o) from jsonb_array_elements(m.data->'questions') with ordinality as e(q, o)), '[]'::jsonb))
            end) order by m.position), '[]'::jsonb)
  from public.materials m
  where m.visible and (select s.class_id from public.students s where s.token = p_token) = any(m.class_ids);
$$;

revoke all on function public.join_class(text, text) from public;
revoke all on function public.student_me(uuid) from public;
revoke all on function public.submit_answer(uuid, uuid, jsonb) from public;
revoke all on function public.student_materials(uuid) from public;
revoke all on function public.claim_teacher() from public;
revoke all on function public.is_teacher() from public;
revoke all on function public.is_admin() from public;
grant execute on function public.join_class(text, text) to anon, authenticated;
grant execute on function public.student_me(uuid) to anon, authenticated;
grant execute on function public.submit_answer(uuid, uuid, jsonb) to anon, authenticated;
grant execute on function public.student_materials(uuid) to anon, authenticated;
grant execute on function public.claim_teacher() to authenticated;
grant execute on function public.is_teacher() to anon, authenticated;
grant execute on function public.is_admin() to authenticated;

revoke all on public.materials from anon;
grant select, insert, update, delete on public.settings, public.teachers, public.classes, public.materials, public.students, public.submissions to authenticated;

-- Audio / video files for listening tasks --------------------------------
insert into storage.buckets (id, name, public) values ('audio', 'audio', true)
  on conflict (id) do nothing;

drop policy if exists audio_teacher_insert on storage.objects;
create policy audio_teacher_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audio' and public.is_teacher());
drop policy if exists audio_teacher_change on storage.objects;
create policy audio_teacher_change on storage.objects for update to authenticated
  using (bucket_id = 'audio' and public.is_teacher());
drop policy if exists audio_teacher_delete on storage.objects;
create policy audio_teacher_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audio' and public.is_teacher());

-- Exam pages: each page of an uploaded exam PDF, as a picture. Students see only the pages of the exam's parts.
insert into storage.buckets (id, name, public) values ('pages', 'pages', true)
  on conflict (id) do nothing;

drop policy if exists pages_teacher_insert on storage.objects;
create policy pages_teacher_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pages' and public.is_teacher());
drop policy if exists pages_teacher_change on storage.objects;
create policy pages_teacher_change on storage.objects for update to authenticated
  using (bucket_id = 'pages' and public.is_teacher());
drop policy if exists pages_teacher_delete on storage.objects;
create policy pages_teacher_delete on storage.objects for delete to authenticated
  using (bucket_id = 'pages' and public.is_teacher());
