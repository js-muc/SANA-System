import { useCallback, useEffect, useId, useState } from 'react';
import { Mail, Pencil, Phone, Plus, Star, Trash2, Users } from 'lucide-react';
import { supabase, GUARDIAN_RELATIONSHIPS } from '../lib/supabase';
import type { Guardian, GuardianRelationship } from '../lib/supabase';
import {
  EMPTY_GUARDIAN_FORM,
  MAX_GUARDIANS,
  NO_EMAIL_NOTE,
  guardianToForm,
  validateGuardianForm,
} from '../lib/guardians';
import type { GuardianFormErrors, GuardianFormValues } from '../lib/guardians';
import { formatKenyanPhone } from '../lib/phone';

type Props = {
  studentId: string;
  schoolId: string;
  /** Admins can add, edit and remove. Everyone else only sees the list. */
  canEdit: boolean;
};

type EditorState = { mode: 'add' } | { mode: 'edit'; guardian: Guardian } | null;

/** Turns a database error into a sentence for the admin. */
function describeError(error: { code?: string; message?: string } | null): string {
  if (!error) return 'Something went wrong. Please try again.';
  if (error.code === '23505') return 'Only one guardian can be the primary contact.';
  if (error.code === '42501') return 'You don’t have permission to change this guardian.';
  return error.message || 'Something went wrong. Please try again.';
}

export default function GuardiansSection({ studentId, schoolId, canEdit }: Props) {
  const [guardians, setGuardians] = useState<Guardian[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('guardians')
      .select('*')
      .eq('student_id', studentId)
      .order('created_at');
    if (err) setError(describeError(err));
    setGuardians(data ?? []);
    setLoading(false);
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  const atLimit = guardians.length >= MAX_GUARDIANS;

  async function makePrimary(guardianId: string) {
    const { error: err } = await supabase.rpc('set_primary_guardian', {
      p_guardian_id: guardianId,
    });
    return err;
  }

  async function handleSave(values: GuardianFormValues): Promise<GuardianFormErrors | null> {
    const result = validateGuardianForm(values);
    if (!result.ok) return result.errors;
    const { is_primary: wantsPrimary, ...fields } = result.fields;

    setBusy(true);
    setError(null);
    let err;
    let savedId: string | null = null;
    let wasPrimary = false;

    if (editor?.mode === 'edit') {
      wasPrimary = editor.guardian.is_primary;
      savedId = editor.guardian.id;
      // Keep primary as it is, or clear it. Setting it goes through set_primary_guardian
      // so the old primary is cleared first.
      ({ error: err } = await supabase
        .from('guardians')
        .update({ ...fields, is_primary: wasPrimary && wantsPrimary })
        .eq('id', savedId));
    } else {
      const res = await supabase
        .from('guardians')
        .insert({ ...fields, is_primary: false, school_id: schoolId, student_id: studentId })
        .select()
        .single();
      err = res.error;
      savedId = res.data?.id ?? null;
    }

    if (err) {
      // Nothing was saved: keep the form open so the admin can fix it and retry.
      setBusy(false);
      setError(describeError(err));
      return null;
    }

    // The row is saved, so close the form even if making it primary fails below;
    // retrying the form would otherwise add the guardian twice.
    setEditor(null);
    if (wantsPrimary && !wasPrimary && savedId) {
      const primaryErr = await makePrimary(savedId);
      if (primaryErr) setError(describeError(primaryErr));
    }
    setBusy(false);
    await load();
    return null;
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('guardians').delete().eq('id', id);
    setBusy(false);
    setConfirmDeleteId(null);
    if (err) setError(describeError(err));
    await load();
  }

  async function handleMakePrimary(id: string) {
    setBusy(true);
    setError(null);
    const err = await makePrimary(id);
    setBusy(false);
    if (err) setError(describeError(err));
    await load();
  }

  return (
    <section
      aria-labelledby="guardians-heading"
      className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 mb-5"
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-blue-500" />
          <h3 id="guardians-heading" className="font-semibold text-sm text-slate-900">
            Parents / Guardians
          </h3>
        </div>
        {canEdit && !editor && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setEditor({ mode: 'add' });
            }}
            disabled={atLimit || loading}
            className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Add guardian
          </button>
        )}
      </div>

      {canEdit && atLimit && !editor && (
        <p className="text-xs text-slate-500 mb-3">
          A learner can have at most {MAX_GUARDIANS} guardians. Remove one to add another.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-3"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-400">Loading guardians…</p>
      ) : guardians.length === 0 && !editor ? (
        <p className="text-sm text-slate-400">No parent or guardian contacts yet.</p>
      ) : (
        <ul className="space-y-3">
          {guardians.map((g) =>
            editor?.mode === 'edit' && editor.guardian.id === g.id ? (
              <li key={g.id}>
                <GuardianForm
                  initial={guardianToForm(g)}
                  busy={busy}
                  submitLabel="Save changes"
                  onSubmit={handleSave}
                  onCancel={() => setEditor(null)}
                />
              </li>
            ) : (
              <li key={g.id} className="border border-slate-100 rounded-xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{g.name}</span>
                      {g.relationship && (
                        <span className="text-xs text-slate-500">{g.relationship}</span>
                      )}
                      {g.is_primary && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                          Primary
                        </span>
                      )}
                      {!g.can_message && (
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          No messages
                        </span>
                      )}
                    </div>
                    <div className="mt-2 space-y-1 text-sm text-slate-600">
                      <p className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        {formatKenyanPhone(g.phone)}
                        {g.phone_alt && (
                          <span className="text-slate-400">
                            · backup {formatKenyanPhone(g.phone_alt)}
                          </span>
                        )}
                      </p>
                      <p className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400" />
                        {g.email ?? <span className="text-slate-400">No email</span>}
                      </p>
                    </div>
                  </div>

                  {canEdit && !editor && (
                    <div className="flex items-center gap-1 shrink-0">
                      {!g.is_primary && (
                        <button
                          type="button"
                          onClick={() => handleMakePrimary(g.id)}
                          disabled={busy}
                          aria-label={`Make ${g.name} the primary contact`}
                          title="Make primary contact"
                          className="p-2 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition"
                        >
                          <Star className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setConfirmDeleteId(null);
                          setEditor({ mode: 'edit', guardian: g });
                        }}
                        aria-label={`Edit ${g.name}`}
                        title="Edit"
                        className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(g.id)}
                        aria-label={`Remove ${g.name}`}
                        title="Remove"
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {confirmDeleteId === g.id && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                    <span className="text-red-700">Remove {g.name} from this learner?</span>
                    <button
                      type="button"
                      onClick={() => handleDelete(g.id)}
                      disabled={busy}
                      className="text-xs font-semibold px-3 py-1 rounded-lg bg-red-600 text-white hover:bg-red-700"
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="text-xs font-medium px-3 py-1 rounded-lg text-slate-600 hover:bg-white"
                    >
                      Keep
                    </button>
                  </div>
                )}
              </li>
            )
          )}

          {editor?.mode === 'add' && (
            <li>
              <GuardianForm
                // The first guardian is the primary contact unless the admin says otherwise.
                initial={{ ...EMPTY_GUARDIAN_FORM, isPrimary: guardians.length === 0 }}
                busy={busy}
                submitLabel="Add guardian"
                onSubmit={handleSave}
                onCancel={() => setEditor(null)}
              />
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

type FormProps = {
  initial: GuardianFormValues;
  busy: boolean;
  submitLabel: string;
  onSubmit: (values: GuardianFormValues) => Promise<GuardianFormErrors | null>;
  onCancel: () => void;
};

function GuardianForm({ initial, busy, submitLabel, onSubmit, onCancel }: FormProps) {
  const [values, setValues] = useState<GuardianFormValues>(initial);
  const [errors, setErrors] = useState<GuardianFormErrors>({});
  const uid = useId();
  const fieldId = (name: string) => `${uid}-${name}`;

  function set<K extends keyof GuardianFormValues>(key: K, value: GuardianFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const fieldErrors = await onSubmit(values);
    setErrors(fieldErrors ?? {});
  }

  const inputClass =
    'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500';

  function fieldError(name: keyof GuardianFormErrors) {
    if (!errors[name]) return null;
    return (
      <p id={fieldId(`${name}-error`)} className="text-xs text-red-600 mt-1">
        {errors[name]}
      </p>
    );
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={submitLabel}
      className="border border-blue-100 bg-blue-50/30 rounded-xl p-4 space-y-3"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={fieldId('name')}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            Name <span className="text-red-500">*</span>
          </label>
          <input
            id={fieldId('name')}
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
            required
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? fieldId('name-error') : undefined}
            className={inputClass}
          />
          {fieldError('name')}
        </div>
        <div>
          <label
            htmlFor={fieldId('relationship')}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            Relationship
          </label>
          <select
            id={fieldId('relationship')}
            value={values.relationship}
            onChange={(e) => set('relationship', e.target.value as GuardianRelationship | '')}
            className={inputClass}
          >
            <option value="">Not specified</option>
            {GUARDIAN_RELATIONSHIPS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor={fieldId('phone')}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            Phone <span className="text-red-500">*</span>
          </label>
          <input
            id={fieldId('phone')}
            type="tel"
            inputMode="tel"
            placeholder="0712 345 678"
            value={values.phone}
            onChange={(e) => set('phone', e.target.value)}
            required
            aria-invalid={!!errors.phone}
            aria-describedby={errors.phone ? fieldId('phone-error') : undefined}
            className={inputClass}
          />
          {fieldError('phone')}
        </div>
        <div>
          <label
            htmlFor={fieldId('phoneAlt')}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            Backup phone
          </label>
          <input
            id={fieldId('phoneAlt')}
            type="tel"
            inputMode="tel"
            value={values.phoneAlt}
            onChange={(e) => set('phoneAlt', e.target.value)}
            aria-invalid={!!errors.phoneAlt}
            aria-describedby={errors.phoneAlt ? fieldId('phoneAlt-error') : undefined}
            className={inputClass}
          />
          {fieldError('phoneAlt')}
        </div>
        <div className="sm:col-span-2">
          <label
            htmlFor={fieldId('email')}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            Email
          </label>
          <input
            id={fieldId('email')}
            type="email"
            value={values.email}
            onChange={(e) => set('email', e.target.value)}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? fieldId('email-error') : undefined}
            className={inputClass}
          />
          {fieldError('email')}
          {!values.email.trim() && <p className="text-xs text-slate-500 mt-1">{NO_EMAIL_NOTE}</p>}
        </div>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={values.canMessage}
            onChange={(e) => set('canMessage', e.target.checked)}
            className="rounded border-slate-300"
          />
          Can receive messages
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={values.isPrimary}
            onChange={(e) => set('isPrimary', e.target.checked)}
            className="rounded border-slate-300"
          />
          Primary contact
        </label>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={busy}
          className="text-sm font-medium px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition"
        >
          {busy ? 'Saving…' : submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm font-medium px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 transition"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
