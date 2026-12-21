-- Fix Parent Portal empty worksheet generator in PostgreSQL RLS:
-- 1) Normalize multi-subject strings ("Mathematics, Applied Mathematics") and aliases ("Maths", "Applied Maths")
--    instead of exact single-string `lower(trim(s)) = lower(trim(_subject))`.
-- 2) Allow board "All" on either the question or parent assignment.
-- 3) Match cross-grade / cross-subject `chapter_tags` JSONB entries in addition to primary `(class_level, subject)`.

CREATE OR REPLACE FUNCTION public.normalize_subject_tokens(_val text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT DISTINCT mapped
      FROM (
        SELECT CASE clean
          WHEN 'math' THEN 'mathematics'
          WHEN 'maths' THEN 'mathematics'
          WHEN 'core math' THEN 'mathematics'
          WHEN 'core maths' THEN 'mathematics'
          WHEN 'core mathematics' THEN 'mathematics'
          WHEN 'applied math' THEN 'applied mathematics'
          WHEN 'applied maths' THEN 'applied mathematics'
          ELSE clean
        END AS mapped
        FROM (
          SELECT lower(trim(part)) AS clean
          FROM unnest(
            string_to_array(
              regexp_replace(trim(COALESCE(_val, '')), '\s*[,;/|]+\s*', ',', 'g'),
              ','
            )
          ) AS part
        ) AS tokens
        WHERE clean <> ''
      ) AS normalized
      WHERE mapped <> ''
    ),
    ARRAY[]::text[]
  );
$$;

REVOKE EXECUTE ON FUNCTION public.normalize_subject_tokens(text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.normalize_subject_tokens(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.normalize_subject_array(_vals text[])
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT DISTINCT tok
      FROM unnest(COALESCE(_vals, ARRAY[]::text[])) AS item
      CROSS JOIN LATERAL unnest(public.normalize_subject_tokens(item)) AS tok
      WHERE tok <> ''
    ),
    ARRAY[]::text[]
  );
$$;

REVOKE EXECUTE ON FUNCTION public.normalize_subject_array(text[]) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.normalize_subject_array(text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_parent_read_question_with_tags(
  _school uuid,
  _class text,
  _board text,
  _subject text,
  _chapter_tags jsonb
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
      AND (
        'all' = ANY(string_to_array(lower(regexp_replace(trim(m.assigned_board), '\s*[,;/|]+\s*', ',', 'g')), ','))
        OR 'all' = ANY(string_to_array(lower(regexp_replace(trim(COALESCE(_board, '')), '\s*[,;/|]+\s*', ',', 'g')), ','))
        OR (
          string_to_array(lower(regexp_replace(trim(COALESCE(_board, '')), '\s*[,;/|]+\s*', ',', 'g')), ',')
          &&
          string_to_array(lower(regexp_replace(trim(m.assigned_board), '\s*[,;/|]+\s*', ',', 'g')), ',')
        )
      )
      AND (
        (
          (
            'all' = ANY(public.normalize_class_tokens(m.assigned_class))
            OR (
              public.normalize_class_tokens(_class)
              &&
              public.normalize_class_tokens(m.assigned_class)
            )
          )
          AND (
            cardinality(m.subjects) = 0
            OR 'all' = ANY(public.normalize_subject_array(m.subjects))
            OR (
              public.normalize_subject_tokens(_subject)
              &&
              public.normalize_subject_array(m.subjects)
            )
          )
        )
        OR (
          _chapter_tags IS NOT NULL
          AND jsonb_typeof(_chapter_tags) = 'array'
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(_chapter_tags) AS tag
            WHERE jsonb_typeof(tag) = 'object'
              AND (
                'all' = ANY(public.normalize_class_tokens(m.assigned_class))
                OR (
                  public.normalize_class_tokens(COALESCE(tag->>'classLevel', tag->>'class_level', ''))
                  &&
                  public.normalize_class_tokens(m.assigned_class)
                )
              )
              AND (
                cardinality(m.subjects) = 0
                OR 'all' = ANY(public.normalize_subject_array(m.subjects))
                OR (
                  public.normalize_subject_tokens(COALESCE(tag->>'subject', ''))
                  &&
                  public.normalize_subject_array(m.subjects)
                )
              )
          )
        )
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.can_parent_read_question_with_tags(uuid, text, text, text, jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_parent_read_question_with_tags(uuid, text, text, text, jsonb) TO authenticated, service_role;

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
  SELECT public.can_parent_read_question_with_tags(_school, _class, _board, _subject, NULL::jsonb);
$$;

REVOKE EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) TO authenticated, service_role;

DROP POLICY IF EXISTS "Parents read assigned questions" ON public.questions;
CREATE POLICY "Parents read assigned questions" ON public.questions
  FOR SELECT TO authenticated
  USING (public.can_parent_read_question_with_tags(school_id, class_level, board, subject, chapter_tags));
