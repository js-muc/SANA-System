/*
  # Add academic year to scores

  Scores were keyed only by (student_id, subject_id, term), so "Term 1" of one
  year overwrote "Term 1" of the previous year.

  1. Add `year` (integer). Existing rows are backfilled from created_at.
  2. Default new rows to the current calendar year.
  3. Replace the unique constraint with (student_id, subject_id, term, year).
*/

ALTER TABLE scores ADD COLUMN IF NOT EXISTS year integer;

UPDATE scores
SET year = EXTRACT(YEAR FROM COALESCE(created_at, now()))::int
WHERE year IS NULL;

ALTER TABLE scores
  ALTER COLUMN year SET DEFAULT EXTRACT(YEAR FROM now())::int,
  ALTER COLUMN year SET NOT NULL;

ALTER TABLE scores DROP CONSTRAINT IF EXISTS scores_student_subject_term_unique;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'scores_student_subject_term_year_unique'
  ) THEN
    ALTER TABLE scores
      ADD CONSTRAINT scores_student_subject_term_year_unique
      UNIQUE (student_id, subject_id, term, year);
  END IF;
END $$;
