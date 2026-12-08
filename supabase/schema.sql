-- =============================================================
-- LANDED — first 30 days in Taiwan (final project, progress check)
-- Five tables, as presented at the midterm:
--   landed_tasks     the content: both languages, the rule that
--                    decides who sees it, the deadline as an offset
--   landed_profiles  who you are, when you landed, your five answers
--   landed_progress  your checklist. Private to you.
--   landed_tips      senior students' tips. Approved before they show.
--   audit_log        reused from the imMBA site: every change is kept
--
-- Three roles: student · senior · staff (office). A visitor who is
-- not signed in can read the published tasks and nothing else.
-- =============================================================

-- -------------------------------------------------------------
-- 1. Profiles and roles
-- -------------------------------------------------------------
create table if not exists public.landed_profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  display_name text,
  role         text not null default 'student'
               check (role in ('student', 'senior', 'staff')),
  arrival_date date,                       -- the day you land: every deadline counts from here
  answers      jsonb not null default '{}'::jsonb,  -- the five questions
  onboarded_at timestamptz,
  created_at   timestamptz not null default now()
);

create or replace function public.is_landed_staff()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.landed_profiles
    where id = auth.uid() and role = 'staff'
  );
$$;

-- -------------------------------------------------------------
-- 2. Tasks — the content the office owns
--    audience: {} means everyone. {"visa":["resident"]} means the
--    task only appears to students who answered "resident".
--    due_offset_days: "15 days after entry", not a fixed date.
--    requires_task: the task you must finish first (the grey ones).
-- -------------------------------------------------------------
create table if not exists public.landed_tasks (
  id              uuid primary key default gen_random_uuid(),
  code            text unique not null,
  title_en        text not null,
  title_zh        text not null,
  body_en         text,
  body_zh         text,
  bring_en        text,                    -- what to take with you
  bring_zh        text,
  category        text not null default 'Settling in'
                  check (category in ('Immigration', 'University', 'Money',
                                      'Daily life', 'Health', 'Settling in')),
  due_offset_days integer not null default 7,
  is_legal        boolean not null default false,  -- hard legal deadline
  audience        jsonb not null default '{}'::jsonb,
  requires_task   text references public.landed_tasks (code) on delete set null,
  status          text not null default 'published'
                  check (status in ('draft', 'published')),
  verified_on     date not null default current_date,  -- "last checked" date
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

drop trigger if exists landed_tasks_touch on public.landed_tasks;
create trigger landed_tasks_touch before update on public.landed_tasks
  for each row execute function public.touch_updated_at();

-- -------------------------------------------------------------
-- 3. Progress — one row per student per task
-- -------------------------------------------------------------
create table if not exists public.landed_progress (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  task_code  text not null references public.landed_tasks (code) on delete cascade,
  due_date   date,
  status     text not null default 'todo' check (status in ('todo', 'done')),
  done_at    timestamptz,
  unique (user_id, task_code)
);

create index if not exists landed_progress_user_idx on public.landed_progress (user_id, due_date);

-- -------------------------------------------------------------
-- 4. Tips — written by senior students, approved by the office
-- -------------------------------------------------------------
create table if not exists public.landed_tips (
  id          uuid primary key default gen_random_uuid(),
  task_code   text not null references public.landed_tasks (code) on delete cascade,
  author_id   uuid not null references auth.users (id) on delete cascade,
  author_name text,
  body_en     text not null,
  status      text not null default 'pending'
              check (status in ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at  timestamptz not null default now()
);

-- -------------------------------------------------------------
-- 5. The three things the system does (slide 5 of the midterm)
--    a) it works out your dates   b) it locks what you cannot do yet
--    c) it saves every change
-- -------------------------------------------------------------

-- Does this task apply to the answers this student gave?
create or replace function public.landed_task_applies(p_audience jsonb, p_answers jsonb)
returns boolean
language plpgsql
immutable
as $$
declare k text;
begin
  if p_audience is null or p_audience = '{}'::jsonb then return true; end if;
  for k in select jsonb_object_keys(p_audience) loop
    if not (p_audience -> k) ? coalesce(p_answers ->> k, '~none~') then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- Answer the five questions → build the personal checklist.
-- Running it again regenerates the list and keeps what you already ticked.
create or replace function public.rpc_landed_onboard(p_arrival date, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me    uuid := auth.uid();
  added integer := 0;
  rec   public.landed_tasks;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if p_arrival is null then raise exception 'Tell us the day you land.'; end if;

  update public.landed_profiles
     set arrival_date = p_arrival, answers = coalesce(p_answers, '{}'::jsonb),
         onboarded_at = now()
   where id = me;

  -- tasks that no longer apply and are not done yet drop off the list
  delete from public.landed_progress pr
   where pr.user_id = me and pr.status = 'todo'
     and not exists (
       select 1 from public.landed_tasks lt
        where lt.code = pr.task_code and lt.status = 'published'
          and public.landed_task_applies(lt.audience, coalesce(p_answers, '{}'::jsonb))
     );

  for rec in select * from public.landed_tasks lt
              where lt.status = 'published'
                and public.landed_task_applies(lt.audience, coalesce(p_answers, '{}'::jsonb))
              order by lt.sort_order loop
    insert into public.landed_progress (user_id, task_code, due_date)
    values (me, rec.code, p_arrival + rec.due_offset_days)
    on conflict (user_id, task_code)
      do update set due_date = excluded.due_date;
    added := added + 1;
  end loop;

  return jsonb_build_object('tasks', added, 'arrival', p_arrival);
end;
$$;

-- Tick a task. The lock rule lives here, not in the screen:
-- you cannot finish a task whose prerequisite is still open.
create or replace function public.rpc_landed_tick(p_code text, p_done boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me   uuid := auth.uid();
  req  text;
  ok   boolean;
begin
  if me is null then raise exception 'Please sign in first.'; end if;

  select requires_task into req from public.landed_tasks where code = p_code;

  if p_done and req is not null then
    select (status = 'done') into ok from public.landed_progress
     where user_id = me and task_code = req;
    if not coalesce(ok, false) then
      raise exception 'Finish "%" first — this step needs it.', req;
    end if;
  end if;

  update public.landed_progress
     set status = case when p_done then 'done' else 'todo' end,
         done_at = case when p_done then now() else null end
   where user_id = me and task_code = p_code;

  if not found then raise exception 'That task is not on your checklist.'; end if;
  return jsonb_build_object('code', p_code, 'done', p_done);
end;
$$;

-- What the office sees: counts, never one student's private list.
create or replace function public.landed_task_stats()
returns table (task_code text, students integer, done integer)
language sql
security definer
set search_path = public
as $$
  select p.task_code,
         count(*)::integer,
         count(*) filter (where p.status = 'done')::integer
    from public.landed_progress p
   where public.is_landed_staff()
   group by p.task_code;
$$;

-- -------------------------------------------------------------
-- 6. Row level security
-- -------------------------------------------------------------
alter table public.landed_profiles enable row level security;
alter table public.landed_tasks    enable row level security;
alter table public.landed_progress enable row level security;
alter table public.landed_tips     enable row level security;

drop policy if exists "published tasks are public" on public.landed_tasks;
create policy "published tasks are public" on public.landed_tasks for select
  using (status = 'published' or public.is_landed_staff());

drop policy if exists "staff write tasks" on public.landed_tasks;
create policy "staff write tasks" on public.landed_tasks for all
  using (public.is_landed_staff()) with check (public.is_landed_staff());

drop policy if exists "read own landed profile" on public.landed_profiles;
create policy "read own landed profile" on public.landed_profiles for select
  using (id = auth.uid() or public.is_landed_staff());

drop policy if exists "update own landed profile" on public.landed_profiles;
create policy "update own landed profile" on public.landed_profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "staff set landed roles" on public.landed_profiles;
create policy "staff set landed roles" on public.landed_profiles for update
  using (public.is_landed_staff()) with check (public.is_landed_staff());

-- Your checklist is yours. Staff see counts through the function above.
drop policy if exists "progress is private" on public.landed_progress;
create policy "progress is private" on public.landed_progress for select
  using (user_id = auth.uid());

drop policy if exists "approved tips are public" on public.landed_tips;
create policy "approved tips are public" on public.landed_tips for select
  using (status = 'approved' or author_id = auth.uid() or public.is_landed_staff());

drop policy if exists "seniors write tips" on public.landed_tips;
create policy "seniors write tips" on public.landed_tips for insert
  with check (author_id = auth.uid() and exists (
    select 1 from public.landed_profiles
     where id = auth.uid() and role in ('senior', 'staff')
  ));

drop policy if exists "staff review tips" on public.landed_tips;
create policy "staff review tips" on public.landed_tips for update
  using (public.is_landed_staff()) with check (public.is_landed_staff());

-- -------------------------------------------------------------
-- 7. Every change is saved (reuses log_audit_any from the imMBA site)
-- -------------------------------------------------------------
drop trigger if exists landed_tasks_audit on public.landed_tasks;
create trigger landed_tasks_audit after insert or update or delete on public.landed_tasks
  for each row execute function public.log_audit_any();

drop trigger if exists landed_tips_audit on public.landed_tips;
create trigger landed_tips_audit after insert or update or delete on public.landed_tips
  for each row execute function public.log_audit_any();
