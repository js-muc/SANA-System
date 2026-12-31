import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type MessageAudience = 'school' | 'class' | 'student';

export type MessageRequest = {
  audience: MessageAudience;
  classId?: string;
  studentId?: string;
  subject: string;
  body: string;
};

export type MessagePreview = {
  recipientCount: number;
  skippedCount: number;
  maxRecipients: number;
};

export type MessageResult = {
  sentCount: number;
  skippedCount: number;
  failed: { email: string; reason: string }[];
  /** Set when Resend is in test mode. */
  warning?: string;
};

/** One row of message_log. Written only by the send-guardian-email function. */
export type MessageLogEntry = {
  id: string;
  school_id: string;
  sent_by: string | null;
  audience: MessageAudience;
  audience_id: string | null;
  subject: string;
  recipient_count: number;
  sent_count: number;
  skipped_count: number;
  failed_count: number;
  created_at: string;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "This will go to N parents. M have no email or have opted out." */
export function previewSentence({
  recipientCount,
  skippedCount,
}: Pick<MessagePreview, 'recipientCount' | 'skippedCount'>): string {
  const skipped =
    skippedCount === 1
      ? '1 has no email or has opted out.'
      : `${skippedCount} have no email or have opted out.`;
  return `This will go to ${plural(recipientCount, 'parent', 'parents')}. ${skipped}`;
}

type Outcome<T> = { data: T; error: null } | { data: null; error: string };

// The school is never sent: the function takes it from the caller's profile.
async function call<T>(body: object): Promise<Outcome<T>> {
  const { data, error } = await supabase.functions.invoke<T>('send-guardian-email', { body });
  if (data && !error) return { data, error: null };

  if (error instanceof FunctionsHttpError) {
    const res = await (error.context as Response).json().catch(() => null);
    if (typeof res?.error === 'string') return { data: null, error: res.error };
  }
  return { data: null, error: 'Could not reach the server. Please try again.' };
}

/** Counts who would get the message, without sending anything. */
export const previewGuardianEmail = (message: MessageRequest) =>
  call<MessagePreview>({ ...message, dryRun: true });

export const sendGuardianEmail = (message: MessageRequest) => call<MessageResult>(message);
