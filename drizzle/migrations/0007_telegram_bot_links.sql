ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS telegram_code text NOT NULL DEFAULT upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));

CREATE TABLE public.telegram_links (
  chat_id bigint PRIMARY KEY,
  school_id uuid NOT NULL,
  telegram_username text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, DELETE ON public.telegram_links TO authenticated;
GRANT ALL ON public.telegram_links TO service_role;
ALTER TABLE public.telegram_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "School admins view telegram links" ON public.telegram_links FOR SELECT TO authenticated USING (public.is_school_admin(school_id));
CREATE POLICY "School admins remove telegram links" ON public.telegram_links FOR DELETE TO authenticated USING (public.is_school_admin(school_id));