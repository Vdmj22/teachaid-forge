-- Phase 1 stabilization:
-- 1) Reconcile 0012 RLS hardening (parent multi-board overlap, staff PII isolation, report/paper constraints, favorite_questions).
-- 2) Case-insensitive subject checks in can_read_subject / can_write_questions.
-- 3) Add composite/GIN/partial indexes on questions and saved_papers.
-- 4) Auto-expire stale Telegram 'processing' session locks (> 3 minutes) to prevent chat deadlocks.

-- 1. Parent read helper: handle comma/semicolon/slash/pipe-separated boards cleanly via array overlap.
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
        OR (
          string_to_array(lower(regexp_replace(trim(COALESCE(_board, '')), '\s*[,;/|]+\s*', ',', 'g')), ',')
          &&
          string_to_array(lower(regexp_replace(trim(m.assigned_board), '\s*[,;/|]+\s*', ',', 'g')), ',')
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

-- 2. Case-insensitive subject access helpers for teachers/admins.
CREATE OR REPLACE FUNCTION public.can_read_subject(_school uuid, _subject text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_members
    WHERE school_id = _school
      AND user_id = auth.uid()
      AND status = 'active'
      AND role::text <> 'parent'
      AND (
        role::text = 'admin'
        OR cardinality(subjects) = 0
        OR EXISTS (
          SELECT 1
          FROM unnest(subjects) AS s
          WHERE lower(trim(s)) = lower(trim(COALESCE(_subject, '')))
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_write_questions(_school uuid, _subject text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_members
    WHERE school_id = _school
      AND user_id = auth.uid()
      AND status = 'active'
      AND role::text <> 'parent'
      AND (
        role::text = 'admin'
        OR (
          can_ingest = true
          AND (
            cardinality(subjects) = 0
            OR EXISTS (
              SELECT 1
              FROM unnest(subjects) AS s
              WHERE lower(trim(s)) = lower(trim(COALESCE(_subject, '')))
            )
          )
        )
      )
  );
$$;

-- Lock down EXECUTE permissions on security-definer helpers.
REVOKE EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.is_school_member(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_school_member(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_school_admin(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.is_school_admin(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.can_read_subject(uuid, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_read_subject(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.can_write_questions(uuid, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_write_questions(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_teacher_used_question_ids(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_teacher_used_question_ids(uuid) TO authenticated;

-- 3. Reconcile hardened RLS policies from 0008 and 0012_fix_rls_parent_access_and_favorites.sql.
DROP POLICY IF EXISTS "Parents read assigned questions" ON public.questions;
CREATE POLICY "Parents read assigned questions" ON public.questions
  FOR SELECT TO authenticated
  USING (public.can_parent_read_question(school_id, class_level, board, subject));

DROP POLICY IF EXISTS "Members add questions" ON public.questions;
DROP POLICY IF EXISTS "Allowed staff add questions" ON public.questions;
CREATE POLICY "Allowed staff add questions" ON public.questions
  FOR INSERT TO authenticated
  WITH CHECK (public.can_write_questions(school_id, subject) AND created_by = auth.uid());

DROP POLICY IF EXISTS "Members edit questions" ON public.questions;
DROP POLICY IF EXISTS "Allowed staff edit questions" ON public.questions;
CREATE POLICY "Allowed staff edit questions" ON public.questions
  FOR UPDATE TO authenticated
  USING (public.can_write_questions(school_id, subject))
  WITH CHECK (public.can_write_questions(school_id, subject));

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

DROP POLICY IF EXISTS "Members send reports" ON public.school_reports;
CREATE POLICY "Members send reports" ON public.school_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_school_member(school_id)
    AND user_id = auth.uid()
  );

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

-- Ensure favorite_questions table, indexes, and strict policies exist.
CREATE TABLE IF NOT EXISTS public.favorite_questions (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS favorite_questions_school_user_idx
  ON public.favorite_questions (school_id, user_id);
CREATE INDEX IF NOT EXISTS favorite_questions_question_idx
  ON public.favorite_questions (question_id);

GRANT SELECT, INSERT, DELETE ON public.favorite_questions TO authenticated;
GRANT ALL ON public.favorite_questions TO service_role;
ALTER TABLE public.favorite_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own favorites" ON public.favorite_questions;
CREATE POLICY "Users read own favorites" ON public.favorite_questions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.is_school_member(school_id));

DROP POLICY IF EXISTS "Users add own favorites" ON public.favorite_questions;
CREATE POLICY "Users add own favorites" ON public.favorite_questions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND public.is_school_member(school_id)
    AND EXISTS (
      SELECT 1 FROM public.questions q
      WHERE q.id = question_id
        AND q.school_id = favorite_questions.school_id
    )
  );

DROP POLICY IF EXISTS "Users remove own favorites" ON public.favorite_questions;
CREATE POLICY "Users remove own favorites" ON public.favorite_questions
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.is_school_member(school_id));

-- 4. High-cardinality filter & legacy diagram indexes for questions & saved_papers.
CREATE INDEX IF NOT EXISTS questions_school_syllabus_idx
  ON public.questions (school_id, subject, class_level, chapter_key);

CREATE INDEX IF NOT EXISTS questions_school_meta_idx
  ON public.questions (school_id, marks, difficulty, question_type);

CREATE INDEX IF NOT EXISTS questions_legacy_diagrams_idx
  ON public.questions (school_id, id)
  WHERE diagram_data_url IS NOT NULL AND diagram_mime_type IS NULL;

CREATE INDEX IF NOT EXISTS questions_tags_gin_idx
  ON public.questions USING GIN (tags);

CREATE INDEX IF NOT EXISTS saved_papers_school_author_idx
  ON public.saved_papers (school_id, created_by, created_at DESC);

-- 5. Auto-expire stale Telegram 'processing' session locks older than 3 minutes.
CREATE OR REPLACE FUNCTION public.queue_telegram_file(
  _chat bigint,
  _message bigint,
  _file text,
  _mime text,
  _size bigint,
  _caption text DEFAULT '',
  _username text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s public.telegram_sessions%ROWTYPE;
  linked_school uuid;
  n integer;
  total bigint;
  created boolean := false;
BEGIN
  PERFORM pg_advisory_xact_lock(_chat);
  SELECT school_id INTO linked_school FROM public.telegram_links WHERE chat_id = _chat;
  IF linked_school IS NULL THEN RAISE EXCEPTION 'Link your school first.'; END IF;
  IF _mime NOT IN ('image/jpeg','image/png','image/webp','application/pdf') OR length(_file) = 0 OR _size < 0 THEN
    RAISE EXCEPTION 'Send a JPEG, PNG, WebP image or PDF.';
  END IF;
  IF _size > 15728640 THEN RAISE EXCEPTION 'Upload limit is 15 MB. Please split the file.'; END IF;

  SELECT ts.* INTO s
  FROM public.telegram_sessions ts
  JOIN public.telegram_session_files f ON f.session_id = ts.id
  WHERE ts.chat_id = _chat AND f.message_id = _message
  LIMIT 1;
  IF s.id IS NOT NULL THEN
    RETURN jsonb_build_object('session', to_jsonb(s), 'duplicate', true, 'created', false);
  END IF;

  UPDATE public.telegram_sessions
  SET status = 'failed',
      error_message = COALESCE(NULLIF(error_message, ''), 'Processing timed out. Send /reset or resend your files.')
  WHERE chat_id = _chat
    AND status = 'processing'
    AND COALESCE(updated_at, created_at) < now() - interval '3 minutes';

  IF EXISTS(SELECT 1 FROM public.telegram_sessions WHERE chat_id = _chat AND status = 'processing') THEN
    RAISE EXCEPTION 'Your previous upload is still processing. Please wait (or send /reset to clear).';
  END IF;

  SELECT * INTO s
  FROM public.telegram_sessions
  WHERE chat_id = _chat
    AND school_id = linked_school
    AND status IN ('awaiting_course','awaiting_class','awaiting_subject','awaiting_semester','awaiting_mode','awaiting_upload')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF s.id IS NULL THEN
    INSERT INTO public.telegram_sessions(school_id, chat_id, telegram_username, input_text, status)
    VALUES(linked_school, _chat, _username, _caption, 'awaiting_course')
    RETURNING * INTO s;
    created := true;
  END IF;

  SELECT count(*), coalesce(sum(file_size), 0) INTO n, total
  FROM public.telegram_session_files
  WHERE session_id = s.id;
  IF n >= 10 THEN RAISE EXCEPTION 'Maximum 10 images per batch. Send /done, then start another batch.'; END IF;
  IF n > 0 AND (_mime = 'application/pdf' OR EXISTS(SELECT 1 FROM public.telegram_session_files WHERE session_id = s.id AND mime_type = 'application/pdf')) THEN
    RAISE EXCEPTION 'Send one PDF or up to 10 images per batch, not both.';
  END IF;
  IF total + _size > 15728640 THEN
    RAISE EXCEPTION 'Combined upload limit is 15 MB. Send /done, then start another batch.';
  END IF;

  INSERT INTO public.telegram_session_files(session_id, message_id, file_id, mime_type, file_size)
  VALUES(s.id, _message, _file, _mime, _size);

  UPDATE public.telegram_sessions
  SET file_id = coalesce(file_id, _file),
      file_mime = coalesce(file_mime, _mime),
      input_text = CASE WHEN NOT created AND length(trim(_caption)) > 0 THEN concat_ws(E'\n', nullif(input_text, ''), _caption) ELSE input_text END,
      status = CASE WHEN status = 'awaiting_mode' THEN 'awaiting_upload' ELSE status END
  WHERE id = s.id
  RETURNING * INTO s;

  RETURN jsonb_build_object('session', to_jsonb(s), 'count', n + 1, 'created', created, 'duplicate', false);
END $$;

REVOKE ALL ON FUNCTION public.queue_telegram_file(bigint,bigint,text,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_telegram_file(bigint,bigint,text,text,bigint,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_telegram_upload(_chat bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE s public.telegram_sessions%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(_chat);

  UPDATE public.telegram_sessions
  SET status = 'failed',
      error_message = COALESCE(NULLIF(error_message, ''), 'Processing timed out. Send /reset or resend your files.')
  WHERE chat_id = _chat
    AND status = 'processing'
    AND COALESCE(updated_at, created_at) < now() - interval '3 minutes';

  SELECT * INTO s
  FROM public.telegram_sessions
  WHERE chat_id = _chat AND status = 'awaiting_upload'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF s.id IS NULL OR s.file_id IS NULL OR s.course = '' OR s.class_level = '' OR s.subject = '' THEN
    RETURN NULL;
  END IF;

  UPDATE public.telegram_sessions SET status = 'processing' WHERE id = s.id RETURNING * INTO s;
  RETURN to_jsonb(s);
END $$;

REVOKE ALL ON FUNCTION public.claim_telegram_upload(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_upload(bigint) TO service_role;
