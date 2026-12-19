-- Separate Question Figure vs. Solution Figure so "draw/sketch/plot/construct" diagrams
-- live inside Step-by-step Solutions and Marking Schemes without spoiling student questions.
-- Safe, idempotent migration preserving all existing figure_svg and diagram_data_url rows as-is.

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS solution_svg text,
  ADD COLUMN IF NOT EXISTS solution_figure_url text;
