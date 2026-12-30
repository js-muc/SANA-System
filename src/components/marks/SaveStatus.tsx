import { AlertCircle, CheckCircle, Loader2 } from 'lucide-react';
import type { SaveStatus as Status } from '../../hooks/useMarksSheet';

type Props = {
  status: Status;
  error: string;
  /** Why nothing in the subject can be saved right now (e.g. out-of mark too low). */
  blocked: string | null;
  onRetry: () => void;
};

/** "Saving…" / "All changes saved" at the top of the page, plus any save error. */
export default function SaveStatus({ status, error, blocked, onRetry }: Props) {
  const saving = status === 'pending' || status === 'saving';
  return (
    <div className="space-y-2">
      <p
        role="status"
        aria-live="polite"
        className="flex items-center gap-1.5 text-sm min-h-[1.25rem] text-slate-500"
      >
        {saving && (
          <>
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            Saving…
          </>
        )}
        {status === 'saved' && (
          <>
            <CheckCircle className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            All changes saved
          </>
        )}
      </p>

      {status === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0">
            Couldn't save: {error}. Your marks are still on screen and have not been lost.
          </span>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 px-4 rounded-xl border border-red-300 font-semibold hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      )}

      {blocked && (
        <div
          role="alert"
          className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{blocked} Nothing in this subject is being saved until this is fixed.</span>
        </div>
      )}
    </div>
  );
}
