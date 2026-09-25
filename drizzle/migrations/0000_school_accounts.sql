create type public.school_role as enum ('admin', 'teacher');

create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique default upper(substr(md5(random()::text), 1, 8)),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
grant select, update on public.schools to authenticated;
grant all on public.schools to service_role;
alter table public.schools enable row level security;

create table public.school_members (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null unique,
  email text,
  role public.school_role not null default 'teacher',
  created_at timestamptz not null default now()
);
grant select, update, delete on public.school_members to authenticated;
grant all on public.school_members to service_role;
alter table public.school_members enable row level security;

create table public.school_invites (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  email text not null,
  role public.school_role not null default 'teacher',
  created_at timestamptz not null default now(),
  unique (school_id, email)
);
grant select, insert, delete on public.school_invites to authenticated;
grant all on public.school_invites to service_role;
alter table public.school_invites enable row level security;

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  created_by uuid not null default auth.uid(),
  content text not null,
  options jsonb not null default '[]'::jsonb,
  figure_description text not null default '',
  subject text not null default '',
  class_level text not null default '',
  board text not null default '',
  year text not null default '',
  chapter text not null default '',
  marks integer not null default 1,
  difficulty text not null default 'Medium',
  question_type text not null default 'Short Answer',
  solution text,
  diagram_data_url text,
  diagram_mime_type text,
  created_at timestamptz not null default now()
);
create index questions_school_idx on public.questions(school_id, created_at desc);
grant select, insert, update, delete on public.questions to authenticated;
grant all on public.questions to service_role;
alter table public.questions enable row level security;

create or replace function public.is_school_member(_school uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.school_members where school_id = _school and user_id = auth.uid())
$$;

create or replace function public.is_school_admin(_school uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.school_members where school_id = _school and user_id = auth.uid() and role = 'admin')
$$;

create policy "Members view school" on public.schools for select to authenticated using (public.is_school_member(id));
create policy "Admins update school" on public.schools for update to authenticated using (public.is_school_admin(id));

create policy "Members view staff" on public.school_members for select to authenticated using (public.is_school_member(school_id));
create policy "Admins change roles" on public.school_members for update to authenticated using (public.is_school_admin(school_id) and user_id <> auth.uid());
create policy "Admins remove staff" on public.school_members for delete to authenticated using (public.is_school_admin(school_id) and user_id <> auth.uid());

create policy "Admins view invites" on public.school_invites for select to authenticated using (public.is_school_admin(school_id));
create policy "Admins create invites" on public.school_invites for insert to authenticated with check (public.is_school_admin(school_id));
create policy "Admins delete invites" on public.school_invites for delete to authenticated using (public.is_school_admin(school_id));

create policy "Members read questions" on public.questions for select to authenticated using (public.is_school_member(school_id));
create policy "Members add questions" on public.questions for insert to authenticated with check (public.is_school_member(school_id) and created_by = auth.uid());
create policy "Members edit questions" on public.questions for update to authenticated using (public.is_school_member(school_id)) with check (public.is_school_member(school_id));
create policy "Admins delete questions" on public.questions for delete to authenticated using (public.is_school_admin(school_id));

create or replace function public.create_school(_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from school_members where user_id = auth.uid()) then raise exception 'You already belong to a school'; end if;
  if length(trim(coalesce(_name,''))) < 2 then raise exception 'Enter a school name'; end if;
  insert into schools (name, created_by) values (trim(_name), auth.uid()) returning id into _id;
  insert into school_members (school_id, user_id, email, role) values (_id, auth.uid(), auth.jwt()->>'email', 'admin');
  return _id;
end $$;

create or replace function public.join_school(_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from school_members where user_id = auth.uid()) then raise exception 'You already belong to a school'; end if;
  select id into _id from schools where join_code = upper(trim(_code));
  if _id is null then raise exception 'That join code was not found'; end if;
  insert into school_members (school_id, user_id, email, role) values (_id, auth.uid(), auth.jwt()->>'email', 'teacher');
  return _id;
end $$;

create or replace function public.accept_invite()
returns uuid language plpgsql security definer set search_path = public as $$
declare _inv record;
begin
  if auth.uid() is null then return null; end if;
  if exists (select 1 from school_members where user_id = auth.uid()) then return null; end if;
  select * into _inv from school_invites where lower(email) = lower(auth.jwt()->>'email') order by created_at limit 1;
  if _inv is null then return null; end if;
  insert into school_members (school_id, user_id, email, role) values (_inv.school_id, auth.uid(), auth.jwt()->>'email', _inv.role);
  delete from school_invites where lower(email) = lower(auth.jwt()->>'email');
  return _inv.school_id;
end $$;

revoke execute on function public.create_school(text), public.join_school(text), public.accept_invite() from anon, public;
grant execute on function public.create_school(text), public.join_school(text), public.accept_invite() to authenticated;
grant execute on function public.is_school_member(uuid), public.is_school_admin(uuid) to authenticated;