/*
  # Guardians (issue #39)

  Parent/guardian contact details for learners, in their own table so a learner can
  have up to two guardians.

  ## Rules enforced here
  - At most 2 guardians per learner (trigger, with a row lock on the learner so two
    inserts at once cannot both get through).
  - At most 1 primary guardian per learner (partial unique index).
  - A guardian's school_id must match its learner's school_id (trigger).
  - Phone numbers are stored as +2547XXXXXXXX or +2541XXXXXXXX (check constraints;
    the app normalises input with src/lib/phone.ts first).

  ## Access (RLS)
  - Admins of the school: read, add, edit, delete.
  - Teachers: read guardians of their own learners only (students.teacher_id).
  - Nobody else, including super admins and anon.

  ## Not changed
  The older students.parent_name / parent_whatsapp / parent_email columns are left as
  they are; moving them here is a follow-up.
*/

-- ─────────────────────────────────────────────────────────────
-- 1. TABLE
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  relationship text CHECK (relationship IN ('Mother', 'Father', 'Guardian', 'Other')),
  phone text NOT NULL CHECK (phone ~ '^\+254[17][0-9]{8}$'),
  phone_alt text CHECK (phone_alt IS NULL OR phone_alt ~ '^\+254[17][0-9]{8}$'),
  email text,
  can_message boolean NOT NULL DEFAULT true,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────
-- 2. INDEXES
-- ─────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS guardians_student_id_idx ON public.guardians (student_id);
CREATE INDEX IF NOT EXISTS guardians_school_id_idx ON public.guardians (school_id);

-- One primary guardian per learner.
CREATE UNIQUE INDEX IF NOT EXISTS guardians_one_primary_per_student
  ON public.guardians (student_id)
  WHERE is_primary;

-- ─────────────────────────────────────────────────────────────
-- 3. TRIGGER: max 2 per learner, school must match the learner's
-- ─────────────────────────────────────────────────────────────
-- SECURITY DEFINER so the count sees every guardian of the learner, whatever the
-- caller's RLS lets them read.
CREATE OR REPLACE FUNCTION public.guardians_enforce_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_school uuid;
  v_count integer;
BEGIN
  -- Lock the learner so concurrent inserts for the same learner run one at a time.
  SELECT school_id INTO v_student_school
  FROM students
  WHERE id = NEW.student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Learner not found' USING ERRCODE = '23503';
  END IF;

  IF NEW.school_id IS DISTINCT FROM v_student_school THEN
    RAISE EXCEPTION 'A guardian must belong to the same school as the learner'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_count
  FROM guardians
  WHERE student_id = NEW.student_id
    AND id <> NEW.id;

  IF v_count >= 2 THEN
    RAISE EXCEPTION 'A learner can have at most 2 guardians' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guardians_enforce_rules ON public.guardians;
CREATE TRIGGER guardians_enforce_rules
  BEFORE INSERT OR UPDATE OF student_id, school_id ON public.guardians
  FOR EACH ROW
  EXECUTE FUNCTION public.guardians_enforce_rules();

-- ─────────────────────────────────────────────────────────────
-- 4. FUNCTION: make one guardian the primary contact
-- ─────────────────────────────────────────────────────────────
-- Clears the old primary first, then sets the new one, so the partial unique index is
-- never violated midway. SECURITY INVOKER: RLS still decides who may do this.
CREATE OR REPLACE FUNCTION public.set_primary_guardian(p_guardian_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_student uuid;
BEGIN
  SELECT student_id INTO v_student FROM guardians WHERE id = p_guardian_id;
  IF v_student IS NULL THEN
    RAISE EXCEPTION 'Guardian not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE guardians
  SET is_primary = false
  WHERE student_id = v_student AND is_primary AND id <> p_guardian_id;

  UPDATE guardians SET is_primary = true WHERE id = p_guardian_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed to change this guardian' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_primary_guardian(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_primary_guardian(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_primary_guardian(uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 5. RLS (same pattern as students: get_my_role() / get_my_school_id())
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.guardians ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin and own teacher can read guardians" ON public.guardians;
CREATE POLICY "Admin and own teacher can read guardians"
  ON public.guardians FOR SELECT
  TO authenticated
  USING (
    school_id = public.get_my_school_id()
    AND (
      public.get_my_role() = 'admin'
      OR (
        public.get_my_role() = 'teacher'
        AND EXISTS (
          SELECT 1 FROM public.students s
          WHERE s.id = guardians.student_id
            AND s.teacher_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS "Admin can insert own school guardians" ON public.guardians;
CREATE POLICY "Admin can insert own school guardians"
  ON public.guardians FOR INSERT
  TO authenticated
  WITH CHECK (
    public.get_my_role() = 'admin'
    AND school_id = public.get_my_school_id()
  );

DROP POLICY IF EXISTS "Admin can update own school guardians" ON public.guardians;
CREATE POLICY "Admin can update own school guardians"
  ON public.guardians FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id())
  WITH CHECK (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id());

DROP POLICY IF EXISTS "Admin can delete own school guardians" ON public.guardians;
CREATE POLICY "Admin can delete own school guardians"
  ON public.guardians FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin' AND school_id = public.get_my_school_id());
