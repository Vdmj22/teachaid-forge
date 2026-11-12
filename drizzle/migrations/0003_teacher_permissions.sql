ALTER TABLE public.school_members
  ADD COLUMN subjects text[] NOT NULL DEFAULT '{}',
  ADD COLUMN can_ingest boolean NOT NULL DEFAULT true,
  ADD COLUMN can_bank boolean NOT NULL DEFAULT false,
  ADD COLUMN can_slides boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.can_read_subject(_school uuid, _subject text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = _school AND user_id = auth.uid()
      AND (role = 'admin' OR cardinality(subjects) = 0 OR _subject = ANY(subjects))
  )
$$;

DROP POLICY "Members read questions" ON public.questions;
CREATE POLICY "Members read allowed subjects" ON public.questions FOR SELECT TO authenticated
  USING (public.can_read_subject(school_id, subject));