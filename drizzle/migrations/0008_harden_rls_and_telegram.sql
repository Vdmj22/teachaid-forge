-- Tighten question write permissions so parents and restricted teachers cannot insert/update questions.
CREATE OR REPLACE FUNCTION public.can_write_questions(_school uuid, _subject text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = _school
      AND user_id = auth.uid()
      AND status = 'active'
      AND role::text <> 'parent'
      AND (
        role::text = 'admin'
        OR (can_ingest = true AND (cardinality(subjects) = 0 OR _subject = ANY(subjects)))
      )
  )
$$;
REVOKE EXECUTE ON FUNCTION public.can_write_questions(uuid, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_write_questions(uuid, text) TO authenticated;

DROP POLICY IF EXISTS "Members add questions" ON public.questions;
CREATE POLICY "Allowed staff add questions" ON public.questions FOR INSERT TO authenticated
  WITH CHECK (public.can_write_questions(school_id, subject) AND created_by = auth.uid());

DROP POLICY IF EXISTS "Members edit questions" ON public.questions;
CREATE POLICY "Allowed staff edit questions" ON public.questions FOR UPDATE TO authenticated
  USING (public.can_write_questions(school_id, subject))
  WITH CHECK (public.can_write_questions(school_id, subject));

-- Restrict telegram_code on public.schools so non-admins and pending/rejected applicants cannot read it.
REVOKE SELECT ON public.schools FROM authenticated;
GRANT SELECT (id, name, join_code, created_by, created_at) ON public.schools TO authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS schools_telegram_code_uidx ON public.schools (telegram_code);

CREATE OR REPLACE FUNCTION public.get_school_telegram_code(_school uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT telegram_code FROM public.schools
  WHERE id = _school AND public.is_school_admin(_school)
$$;
REVOKE EXECUTE ON FUNCTION public.get_school_telegram_code(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_school_telegram_code(uuid) TO authenticated;

-- Ensure telegram_links cascades when a school is deleted.
DELETE FROM public.telegram_links tl
WHERE NOT EXISTS (SELECT 1 FROM public.schools s WHERE s.id = tl.school_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'telegram_links_school_id_fkey'
  ) THEN
    ALTER TABLE public.telegram_links
      ADD CONSTRAINT telegram_links_school_id_fkey
      FOREIGN KEY (school_id) REFERENCES public.schools(id) ON DELETE CASCADE;
  END IF;
END $$;
