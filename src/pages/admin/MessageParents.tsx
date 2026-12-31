import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mail, Send } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { Class, Student } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { previewGuardianEmail, previewSentence, sendGuardianEmail } from '../../lib/messages';
import type {
  MessageAudience,
  MessageLogEntry,
  MessagePreview,
  MessageRequest,
  MessageResult,
} from '../../lib/messages';

type Stage = 'edit' | 'checking' | 'confirm' | 'sending' | 'done';

export default function MessageParents() {
  const { profile } = useAuth();
  const schoolId = profile?.school_id;

  const [classes, setClasses] = useState<Class[]>([]);
  const [students, setStudents] = useState<Pick<Student, 'id' | 'name'>[]>([]);
  const [log, setLog] = useState<MessageLogEntry[]>([]);

  const [audience, setAudience] = useState<MessageAudience>('school');
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const [stage, setStage] = useState<Stage>('edit');
  const [preview, setPreview] = useState<MessagePreview | null>(null);
  const [result, setResult] = useState<MessageResult | null>(null);
  const [error, setError] = useState('');

  const loadLog = useCallback(async () => {
    if (!schoolId) return;
    const { data } = await supabase
      .from('message_log')
      .select('*')
      .eq('school_id', schoolId)
      .order('created_at', { ascending: false })
      .limit(50);
    setLog(data ?? []);
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId) return;
    async function load() {
      const [classesRes, studentsRes] = await Promise.all([
        supabase.from('classes').select('*').eq('school_id', schoolId!).order('name'),
        supabase.from('students').select('id, name').eq('school_id', schoolId!).order('name'),
      ]);
      setClasses(classesRes.data ?? []);
      setStudents(studentsRes.data ?? []);
    }
    load();
    loadLog();
  }, [schoolId, loadLog]);

  if (profile?.role !== 'admin') {
    return (
      <div className="p-6 max-w-3xl mx-auto text-sm text-slate-500">
        Only school admins can message parents.
      </div>
    );
  }

  function request(): MessageRequest {
    return {
      audience,
      ...(audience === 'class' && { classId }),
      ...(audience === 'student' && { studentId }),
      subject,
      body,
    };
  }

  // Any edit after a preview means the counts may be wrong, so go back to editing.
  function edited<T>(setter: (v: T) => void) {
    return (value: T) => {
      setter(value);
      if (stage === 'confirm' || stage === 'done') {
        setStage('edit');
        setPreview(null);
      }
    };
  }

  function validate(): string {
    if (audience === 'class' && !classId) return 'Choose a class.';
    if (audience === 'student' && !studentId) return 'Choose a learner.';
    if (!subject.trim()) return 'Enter a subject.';
    if (!body.trim()) return 'Enter a message.';
    return '';
  }

  async function handleReview(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    const problem = validate();
    setError(problem);
    if (problem) return;

    setStage('checking');
    const { data, error: err } = await previewGuardianEmail(request());
    if (err !== null) {
      setError(err);
      setStage('edit');
      return;
    }
    setPreview(data);
    setStage('confirm');
  }

  async function handleSend() {
    setStage('sending');
    setError('');
    const { data, error: err } = await sendGuardianEmail(request());
    if (err !== null) {
      setError(err);
      setStage('confirm');
      return;
    }
    setResult(data);
    setStage('done');
    setPreview(null);
    if (data.sentCount > 0) {
      setSubject('');
      setBody('');
    }
    await loadLog();
  }

  function audienceLabel(entry: MessageLogEntry): string {
    if (entry.audience === 'school') return 'Whole school';
    if (entry.audience === 'class') {
      return classes.find((c) => c.id === entry.audience_id)?.name ?? 'A class';
    }
    return students.find((s) => s.id === entry.audience_id)?.name ?? 'A learner';
  }

  const canSend =
    preview !== null &&
    preview.recipientCount > 0 &&
    preview.recipientCount <= preview.maxRecipients;
  const busy = stage === 'checking' || stage === 'sending';
  const inputClass =
    'w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Message parents</h1>
        <p className="text-slate-500 mt-1">
          Email the parents and guardians of your school, a class or one learner.
        </p>
      </div>

      <form
        onSubmit={handleReview}
        noValidate
        aria-label="Message parents"
        className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4 mb-6"
      >
        <fieldset>
          <legend className="block text-xs font-medium text-slate-600 mb-2">Send to</legend>
          <div className="flex flex-wrap gap-4 text-sm text-slate-700">
            {(
              [
                ['school', 'Whole school'],
                ['class', 'A class'],
                ['student', 'One learner'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="audience"
                  value={value}
                  checked={audience === value}
                  onChange={() => edited(setAudience)(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {audience === 'class' && (
          <div>
            <label htmlFor="msg-class" className="block text-xs font-medium text-slate-600 mb-1">
              Class
            </label>
            <select
              id="msg-class"
              value={classId}
              onChange={(e) => edited(setClassId)(e.target.value)}
              className={inputClass}
            >
              <option value="">Choose a class…</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {audience === 'student' && (
          <div>
            <label htmlFor="msg-student" className="block text-xs font-medium text-slate-600 mb-1">
              Learner
            </label>
            <select
              id="msg-student"
              value={studentId}
              onChange={(e) => edited(setStudentId)(e.target.value)}
              className={inputClass}
            >
              <option value="">Choose a learner…</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="msg-subject" className="block text-xs font-medium text-slate-600 mb-1">
            Subject
          </label>
          <input
            id="msg-subject"
            value={subject}
            maxLength={200}
            onChange={(e) => edited(setSubject)(e.target.value)}
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="msg-body" className="block text-xs font-medium text-slate-600 mb-1">
            Message
          </label>
          <textarea
            id="msg-body"
            value={body}
            rows={8}
            maxLength={10000}
            onChange={(e) => edited(setBody)(e.target.value)}
            className={inputClass}
          />
          <p className="text-xs text-slate-400 mt-1">
            Sent as plain text. A note explaining why the parent is receiving it, and how to stop
            these messages, is added at the end.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2"
          >
            {error}
          </div>
        )}

        {(stage === 'confirm' || stage === 'sending') && preview && (
          <div
            role="status"
            className="border border-blue-100 bg-blue-50/50 rounded-xl p-4 space-y-3 text-sm"
          >
            <p className="text-slate-800">{previewSentence(preview)}</p>
            {preview.recipientCount === 0 && (
              <p className="text-slate-600">There is nobody to send this to.</p>
            )}
            {preview.recipientCount > preview.maxRecipients && (
              <p className="text-red-700">
                That is more than the limit of {preview.maxRecipients} per send. Send to a class or
                a learner instead.
              </p>
            )}
            <div className="flex items-center gap-2">
              {canSend && (
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={busy}
                  className="flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition"
                >
                  <Send className="w-4 h-4" />
                  {stage === 'sending' ? 'Sending…' : 'Send'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStage('edit');
                  setPreview(null);
                }}
                disabled={busy}
                className="text-sm font-medium px-4 py-2 rounded-xl text-slate-600 hover:bg-white transition"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {(stage === 'edit' || stage === 'checking' || stage === 'done') && (
          <button
            type="submit"
            disabled={busy}
            className="flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition"
          >
            <Mail className="w-4 h-4" />
            {stage === 'checking' ? 'Checking…' : 'Review & send'}
          </button>
        )}
      </form>

      {result && (
        <section
          aria-label="Send results"
          className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 mb-6 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            Message processed
          </div>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {(
              [
                ['Sent', result.sentCount],
                ['Skipped', result.skippedCount],
                ['Failed', result.failed.length],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="bg-slate-50 rounded-xl py-3">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-xl font-bold text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
          {result.warning && (
            <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              {result.warning}
            </p>
          )}
          {result.failed.length > 0 && (
            <ul className="text-sm text-slate-600 space-y-1">
              {result.failed.map((f) => (
                <li key={f.email}>
                  <span className="font-medium text-slate-800">{f.email}</span>: {f.reason}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="font-semibold text-sm text-slate-900">Past messages</h2>
        </div>
        {log.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-400">No messages sent yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="text-left px-5 py-3 font-semibold text-slate-600">Date</th>
                  <th className="text-left px-5 py-3 font-semibold text-slate-600">Subject</th>
                  <th className="text-left px-5 py-3 font-semibold text-slate-600">To</th>
                  <th className="text-right px-5 py-3 font-semibold text-slate-600">Sent</th>
                  <th className="text-right px-5 py-3 font-semibold text-slate-600">Skipped</th>
                  <th className="text-right px-5 py-3 font-semibold text-slate-600">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {log.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-5 py-3 text-slate-500 whitespace-nowrap">
                      {new Date(entry.created_at).toLocaleDateString('en-KE', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="px-5 py-3 text-slate-900">{entry.subject}</td>
                    <td className="px-5 py-3 text-slate-500">{audienceLabel(entry)}</td>
                    <td className="px-5 py-3 text-right">{entry.sent_count}</td>
                    <td className="px-5 py-3 text-right">{entry.skipped_count}</td>
                    <td className="px-5 py-3 text-right">{entry.failed_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
