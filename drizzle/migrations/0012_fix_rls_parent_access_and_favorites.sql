-- Fix Parent Portal question visibility, harden RLS policies, and add per-user favorites.

-- 1. Allow active parents to read ONLY questions matching their assigned class, board, and subjects.
CREATE OR REPLACE FUNCTION public.can_parent_read_question(
  _school uuid,
  _class text,
  _board text,
  _subject text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_members m
    WHERE m.school_id = _school
      AND m.user_id = auth.uid()
      AND m.status = 'active'
      AND m.role::text = 'parent'
      AND trim(m.assigned_class) <> ''
      AND trim(m.assigned_board) <> ''
      AND regexp_replace(lower(trim(m.assigned_class)), '^class\s*', '') =
          regexp_replace(lower(trim(COALESCE(_class, ''))), '^class\s*', '')
      AND (
        lower(trim(m.assigned_board)) = 'all'
        OR lower(trim(COALESCE(_board, ''))) = ANY(
          string_to_array(lower(regexp_replace(trim(m.assigned_board), '\s*,\s*', ',', 'g')), ',')
        )
      )
      AND (
        cardinality(m.subjects) = 0
        OR EXISTS (
          SELECT 1
          FROM unnest(m.subjects) AS s
          WHERE lower(trim(s)) = lower(trim(COALESCE(_subject, '')))
        )
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) TO authenticated;

DROP POLICY IF EXISTS "Parents read assigned questions" ON public.questions;
CREATE POLICY "Parents read assigned questions" ON public.questions
  FOR SELECT TO authenticated
  USING (public.can_parent_read_question(school_id, class_level, board, subject));

-- 2. Prevent parents from reading other staff/parent PII in school_members.
DROP POLICY IF EXISTS "Members view staff" ON public.school_members;
CREATE POLICY "Members view staff" ON public.school_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_school_admin(school_id)
    OR (
      public.is_school_member(school_id)
      AND role::text <> 'parent'
      AND NOT EXISTS (
        SELECT 1 FROM public.school_members me
        WHERE me.school_id = school_members.school_id
          AND me.user_id = auth.uid()
          AND me.role::text = 'parent'
          AND me.status = 'active'
      )
    )
  );

-- 3. Restrict school_reports inserts to active school members only (not pending/rejected applicants).
DROP POLICY IF EXISTS "Members send reports" ON public.school_reports;
CREATE POLICY "Members send reports" ON public.school_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_school_member(school_id)
    AND user_id = auth.uid()
  );

-- 4. Restrict parent saved_papers inserts to kind = 'worksheet' only.
DROP POLICY IF EXISTS "Members save papers" ON public.saved_papers;
CREATE POLICY "Members save papers" ON public.saved_papers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_school_member(school_id)
    AND created_by = auth.uid()
    AND (
      kind = 'worksheet'
      OR NOT EXISTS (
        SELECT 1 FROM public.school_members me
        WHERE me.school_id = saved_papers.school_id
          AND me.user_id = auth.uid()
          AND me.role::text = 'parent'
          AND me.status = 'active'
      )
    )
  );

-- 5. Lock down EXECUTE grants on security-definer helper functions.
REVOKE EXECUTE ON FUNCTION public.is_school_member(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_school_member(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_school_admin(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_school_admin(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.can_read_subject(uuid, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_read_subject(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_teacher_used_question_ids(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_teacher_used_question_ids(uuid) TO authenticated;

-- 6. Per-user favorite questions (scoped to the user's active school).
CREATE TABLE IF NOT EXISTS public.favorite_questions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS favorite_questions_school_user_idx
  ON public.favorite_questions (school_id, user_id);

GRANT SELECT, INSERT, DELETE ON public.favorite_questions TO authenticated;
ALTER TABLE public.favorite_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own favorites" ON public.favorite_questions;
CREATE POLICY "Users read own favorites" ON public.favorite_questions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() AND public.is_school_member(school_id));

DROP POLICY IF EXISTS "Users add own favorites" ON public.favorite_questions;
CREATE POLICY "Users add own favorites" ON public.favorite_questions
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_school_member(school_id));

DROP POLICY IF EXISTS "Users remove own favorites" ON public.favorite_questions;
CREATE POLICY "Users remove own favorites" ON public.favorite_questions
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() AND public.is_school_member(school_id));
