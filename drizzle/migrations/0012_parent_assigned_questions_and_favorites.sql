CREATE OR REPLACE FUNCTION public.can_parent_read_question(_school uuid, _class text, _board text, _subject text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS (SELECT 1 FROM public.school_members m WHERE m.school_id = _school AND m.user_id = auth.uid() AND m.status = 'active' AND m.role::text = 'parent'
 AND trim(m.assigned_class) <> '' AND trim(m.assigned_board) <> ''
 AND regexp_replace(lower(trim(m.assigned_class)), '^class\s*', '') = regexp_replace(lower(trim(COALESCE(_class, ''))), '^class\s*', '')
 AND (lower(trim(m.assigned_board)) = 'all' OR lower(trim(COALESCE(_board, ''))) = ANY(string_to_array(lower(regexp_replace(trim(m.assigned_board), '\s*,\s*', ',', 'g')), ',')))
 AND (cardinality(m.subjects) = 0 OR EXISTS (SELECT 1 FROM unnest(m.subjects) AS s WHERE lower(trim(s)) = lower(trim(COALESCE(_subject, ''))))));
$$;
REVOKE EXECUTE ON FUNCTION public.can_parent_read_question(uuid,text,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.can_parent_read_question(uuid,text,text,text) TO authenticated,service_role;
DROP POLICY IF EXISTS "Parents read assigned questions" ON public.questions;
CREATE POLICY "Parents read assigned questions" ON public.questions FOR SELECT TO authenticated USING (public.can_parent_read_question(school_id,class_level,board,subject));
CREATE TABLE IF NOT EXISTS public.favorite_questions (user_id uuid NOT NULL,school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(user_id,question_id));
GRANT SELECT,INSERT,DELETE ON public.favorite_questions TO authenticated;
GRANT ALL ON public.favorite_questions TO service_role;
ALTER TABLE public.favorite_questions ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS favorite_questions_school_user_idx ON public.favorite_questions(school_id,user_id);
CREATE INDEX IF NOT EXISTS favorite_questions_question_idx ON public.favorite_questions(question_id);
DROP POLICY IF EXISTS "Users read own favorites" ON public.favorite_questions;
CREATE POLICY "Users read own favorites" ON public.favorite_questions FOR SELECT TO authenticated USING (user_id=(select auth.uid()) AND public.is_school_member(school_id));
DROP POLICY IF EXISTS "Users add own favorites" ON public.favorite_questions;
CREATE POLICY "Users add own favorites" ON public.favorite_questions FOR INSERT TO authenticated WITH CHECK (user_id=(select auth.uid()) AND public.is_school_member(school_id) AND EXISTS (SELECT 1 FROM public.questions q WHERE q.id=question_id AND q.school_id=favorite_questions.school_id));
DROP POLICY IF EXISTS "Users remove own favorites" ON public.favorite_questions;
CREATE POLICY "Users remove own favorites" ON public.favorite_questions FOR DELETE TO authenticated USING (user_id=(select auth.uid()) AND public.is_school_member(school_id));