-- Fast-loading & 100,000+ question scaling migration:
-- 1) Cursor pagination, delta-sync (updated_at), trigram text search, and duplicate hash indexes.
-- 2) Normalized multi-value token arrays + tsvector maintained automatically via trigger.
-- 3) RLS-respecting RPCs for instant school bank facet summaries, keyset-paged search,
--    distinct used-question lookup, and fast SQL duplicate-hash grouping.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Helper: normalize multi-value strings into lowercased deduplicated text[].
CREATE OR REPLACE FUNCTION public.split_scale_tokens(_val text, _sep_regex text DEFAULT '\s*[,;/|]+\s*')
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT DISTINCT lower(trim(part))
      FROM unnest(regexp_split_to_array(COALESCE(_val, ''), _sep_regex)) AS part
      WHERE trim(part) <> ''
        AND lower(trim(part)) <> 'all'
    ),
    ARRAY[]::text[]
  );
$$;

-- 2. Scaling columns on public.questions (all idempotent).
ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS class_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS subject_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS board_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS topic_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS year_tokens text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS dup_hash text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS search_tsv tsvector;

-- 3. Trigger function to keep token arrays, dup_hash, and search_tsv in sync.
CREATE OR REPLACE FUNCTION public.maintain_question_scale_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  norm_content text;
BEGIN
  NEW.class_tokens := public.split_scale_tokens(NEW.class_level, '\s*[,;/|]+\s*');
  NEW.subject_tokens := public.split_scale_tokens(NEW.subject, '\s*[,;/|]+\s*');
  NEW.board_tokens := public.split_scale_tokens(NEW.board, '\s*[,;/|]+\s*');
  NEW.topic_tokens := public.split_scale_tokens(NEW.topic, '\s*[;|\n]+\s*');
  NEW.source_tokens := public.split_scale_tokens(NEW.source, '\s*[,;/|]+\s*');
  NEW.year_tokens := public.split_scale_tokens(NEW.year, '\s*[,;/|]+\s*');

  norm_content := lower(regexp_replace(trim(COALESCE(NEW.content, '')), '\s+', ' ', 'g'));
  NEW.dup_hash := md5(
    concat_ws(
      '|',
      lower(trim(COALESCE(NEW.question_type, ''))),
      COALESCE(NEW.marks, 0)::text,
      lower(trim(COALESCE(NEW.chapter, ''))),
      norm_content,
      lower(regexp_replace(trim(COALESCE(NEW.figure_description, '')), '\s+', ' ', 'g')),
      COALESCE(NEW.options::text, '[]')
    )
  );

  NEW.search_tsv :=
    setweight(to_tsvector('simple', COALESCE(NEW.chapter, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(NEW.topic, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(NEW.subject, '')), 'B') ||
    setweight(to_tsvector('simple', COALESCE(NEW.source, '')), 'B') ||
    setweight(to_tsvector('simple', COALESCE(NEW.content, '')), 'C');

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS questions_maintain_scale ON public.questions;
CREATE TRIGGER questions_maintain_scale
  BEFORE INSERT OR UPDATE OF content, options, figure_description, subject, class_level, board, year, chapter, topic, source, marks, question_type
  ON public.questions
  FOR EACH ROW
  EXECUTE FUNCTION public.maintain_question_scale_columns();

-- Idempotent backfill for existing rows lacking search_tsv or dup_hash.
UPDATE public.questions
SET
  class_tokens = public.split_scale_tokens(class_level, '\s*[,;/|]+\s*'),
  subject_tokens = public.split_scale_tokens(subject, '\s*[,;/|]+\s*'),
  board_tokens = public.split_scale_tokens(board, '\s*[,;/|]+\s*'),
  topic_tokens = public.split_scale_tokens(topic, '\s*[;|\n]+\s*'),
  source_tokens = public.split_scale_tokens(source, '\s*[,;/|]+\s*'),
  year_tokens = public.split_scale_tokens(year, '\s*[,;/|]+\s*'),
  dup_hash = md5(
    concat_ws(
      '|',
      lower(trim(COALESCE(question_type, ''))),
      COALESCE(marks, 0)::text,
      lower(trim(COALESCE(chapter, ''))),
      lower(regexp_replace(trim(COALESCE(content, '')), '\s+', ' ', 'g')),
      lower(regexp_replace(trim(COALESCE(figure_description, '')), '\s+', ' ', 'g')),
      COALESCE(options::text, '[]')
    )
  ),
  search_tsv =
    setweight(to_tsvector('simple', COALESCE(chapter, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(topic, '')), 'A') ||
    setweight(to_tsvector('simple', COALESCE(subject, '')), 'B') ||
    setweight(to_tsvector('simple', COALESCE(source, '')), 'B') ||
    setweight(to_tsvector('simple', COALESCE(content, '')), 'C')
WHERE search_tsv IS NULL OR dup_hash = '';

-- 4. High-scale B-tree, GIN, trigram, and partial indexes for 100,000+ rows.
CREATE INDEX IF NOT EXISTS questions_school_cursor_idx
  ON public.questions (school_id, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS questions_school_updated_idx
  ON public.questions (school_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS questions_school_dup_hash_idx
  ON public.questions (school_id, dup_hash);

CREATE INDEX IF NOT EXISTS questions_search_tsv_gin_idx
  ON public.questions USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS questions_content_trgm_idx
  ON public.questions USING GIN (content gin_trgm_ops);

CREATE INDEX IF NOT EXISTS questions_class_tokens_gin_idx
  ON public.questions USING GIN (class_tokens);

CREATE INDEX IF NOT EXISTS questions_subject_tokens_gin_idx
  ON public.questions USING GIN (subject_tokens);

CREATE INDEX IF NOT EXISTS questions_board_tokens_gin_idx
  ON public.questions USING GIN (board_tokens);

CREATE INDEX IF NOT EXISTS questions_topic_tokens_gin_idx
  ON public.questions USING GIN (topic_tokens);

CREATE INDEX IF NOT EXISTS questions_source_tokens_gin_idx
  ON public.questions USING GIN (source_tokens);

CREATE INDEX IF NOT EXISTS questions_year_tokens_gin_idx
  ON public.questions USING GIN (year_tokens);

CREATE INDEX IF NOT EXISTS questions_missing_meta_idx
  ON public.questions (school_id)
  WHERE trim(class_level) = '' OR trim(subject) = '' OR trim(chapter) = '' OR trim(topic) = '';

-- 5. RLS-safe distinct used question IDs across caller-visible saved papers.
CREATE OR REPLACE FUNCTION public.get_school_used_question_ids(_school uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(DISTINCT qid), ARRAY[]::text[])
  FROM public.saved_papers sp
  CROSS JOIN LATERAL jsonb_each(sp.sections) AS sec(k, v)
  CROSS JOIN LATERAL jsonb_array_elements_text(sec.v) AS qid
  WHERE sp.school_id = _school;
$$;

REVOKE EXECUTE ON FUNCTION public.get_school_used_question_ids(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_school_used_question_ids(uuid) TO authenticated;

-- 6. Instant school bank facet summary RPC (~5 KB JSON even at 100,000+ rows).
CREATE OR REPLACE FUNCTION public.get_bank_summary(_school uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH visible AS (
    SELECT
      id,
      chapter,
      subject_tokens,
      class_tokens,
      board_tokens,
      source_tokens,
      year_tokens,
      topic_tokens,
      import_batch,
      figure_description,
      diagram_mime_type,
      diagram_data_url,
      answer,
      solution,
      content,
      options
    FROM public.questions
    WHERE school_id = _school
  ),
  agg AS (
    SELECT
      count(*)::int AS total,
      count(DISTINCT NULLIF(trim(chapter), ''))::int AS chapters_count,
      count(*) FILTER (WHERE trim(chapter) = '')::int AS no_chapter_count,
      count(*) FILTER (WHERE cardinality(topic_tokens) = 0)::int AS no_topic_count,
      count(*) FILTER (WHERE cardinality(class_tokens) = 0)::int AS no_class_count,
      count(*) FILTER (WHERE cardinality(subject_tokens) = 0)::int AS no_subject_count,
      count(*) FILTER (
        WHERE cardinality(class_tokens) = 0
           OR cardinality(subject_tokens) = 0
           OR trim(chapter) = ''
           OR cardinality(topic_tokens) = 0
      )::int AS missing_meta_count,
      count(*) FILTER (
        WHERE trim(figure_description) <> ''
          AND diagram_mime_type IS NULL
          AND diagram_data_url IS NULL
      )::int AS needs_figure_count,
      count(*) FILTER (
        WHERE COALESCE(trim(answer), '') = ''
          AND COALESCE(trim(solution), '') = ''
      )::int AS no_answer_count,
      max(NULLIF(import_batch, '')) AS latest_batch_id
    FROM visible
  )
  SELECT jsonb_build_object(
    'total', a.total,
    'chaptersCount', a.chapters_count,
    'noChapterCount', a.no_chapter_count,
    'noTopicCount', a.no_topic_count,
    'noClassCount', a.no_class_count,
    'noSubjectCount', a.no_subject_count,
    'missingMetaCount', a.missing_meta_count,
    'needsFigureCount', a.needs_figure_count,
    'noAnswerCount', a.no_answer_count,
    'latestBatchId', a.latest_batch_id,
    'latestBatchCount', COALESCE((SELECT count(*)::int FROM visible WHERE import_batch = a.latest_batch_id), 0)
  )
  FROM agg a;
$$;

REVOKE EXECUTE ON FUNCTION public.get_bank_summary(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.get_bank_summary(uuid) TO authenticated;

-- 7. Keyset-paginated search RPC returning up to 100 lightweight rows per page.
CREATE OR REPLACE FUNCTION public.search_questions_page(
  _school uuid,
  _query text DEFAULT '',
  _board text DEFAULT 'All',
  _classes text[] DEFAULT '{}',
  _subjects text[] DEFAULT '{}',
  _chapter text DEFAULT 'All',
  _topics text[] DEFAULT '{}',
  _source text DEFAULT 'All',
  _marks text DEFAULT 'All',
  _year text DEFAULT 'All',
  _difficulty text DEFAULT 'All',
  _qtype text DEFAULT 'All',
  _batch text DEFAULT '',
  _missing_meta boolean DEFAULT false,
  _no_answer boolean DEFAULT false,
  _needs_figure boolean DEFAULT false,
  _cursor_created_at timestamptz DEFAULT NULL,
  _cursor_id uuid DEFAULT NULL,
  _limit integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  content text,
  options jsonb,
  figure_description text,
  subject text,
  class_level text,
  board text,
  year text,
  chapter text,
  marks integer,
  difficulty text,
  question_type text,
  solution text,
  diagram_mime_type text,
  created_at timestamptz,
  updated_at timestamptz,
  topic text,
  subtopic text,
  source text,
  syllabus text,
  chapter_key text,
  answer text,
  tags text[],
  import_batch text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH norm AS (
    SELECT
      NULLIF(trim(COALESCE(_query, '')), '') AS q,
      lower(trim(COALESCE(_board, 'All'))) AS b,
      ARRAY(SELECT lower(trim(x)) FROM unnest(COALESCE(_classes, '{}')) AS x WHERE trim(x) <> '') AS cls,
      ARRAY(SELECT lower(trim(x)) FROM unnest(COALESCE(_subjects, '{}')) AS x WHERE trim(x) <> '') AS subs,
      lower(trim(COALESCE(_chapter, 'All'))) AS chap,
      ARRAY(SELECT lower(trim(x)) FROM unnest(COALESCE(_topics, '{}')) AS x WHERE trim(x) <> '') AS tops,
      lower(trim(COALESCE(_source, 'All'))) AS src,
      trim(COALESCE(_marks, 'All')) AS mrk,
      lower(trim(COALESCE(_year, 'All'))) AS yr,
      trim(COALESCE(_difficulty, 'All')) AS diff,
      trim(COALESCE(_qtype, 'All')) AS qt,
      trim(COALESCE(_batch, '')) AS bat,
      GREATEST(1, LEAST(COALESCE(_limit, 50), 100)) AS lim
  )
  SELECT
    q.id,
    q.content,
    q.options,
    q.figure_description,
    q.subject,
    q.class_level,
    q.board,
    q.year,
    q.chapter,
    q.marks,
    q.difficulty,
    q.question_type,
    q.solution,
    q.diagram_mime_type,
    q.created_at,
    q.updated_at,
    q.topic,
    q.subtopic,
    q.source,
    q.syllabus,
    q.chapter_key,
    q.answer,
    q.tags,
    q.import_batch
  FROM public.questions q, norm n
  WHERE q.school_id = _school
    AND (n.q IS NULL OR q.search_tsv @@ plainto_tsquery('simple', n.q) OR q.content ILIKE '%' || n.q || '%')
    AND (n.b IN ('', 'all') OR q.board_tokens && ARRAY[n.b])
    AND (
      cardinality(n.cls) = 0
      OR ('no class' = ANY(n.cls) AND cardinality(q.class_tokens) = 0)
      OR q.class_tokens && n.cls
    )
    AND (
      cardinality(n.subs) = 0
      OR ('no subject' = ANY(n.subs) AND cardinality(q.subject_tokens) = 0)
      OR q.subject_tokens && n.subs
    )
    AND (
      n.chap IN ('', 'all')
      OR (n.chap = 'no chapter' AND trim(q.chapter) = '')
      OR lower(trim(q.chapter)) = n.chap
    )
    AND (
      cardinality(n.tops) = 0
      OR ('no topic' = ANY(n.tops) AND cardinality(q.topic_tokens) = 0)
      OR q.topic_tokens && n.tops
    )
    AND (
      n.src IN ('', 'all')
      OR (n.src = 'no source' AND cardinality(q.source_tokens) = 0)
      OR q.source_tokens && ARRAY[n.src]
    )
    AND (
      n.yr IN ('', 'all')
      OR (n.yr = 'no year' AND cardinality(q.year_tokens) = 0)
      OR q.year_tokens && ARRAY[n.yr]
    )
    AND (n.mrk IN ('', 'All') OR (CASE WHEN n.mrk = '5+' THEN q.marks >= 5 ELSE q.marks = n.mrk::integer END))
    AND (n.diff IN ('', 'All') OR q.difficulty = n.diff)
    AND (n.qt IN ('', 'All') OR q.question_type = n.qt)
    AND (n.bat = '' OR q.import_batch = n.bat)
    AND (NOT _missing_meta OR cardinality(q.class_tokens) = 0 OR cardinality(q.subject_tokens) = 0 OR trim(q.chapter) = '' OR cardinality(q.topic_tokens) = 0)
    AND (NOT _no_answer OR (COALESCE(trim(q.answer), '') = '' AND COALESCE(trim(q.solution), '') = ''))
    AND (NOT _needs_figure OR (trim(q.figure_description) <> '' AND q.diagram_mime_type IS NULL AND q.diagram_data_url IS NULL))
    AND (
      _cursor_created_at IS NULL
      OR q.created_at < _cursor_created_at
      OR (q.created_at = _cursor_created_at AND q.id > _cursor_id)
    )
  ORDER BY q.created_at DESC, q.id ASC
  LIMIT (SELECT lim FROM norm);
$$;

REVOKE EXECUTE ON FUNCTION public.search_questions_page(uuid,text,text,text[],text[],text,text[],text,text,text,text,text,text,boolean,boolean,boolean,timestamptz,uuid,integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.search_questions_page(uuid,text,text,text[],text[],text,text[],text,text,text,text,text,text,boolean,boolean,boolean,timestamptz,uuid,integer) TO authenticated;

-- 8. Fast SQL exact-duplicate hash lookup for 100,000+ banks.
CREATE OR REPLACE FUNCTION public.find_exact_duplicate_hashes(_school uuid, _limit integer DEFAULT 100)
RETURNS TABLE (dup_hash text, group_count bigint, question_ids uuid[])
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    q.dup_hash,
    count(*) AS group_count,
    array_agg(q.id ORDER BY q.created_at ASC, q.id ASC) AS question_ids
  FROM public.questions q
  WHERE q.school_id = _school
    AND q.dup_hash <> ''
  GROUP BY q.dup_hash
  HAVING count(*) > 1
  ORDER BY count(*) DESC
  LIMIT GREATEST(1, LEAST(COALESCE(_limit, 100), 500));
$$;

REVOKE EXECUTE ON FUNCTION public.find_exact_duplicate_hashes(uuid, integer) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.find_exact_duplicate_hashes(uuid, integer) TO authenticated;
