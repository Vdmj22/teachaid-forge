create table public.saved_papers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  created_by uuid not null default auth.uid(),
  title text not null,
  kind text not null default 'paper',
  config jsonb not null,
  sections jsonb not null,
  created_at timestamptz not null default now()
);

grant select, insert, delete on public.saved_papers to authenticated;
grant all on public.saved_papers to service_role;

alter table public.saved_papers enable row level security;

create policy "Members view saved papers"
  on public.saved_papers for select
  to authenticated
  using (public.is_school_member(school_id));

create policy "Members save papers"
  on public.saved_papers for insert
  to authenticated
  with check (public.is_school_member(school_id) and created_by = auth.uid());

create policy "Admins or authors delete saved papers"
  on public.saved_papers for delete
  to authenticated
  using (public.is_school_admin(school_id) or created_by = auth.uid());

create index saved_papers_school_idx on public.saved_papers (school_id, created_at desc);