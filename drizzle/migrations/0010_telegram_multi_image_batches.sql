CREATE TABLE public.telegram_session_files (
 session_id uuid NOT NULL REFERENCES public.telegram_sessions(id) ON DELETE CASCADE,
 message_id bigint NOT NULL,
 file_id text NOT NULL,
 mime_type text NOT NULL,
 file_size bigint NOT NULL DEFAULT 0,
 PRIMARY KEY (session_id, message_id)
);
GRANT ALL ON public.telegram_session_files TO service_role;
ALTER TABLE public.telegram_session_files ENABLE ROW LEVEL SECURITY;
CREATE POLICY telegram_files_service_only ON public.telegram_session_files FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE OR REPLACE FUNCTION public.queue_telegram_file(_chat bigint, _message bigint, _file text, _mime text, _size bigint, _caption text DEFAULT '', _username text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.telegram_sessions%ROWTYPE; linked_school uuid; n integer; total bigint; created boolean := false;
BEGIN
 PERFORM pg_advisory_xact_lock(_chat);
 SELECT school_id INTO linked_school FROM public.telegram_links WHERE chat_id = _chat;
 IF linked_school IS NULL THEN RAISE EXCEPTION 'Link your school first.'; END IF;
 IF _mime NOT IN ('image/jpeg','image/png','image/webp','application/pdf') OR length(_file) = 0 OR _size < 0 THEN RAISE EXCEPTION 'Send a JPEG, PNG, WebP image or PDF.'; END IF;
 IF _size > 15728640 THEN RAISE EXCEPTION 'Upload limit is 15 MB. Please split the file.'; END IF;
 SELECT ts.* INTO s FROM public.telegram_sessions ts JOIN public.telegram_session_files f ON f.session_id=ts.id WHERE ts.chat_id=_chat AND f.message_id=_message LIMIT 1;
 IF s.id IS NOT NULL THEN RETURN jsonb_build_object('session',to_jsonb(s),'duplicate',true,'created',false); END IF;
 IF EXISTS(SELECT 1 FROM public.telegram_sessions WHERE chat_id=_chat AND status='processing') THEN RAISE EXCEPTION 'Your previous upload is still processing. Please wait before sending more files.'; END IF;
 SELECT * INTO s FROM public.telegram_sessions WHERE chat_id=_chat AND school_id=linked_school AND status IN ('awaiting_course','awaiting_class','awaiting_subject','awaiting_semester','awaiting_mode','awaiting_upload') ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF s.id IS NULL THEN
 INSERT INTO public.telegram_sessions(school_id,chat_id,telegram_username,input_text,status) VALUES(linked_school,_chat,_username,_caption,'awaiting_course') RETURNING * INTO s;
 created := true;
 END IF;
 SELECT count(*),coalesce(sum(file_size),0) INTO n,total FROM public.telegram_session_files WHERE session_id=s.id;
 IF n >= 10 THEN RAISE EXCEPTION 'Maximum 10 images per batch. Send /done, then start another batch.'; END IF;
 IF n > 0 AND (_mime='application/pdf' OR EXISTS(SELECT 1 FROM public.telegram_session_files WHERE session_id=s.id AND mime_type='application/pdf')) THEN RAISE EXCEPTION 'Send one PDF or up to 10 images per batch, not both.'; END IF;
 IF total + _size > 15728640 THEN RAISE EXCEPTION 'Combined upload limit is 15 MB. Send /done, then start another batch.'; END IF;
 INSERT INTO public.telegram_session_files(session_id,message_id,file_id,mime_type,file_size) VALUES(s.id,_message,_file,_mime,_size);
 UPDATE public.telegram_sessions SET file_id=coalesce(file_id,_file),file_mime=coalesce(file_mime,_mime),input_text=CASE WHEN NOT created AND length(trim(_caption))>0 THEN concat_ws(E'\n',nullif(input_text,''),_caption) ELSE input_text END,status=CASE WHEN status='awaiting_mode' THEN 'awaiting_upload' ELSE status END WHERE id=s.id RETURNING * INTO s;
 RETURN jsonb_build_object('session',to_jsonb(s),'count',n+1,'created',created,'duplicate',false);
END $$;
REVOKE ALL ON FUNCTION public.queue_telegram_file(bigint,bigint,text,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.queue_telegram_file(bigint,bigint,text,text,bigint,text,text) TO service_role;
CREATE OR REPLACE FUNCTION public.claim_telegram_upload(_chat bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.telegram_sessions%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(_chat);
 SELECT * INTO s FROM public.telegram_sessions WHERE chat_id=_chat AND status='awaiting_upload' ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF s.id IS NULL OR s.file_id IS NULL OR s.course='' OR s.class_level='' OR s.subject='' THEN RETURN NULL; END IF;
 UPDATE public.telegram_sessions SET status='processing' WHERE id=s.id RETURNING * INTO s;
 RETURN to_jsonb(s);
END $$;
REVOKE ALL ON FUNCTION public.claim_telegram_upload(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_telegram_upload(bigint) TO service_role;