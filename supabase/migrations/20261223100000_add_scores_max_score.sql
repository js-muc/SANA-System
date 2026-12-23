/*
  # Raw scores with an "out of" mark per subject

  Scores were always out of 100. Teachers now enter raw marks (e.g. 32 out of 40),
  and each score row stores the mark it is out of.

  1. scores.max_score: the "out of" mark. Existing rows get 100, so every
     existing result stays the same.
  2. The 0–100 check is replaced by 0 ≤ score ≤ max_score.

  RLS is unchanged: the existing scores policies already cover the new column.
*/

ALTER TABLE scores ADD COLUMN IF NOT EXISTS max_score numeric NOT NULL DEFAULT 100;

ALTER TABLE scores DROP CONSTRAINT IF EXISTS scores_max_score_positive;
ALTER TABLE scores ADD CONSTRAINT scores_max_score_positive CHECK (max_score > 0);

-- The original check was created inline, so its name was chosen by Postgres.
-- Find it by what it checks rather than by name.
DO $$
DECLARE
  old_check text;
BEGIN
  FOR old_check IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.scores'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%score <= (100)%'
  LOOP
    EXECUTE format('ALTER TABLE scores DROP CONSTRAINT %I', old_check);
  END LOOP;
END $$;

ALTER TABLE scores DROP CONSTRAINT IF EXISTS scores_score_within_max;
ALTER TABLE scores ADD CONSTRAINT scores_score_within_max
  CHECK (score >= 0 AND score <= max_score);
