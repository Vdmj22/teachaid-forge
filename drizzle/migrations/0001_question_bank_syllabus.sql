ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS topic text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS subtopic text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS syllabus text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS chapter_key text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS answer text,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS import_batch text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE public.syllabus_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  board text NOT NULL,
  class_level text NOT NULL,
  subject text NOT NULL,
  session text NOT NULL DEFAULT '',
  number integer NOT NULL DEFAULT 0,
  name text NOT NULL,
  topics text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.syllabus_chapters TO authenticated;
GRANT ALL ON public.syllabus_chapters TO service_role;
ALTER TABLE public.syllabus_chapters ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read chapters" ON public.syllabus_chapters FOR SELECT TO authenticated USING (public.is_school_member(school_id));
CREATE POLICY "Admins add chapters" ON public.syllabus_chapters FOR INSERT TO authenticated WITH CHECK (public.is_school_admin(school_id));
CREATE POLICY "Admins edit chapters" ON public.syllabus_chapters FOR UPDATE TO authenticated USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id));
CREATE POLICY "Admins delete chapters" ON public.syllabus_chapters FOR DELETE TO authenticated USING (public.is_school_admin(school_id));

CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
begin new.updated_at = now(); return new; end $$;
CREATE TRIGGER questions_touch BEFORE UPDATE ON public.questions FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();