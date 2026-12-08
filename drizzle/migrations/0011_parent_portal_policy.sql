-- Parent portal policy: per-parent assigned class/board/child metadata, school logo,
-- immutable parent worksheets (RLS), and safe teacher-used ID lookup without exposing teacher papers.

ALTER TABLE public.school_members
  ADD COLUMN IF NOT EXISTS assigned_class text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_board text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS child_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS signed_by text NOT NULL DEFAULT 'Mathematics by Ved Sir',
  ADD COLUMN IF NOT EXISTS exclude_teacher_used boolean NOT NULL DEFAULT true;

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS logo_data_url text;

-- 0008_harden_rls_and_telegram.sql uses column-level SELECT grants on public.schools
-- to hide telegram_code, so explicitly grant SELECT/UPDATE on logo_data_url.
GRANT SELECT (logo_data_url) ON public.schools TO authenticated;
GRANT UPDATE (logo_data_url) ON public.schools TO authenticated;

-- Tighten saved_papers UPDATE policy: parents can INSERT (auto-save) and SELECT their own
-- worksheets, but cannot modify or delete them once generated.
DROP POLICY IF EXISTS "Authors or admins update papers" ON public.saved_papers;
CREATE POLICY "Authors or admins update papers" ON public.saved_papers
  FOR UPDATE TO authenticated
  USING (
    public.is_school_admin(school_id)
    OR (
      public.is_school_member(school_id)
      AND created_by = auth.uid()
      AND NOT EXISTS (
        SELECT 1 FROM public.school_members m
        WHERE m.school_id = saved_papers.school_id
          AND m.user_id = auth.uid()
          AND m.role = 'parent'
          AND m.status = 'active'
      )
    )
  )
  WITH CHECK (
    public.is_school_admin(school_id)
    OR (
      public.is_school_member(school_id)
      AND created_by = auth.uid()
      AND NOT EXISTS (
        SELECT 1 FROM public.school_members m
        WHERE m.school_id = saved_papers.school_id
          AND m.user_id = auth.uid()
          AND m.role = 'parent'
          AND m.status = 'active'
      )
    )
  );

-- Allow admins to update their school's logo_data_url.
DROP POLICY IF EXISTS "Admins update school" ON public.schools;
CREATE POLICY "Admins update school" ON public.schools
  FOR UPDATE TO authenticated
  USING (public.is_school_admin(id))
  WITH CHECK (public.is_school_admin(id));

-- Returns an unordered deduplicated list of question IDs used in teacher/admin saved papers
-- for a school, so parents with exclude_teacher_used=true avoid those questions without
-- ever reading teacher/admin paper titles, configs, or question order.
CREATE OR REPLACE FUNCTION public.get_teacher_used_question_ids(_school uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(DISTINCT qid), ARRAY[]::text[])
  FROM public.saved_papers sp
  JOIN public.school_members author
    ON author.school_id = sp.school_id
   AND author.user_id = sp.created_by
   AND author.role <> 'parent'
  CROSS JOIN LATERAL jsonb_each(sp.sections) AS sec(k, v)
  CROSS JOIN LATERAL jsonb_array_elements_text(sec.v) AS qid
  WHERE sp.school_id = _school
    AND public.is_school_member(_school);
$$;

GRANT EXECUTE ON FUNCTION public.get_teacher_used_question_ids(uuid) TO authenticated;
