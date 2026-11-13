ALTER TYPE public.school_role ADD VALUE IF NOT EXISTS 'parent';

CREATE OR REPLACE FUNCTION public.can_read_subject(_school uuid, _subject text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = _school AND user_id = auth.uid() AND role::text <> 'parent'
      AND (role::text = 'admin' OR cardinality(subjects) = 0 OR _subject = ANY(subjects))
  )
$$;

CREATE OR REPLACE FUNCTION public.join_school_as(_code text, _role text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare _id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if _role not in ('teacher','parent') then raise exception 'Invalid role'; end if;
  if exists (select 1 from school_members where user_id = auth.uid()) then raise exception 'You already belong to a school'; end if;
  select id into _id from schools where join_code = upper(trim(_code));
  if _id is null then raise exception 'That join code was not found'; end if;
  insert into school_members (school_id, user_id, email, role, can_ingest)
    values (_id, auth.uid(), auth.jwt()->>'email', _role::school_role, _role = 'teacher');
  return _id;
end $$;
REVOKE EXECUTE ON FUNCTION public.join_school_as(text, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.join_school_as(text, text) TO authenticated;