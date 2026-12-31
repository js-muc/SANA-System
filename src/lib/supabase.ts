import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export type Profile = {
  id: string;
  name: string;
  role: 'teacher' | 'admin' | 'super_admin';
  approval_status: 'pending' | 'approved' | 'rejected';
  school_id: string | null;
  must_change_password: boolean;
  created_at: string;
};

export type School = {
  id: string;
  name: string;
  slug: string;
  country: string;
  created_at: string;
};

export type Level = {
  id: string;
  name: string;
  sort_order: number;
  school_id: string;
  pathway: string | null;
  created_at: string;
};

export type Class = {
  id: string;
  name: string;
  grade: string;
  level_id: string | null;
  teacher_id: string | null;
  school_id: string;
  created_at: string;
  level?: Level;
};

export type Subject = {
  id: string;
  name: string;
  school_id: string;
};

export type LevelSubject = {
  id: string;
  level_id: string;
  subject_id: string;
  created_at: string;
  subject?: Subject;
  level?: Level;
};

export type Student = {
  id: string;
  name: string;
  class_id: string | null;
  teacher_id: string;
  school_id: string;
  parent_email: string;
  created_at: string;
  class?: Class;
};

export const GUARDIAN_RELATIONSHIPS = ['Mother', 'Father', 'Guardian', 'Other'] as const;
export type GuardianRelationship = (typeof GUARDIAN_RELATIONSHIPS)[number];

/** A learner's parent or guardian. A learner has at most 2, and at most 1 primary. */
export type Guardian = {
  id: string;
  school_id: string;
  student_id: string;
  name: string;
  relationship: GuardianRelationship | null;
  /** Always +2547XXXXXXXX or +2541XXXXXXXX. */
  phone: string;
  phone_alt: string | null;
  email: string | null;
  /** False when the school has been asked to stop messaging this guardian. */
  can_message: boolean;
  is_primary: boolean;
  created_at: string;
};

export type Score = {
  id: string;
  student_id: string;
  subject_id: string;
  /** The raw mark, from 0 to max_score. */
  score: number;
  /** The mark the score is out of (default 100). */
  max_score: number;
  term: string;
  year: string;
  assessment: string;
  teacher_id: string;
  school_id: string;
  created_at: string;
  subject?: Subject;
};

export type Strand = {
  id: string;
  name: string;
  subject_id: string;
  school_id: string;
  sort_order: number;
  created_at: string;
  subject?: Subject;
};

export type SubStrand = {
  id: string;
  name: string;
  strand_id: string;
  school_id: string;
  sort_order: number;
  created_at: string;
  strand?: Strand;
};

export type CompetencyAssessment = {
  id: string;
  student_id: string;
  sub_strand_id: string;
  score: number;
  cbc_level: 'EE' | 'ME' | 'AE' | 'BE';
  term: string;
  teacher_id: string;
  school_id: string;
  ai_comment: string;
  ai_comment_for_parent: string;
  teacher_note: string;
  parent_notification_sent: boolean;
  parent_notified_at: string | null;
  created_at: string;
  updated_at: string;
  sub_strand?: SubStrand;
};
