-- Feature 1 & 2: School Answer Key Visibility Policy + Lightweight Student Worksheet Lock
-- Safe, idempotent migration designed for minimal DB footprint (question_ids only + max 25 completed per student).

-- 1. School-level Answer Key Visibility Policy
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS answer_key_policy text NOT NULL DEFAULT 'allow_all';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'schools_answer_key_policy_check'
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_answer_key_policy_check
      CHECK (answer_key_policy IN ('allow_all', 'parents_only', 'staff_only'));
  END IF;
END $$;

-- 2. Optional hashed 4-digit Student PIN on parent membership rows (never plaintext)
ALTER TABLE public.school_members
  ADD COLUMN IF NOT EXISTS student_pin_hash text;

-- Helper: true when caller is an active teacher or admin of the school
CREATE OR REPLACE FUNCTION public.is_school_staff(_school uuid)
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
      AND m.role::text IN ('admin', 'teacher')
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_school_staff(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_school_staff(uuid) TO authenticated, service_role;

-- Tightly scoped RPC allowing a parent to update ONLY their own child_name and student_pin_hash
-- without widening school_members UPDATE RLS (protects role/status/assigned_class/subjects).
CREATE OR REPLACE FUNCTION public.update_parent_student_profile(
  _child_name text,
  _pin_hash text DEFAULT NULL,
  _clear_pin boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _clean_name text := left(trim(COALESCE(_child_name, '')), 120);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.school_members
  SET
    child_name = CASE WHEN _clean_name <> '' THEN _clean_name ELSE child_name END,
    student_pin_hash = CASE
      WHEN _clear_pin THEN NULL
      WHEN _pin_hash IS NOT NULL AND trim(_pin_hash) <> '' THEN left(trim(_pin_hash), 128)
      ELSE student_pin_hash
    END
  WHERE user_id = auth.uid()
    AND role::text = 'parent'
    AND status = 'active';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.update_parent_student_profile(text, text, boolean) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.update_parent_student_profile(text, text, boolean) TO authenticated, service_role;

-- 3. Lightweight Student Worksheets table (stores question_ids only — no full content/diagrams)
CREATE TABLE IF NOT EXISTS public.student_worksheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  parent_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_name text NOT NULL DEFAULT 'Student',
  title text NOT NULL DEFAULT 'Practice Worksheet',
  class_level text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  board text NOT NULL DEFAULT '',
  total_marks integer NOT NULL DEFAULT 0,
  question_ids uuid[] NOT NULL DEFAULT '{}',
  include_answer_key boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS student_worksheets_school_status_idx
  ON public.student_worksheets (school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS student_worksheets_parent_status_idx
  ON public.student_worksheets (parent_user_id, status, created_at DESC);

ALTER TABLE public.student_worksheets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_worksheets_select ON public.student_worksheets;
CREATE POLICY student_worksheets_select ON public.student_worksheets
  FOR SELECT
  TO authenticated
  USING (
    (parent_user_id = auth.uid() AND public.is_school_member(school_id))
    OR public.is_school_staff(school_id)
  );

DROP POLICY IF EXISTS student_worksheets_insert ON public.student_worksheets;
CREATE POLICY student_worksheets_insert ON public.student_worksheets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    parent_user_id = auth.uid()
    AND public.is_school_member(school_id)
  );

DROP POLICY IF EXISTS student_worksheets_update ON public.student_worksheets;
CREATE POLICY student_worksheets_update ON public.student_worksheets
  FOR UPDATE
  TO authenticated
  USING (
    (parent_user_id = auth.uid() AND public.is_school_member(school_id))
    OR public.is_school_staff(school_id)
  )
  WITH CHECK (
    (parent_user_id = auth.uid() AND public.is_school_member(school_id))
    OR public.is_school_staff(school_id)
  );

DROP POLICY IF EXISTS student_worksheets_delete ON public.student_worksheets;
CREATE POLICY student_worksheets_delete ON public.student_worksheets
  FOR DELETE
  TO authenticated
  USING (
    (parent_user_id = auth.uid() AND public.is_school_member(school_id))
    OR public.is_school_staff(school_id)
  );

-- 4. Automatic pruning trigger: retain ONLY the latest 25 completed ('done') records per student
CREATE OR REPLACE FUNCTION public.prune_completed_student_worksheets()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'done' THEN
    DELETE FROM public.student_worksheets
    WHERE id IN (
      SELECT id
      FROM public.student_worksheets
      WHERE school_id = NEW.school_id
        AND parent_user_id = NEW.parent_user_id
        AND status = 'done'
      ORDER BY COALESCE(completed_at, created_at) DESC, id DESC
      OFFSET 25
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prune_completed_student_worksheets ON public.student_worksheets;
CREATE TRIGGER trg_prune_completed_student_worksheets
  AFTER INSERT OR UPDATE OF status ON public.student_worksheets
  FOR EACH ROW
  EXECUTE FUNCTION public.prune_completed_student_worksheets();
