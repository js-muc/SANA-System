/*
  # Message log (parent emails)

  One row per send from the send-guardian-email Edge Function.

  ## Access (RLS)
  - School admins can read their own school's log.
  - Nobody can insert, update or delete through the API: only the function, which uses
    the service role (bypasses RLS), writes here.
*/

CREATE TABLE IF NOT EXISTS public.message_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  sent_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  audience text NOT NULL CHECK (audience IN ('school', 'class', 'student')),
  -- The class or learner for 'class' / 'student'; null for the whole school.
  audience_id uuid,
  subject text NOT NULL,
  recipient_count integer NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
  sent_count integer NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  skipped_count integer NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((audience = 'school') = (audience_id IS NULL))
);

CREATE INDEX IF NOT EXISTS message_log_school_created_idx
  ON public.message_log (school_id, created_at DESC);

ALTER TABLE public.message_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin can read own school message log" ON public.message_log;
CREATE POLICY "Admin can read own school message log"
  ON public.message_log FOR SELECT
  TO authenticated
  USING (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id());

-- No write policies, and no write grants either: only the service role writes.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.message_log FROM anon, authenticated;
