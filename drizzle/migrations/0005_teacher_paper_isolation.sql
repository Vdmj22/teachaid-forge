DROP POLICY IF EXISTS "Members view saved papers" ON public.saved_papers;
DROP POLICY IF EXISTS "Admins or authors delete saved papers" ON public.saved_papers;
ALTER TABLE public.saved_papers ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
GRANT UPDATE ON public.saved_papers TO authenticated;
CREATE POLICY "Admins all, teachers own papers" ON public.saved_papers FOR SELECT TO authenticated
  USING (public.is_school_admin(school_id) OR (public.is_school_member(school_id) AND created_by = auth.uid()));
CREATE POLICY "Authors or admins update papers" ON public.saved_papers FOR UPDATE TO authenticated
  USING (public.is_school_admin(school_id) OR (public.is_school_member(school_id) AND created_by = auth.uid()))
  WITH CHECK (public.is_school_admin(school_id) OR (public.is_school_member(school_id) AND created_by = auth.uid()));
CREATE POLICY "Only admins delete papers" ON public.saved_papers FOR DELETE TO authenticated
  USING (public.is_school_admin(school_id));
CREATE TRIGGER saved_papers_touch BEFORE UPDATE ON public.saved_papers FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();