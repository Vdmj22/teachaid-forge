-- Phase 2: One-time idempotent taxonomy & content normalization for existing production rows.

-- 1. Normalize bare numeric / lowercase class_level strings (e.g. "12", "class 10", "XII" -> "Class 12", "Class 10").
UPDATE public.questions
SET class_level = CASE lower(regexp_replace(trim(class_level), '^class\s*', ''))
  WHEN '1' THEN 'Class 1'   WHEN 'i' THEN 'Class 1'
  WHEN '2' THEN 'Class 2'   WHEN 'ii' THEN 'Class 2'
  WHEN '3' THEN 'Class 3'   WHEN 'iii' THEN 'Class 3'
  WHEN '4' THEN 'Class 4'   WHEN 'iv' THEN 'Class 4'
  WHEN '5' THEN 'Class 5'   WHEN 'v' THEN 'Class 5'
  WHEN '6' THEN 'Class 6'   WHEN 'vi' THEN 'Class 6'
  WHEN '7' THEN 'Class 7'   WHEN 'vii' THEN 'Class 7'
  WHEN '8' THEN 'Class 8'   WHEN 'viii' THEN 'Class 8'
  WHEN '9' THEN 'Class 9'   WHEN 'ix' THEN 'Class 9'
  WHEN '10' THEN 'Class 10' WHEN 'x' THEN 'Class 10'
  WHEN '11' THEN 'Class 11' WHEN 'xi' THEN 'Class 11'
  WHEN '12' THEN 'Class 12' WHEN 'xii' THEN 'Class 12'
  ELSE class_level
END
WHERE class_level ~* '^\s*(class\s*)?([1-9]|1[0-2]|xii|xi|ix|x|viii|vii|vi|iv|v|iii|ii|i)\s*$'
  AND class_level IS DISTINCT FROM CASE lower(regexp_replace(trim(class_level), '^class\s*', ''))
    WHEN '1' THEN 'Class 1'   WHEN 'i' THEN 'Class 1'
    WHEN '2' THEN 'Class 2'   WHEN 'ii' THEN 'Class 2'
    WHEN '3' THEN 'Class 3'   WHEN 'iii' THEN 'Class 3'
    WHEN '4' THEN 'Class 4'   WHEN 'iv' THEN 'Class 4'
    WHEN '5' THEN 'Class 5'   WHEN 'v' THEN 'Class 5'
    WHEN '6' THEN 'Class 6'   WHEN 'vi' THEN 'Class 6'
    WHEN '7' THEN 'Class 7'   WHEN 'vii' THEN 'Class 7'
    WHEN '8' THEN 'Class 8'   WHEN 'viii' THEN 'Class 8'
    WHEN '9' THEN 'Class 9'   WHEN 'ix' THEN 'Class 9'
    WHEN '10' THEN 'Class 10' WHEN 'x' THEN 'Class 10'
    WHEN '11' THEN 'Class 11' WHEN 'xi' THEN 'Class 11'
    WHEN '12' THEN 'Class 12' WHEN 'xii' THEN 'Class 12'
    ELSE class_level
  END;

-- 2. Normalize standard single board casing.
UPDATE public.questions
SET board = CASE lower(trim(board))
  WHEN 'cbse' THEN 'CBSE'
  WHEN 'icse' THEN 'ICSE'
  WHEN 'isc' THEN 'ISC'
  WHEN 'cuet' THEN 'CUET'
  WHEN 'jee' THEN 'JEE'
  WHEN 'neet' THEN 'NEET'
  WHEN 'state board' THEN 'State Board'
  ELSE board
END
WHERE lower(trim(board)) IN ('cbse', 'icse', 'isc', 'cuet', 'jee', 'neet', 'state board')
  AND board IS DISTINCT FROM CASE lower(trim(board))
    WHEN 'cbse' THEN 'CBSE'
    WHEN 'icse' THEN 'ICSE'
    WHEN 'isc' THEN 'ISC'
    WHEN 'cuet' THEN 'CUET'
    WHEN 'jee' THEN 'JEE'
    WHEN 'neet' THEN 'NEET'
    WHEN 'state board' THEN 'State Board'
    ELSE board
  END;

-- 3. Move bare exam-year tokens like "2023 C" out of Book/Source into `year`.
UPDATE public.questions
SET
  year = CASE
    WHEN trim(year) = '' THEN (regexp_match(source, '(19\d{2}|20\d{2})'))[1]
    WHEN position((regexp_match(source, '(19\d{2}|20\d{2})'))[1] in year) = 0
      THEN year || ', ' || (regexp_match(source, '(19\d{2}|20\d{2})'))[1]
    ELSE year
  END,
  source = ''
WHERE source ~* '^\s*(19\d{2}|20\d{2})(?:\s*c|\s*\(?comp(?:artment)?\)?)?\s*$';

-- 4. Canonicalise common Book/Source spelling drift.
UPDATE public.questions
SET source = CASE lower(trim(source))
  WHEN 'ml aggrawal' THEN 'ML Aggarwal'
  WHEN 'm l aggarwal' THEN 'ML Aggarwal'
  WHEN 'm.l. aggarwal' THEN 'ML Aggarwal'
  WHEN 'r d sharma' THEN 'RD Sharma'
  WHEN 'r.d. sharma' THEN 'RD Sharma'
  WHEN 'r s aggarwal' THEN 'RS Aggarwal'
  WHEN 'rs aggrawal' THEN 'RS Aggarwal'
  WHEN 'exemplar' THEN 'NCERT Exemplar'
  WHEN 'ncert ex' THEN 'NCERT Exemplar'
  WHEN 'ncert ex.' THEN 'NCERT Exemplar'
  WHEN 'sqp' THEN 'Sample Paper'
  WHEN 'cbse sqp' THEN 'Sample Paper'
  WHEN 'pyq' THEN 'Previous Year Paper'
  WHEN 'pyqs' THEN 'Previous Year Paper'
  ELSE source
END
WHERE lower(trim(source)) IN (
  'ml aggrawal', 'm l aggarwal', 'm.l. aggarwal',
  'r d sharma', 'r.d. sharma', 'r s aggarwal', 'rs aggrawal',
  'exemplar', 'ncert ex', 'ncert ex.',
  'sqp', 'cbse sqp', 'pyq', 'pyqs'
);

-- 5. Clean raw <br> HTML breaks in stored question content.
UPDATE public.questions
SET content = regexp_replace(content, '<br\s*/?>', E'\n', 'gi')
WHERE content ~* '<br\s*/?>';
