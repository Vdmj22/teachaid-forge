ALTER TABLE public.school_members ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
ALTER TABLE public.school_members ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION public.is_school_member(_school uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.school_members WHERE school_id = _school AND user_id = auth.uid() AND status = 'active')
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin(_school uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.school_members WHERE school_id = _school AND user_id = auth.uid() AND role = 'admin' AND status = 'active')
$$;

CREATE OR REPLACE FUNCTION public.can_read_subject(_school uuid, _subject text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = _school AND user_id = auth.uid() AND status = 'active' AND role::text <> 'parent'
      AND (role::text = 'admin' OR cardinality(subjects) = 0 OR _subject = ANY(subjects))
  )
$$;

CREATE OR REPLACE FUNCTION public.my_school_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT school_id FROM public.school_members WHERE user_id = auth.uid() LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.my_school_id() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.my_school_id() TO authenticated;

CREATE POLICY "Users view own membership" ON public.school_members FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Users withdraw pending request" ON public.school_members FOR DELETE TO authenticated USING (user_id = auth.uid() AND status <> 'active');
CREATE POLICY "Applicants view their school" ON public.schools FOR SELECT TO authenticated USING (id = public.my_school_id());

CREATE OR REPLACE FUNCTION public.join_school_request(_code text, _role text, _subjects text[], _name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if _role not in ('teacher','parent') then raise exception 'Invalid role'; end if;
  if exists (select 1 from school_members where user_id = auth.uid()) then raise exception 'You already belong to a school'; end if;
  select id into _id from schools where join_code = upper(trim(_code));
  if _id is null then raise exception 'That join code was not found'; end if;
  insert into school_members (school_id, user_id, email, role, can_ingest, subjects, status, display_name)
    values (_id, auth.uid(), auth.jwt()->>'email', _role::school_role, _role = 'teacher',
            case when _role = 'teacher' then coalesce(_subjects, '{}') else '{}' end, 'pending', coalesce(trim(_name), ''));
  return _id;
end $$;
REVOKE EXECUTE ON FUNCTION public.join_school_request(text, text, text[], text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.join_school_request(text, text, text[], text) TO authenticated;

CREATE OR REPLACE FUNCTION public.join_school_as(_code text, _role text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.join_school_request(_code, _role, '{}', '')
$$;

CREATE OR REPLACE FUNCTION public.join_school(_code text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.join_school_request(_code, 'teacher', '{}', '')
$$;

CREATE TABLE public.school_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  email text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Other',
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_reports TO authenticated;
GRANT ALL ON public.school_reports TO service_role;
ALTER TABLE public.school_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members send reports" ON public.school_reports FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND school_id = public.my_school_id());
CREATE POLICY "Authors and admins read reports" ON public.school_reports FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_school_admin(school_id));
CREATE POLICY "Admins resolve reports" ON public.school_reports FOR UPDATE TO authenticated
  USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));
CREATE POLICY "Admins delete reports" ON public.school_reports FOR DELETE TO authenticated
  USING (public.is_school_admin(school_id));