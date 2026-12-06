-- Track each Telegram bot session (guided Course -> Class -> Subject -> Semester flow + admin review log).
CREATE TABLE IF NOT EXISTS public.telegram_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  chat_id bigint NOT NULL,
  telegram_username text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'awaiting_course',
  input_text text NOT NULL DEFAULT '',
  file_id text,
  file_mime text,
  course text NOT NULL DEFAULT '',
  class_level text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  semester text NOT NULL DEFAULT '',
  import_batch text NOT NULL DEFAULT '',
  saved_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS telegram_sessions_school_idx
  ON public.telegram_sessions (school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS telegram_sessions_chat_status_idx
  ON public.telegram_sessions (chat_id, status, created_at DESC);

GRANT SELECT, UPDATE, DELETE ON public.telegram_sessions TO authenticated;
GRANT ALL ON public.telegram_sessions TO service_role;
ALTER TABLE public.telegram_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins view telegram sessions" ON public.telegram_sessions
  FOR SELECT TO authenticated USING (public.is_school_admin(school_id));
CREATE POLICY "Admins update telegram sessions" ON public.telegram_sessions
  FOR UPDATE TO authenticated USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));
CREATE POLICY "Admins delete telegram sessions" ON public.telegram_sessions
  FOR DELETE TO authenticated USING (public.is_school_admin(school_id));

CREATE TRIGGER telegram_sessions_touch BEFORE UPDATE ON public.telegram_sessions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
