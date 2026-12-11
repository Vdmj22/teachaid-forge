-- Phase 3: Fix parent multi-class eligibility in PostgreSQL RLS to match the client filter.
-- Supports single classes ("Class 12"), comma/semicolon/slash/pipe-separated multi-class scopes
-- ("Class 11, Class 12", "Class XI; Class XII", "11 / 12"), Roman numerals, and "All".

CREATE OR REPLACE FUNCTION public.normalize_class_tokens(_val text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    ARRAY(
      SELECT DISTINCT normalized
      FROM (
        SELECT CASE
          WHEN stripped = '' THEN ''
          WHEN stripped = 'all' THEN 'all'
          WHEN stripped ~ '(?:^|\s)xii$' THEN '12'
          WHEN stripped ~ '(?:^|\s)xi$' THEN '11'
          WHEN stripped ~ '(?:^|\s)ix$' THEN '9'
          WHEN stripped ~ '(?:^|\s)x$' THEN '10'
          WHEN stripped ~ '(?:^|\s)viii$' THEN '8'
          WHEN stripped ~ '(?:^|\s)vii$' THEN '7'
          WHEN stripped ~ '(?:^|\s)vi$' THEN '6'
          WHEN stripped ~ '(?:^|\s)iv$' THEN '4'
          WHEN stripped ~ '(?:^|\s)v$' THEN '5'
          WHEN stripped ~ '(?:^|\s)iii$' THEN '3'
          WHEN stripped ~ '(?:^|\s)ii$' THEN '2'
          WHEN stripped ~ '(?:^|\s)i$' THEN '1'
          WHEN stripped ~ '\d{1,2}$' THEN ltrim(substring(stripped FROM '(\d{1,2})$'), '0')
          ELSE stripped
        END AS normalized
        FROM (
          SELECT regexp_replace(
            trim(part),
            '^(?:class|grade|std\.?|standard)\s*',
            ''
          ) AS stripped
          FROM unnest(
            string_to_array(
              lower(regexp_replace(trim(COALESCE(_val, '')), '\s*[,;/|]+\s*', ',', 'g')),
              ','
            )
          ) AS part
        ) AS cleaned
      ) AS mapped
      WHERE normalized <> ''
    ),
    ARRAY[]::text[]
  );
$$;

REVOKE EXECUTE ON FUNCTION public.normalize_class_tokens(text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.normalize_class_tokens(text) TO authenticated, service_role;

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
      AND (
        'all' = ANY(public.normalize_class_tokens(m.assigned_class))
        OR (
          public.normalize_class_tokens(_class)
          &&
          public.normalize_class_tokens(m.assigned_class)
        )
      )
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

REVOKE EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.can_parent_read_question(uuid, text, text, text) TO authenticated, service_role;
