import { useState } from 'react';
import { BookOpen, Plus, ShieldCheck, UserPlus } from 'lucide-react';
import { useMarksSheet, type MarksSheet } from '../hooks/useMarksSheet';
import { PHONE_QUERY, useMediaQuery } from '../hooks/useMediaQuery';
import MarksFilters from '../components/marks/MarksFilters';
import SummaryCards from '../components/marks/SummaryCards';
import SaveStatus from '../components/marks/SaveStatus';
import MarksDesktopGrid from '../components/marks/MarksDesktopGrid';
import MarksPhoneEntry from '../components/marks/MarksPhoneEntry';

/**
 * Marks entry (#34). Laptop/desktop gets the whole class in a table (Option A);
 * phones get one learner at a time with a keypad (Option D). Both autosave
 * valid marks through useMarksSheet.
 */
export default function ScoreInput() {
  const sheet = useMarksSheet();
  const isPhone = useMediaQuery(PHONE_QUERY);
  const ready = !!sheet.classId && sheet.subjects.length > 0 && sheet.students.length > 0;

  return (
    <div className={isPhone ? 'p-3 max-w-lg mx-auto space-y-3' : 'p-6 max-w-6xl mx-auto space-y-5'}>
      <header className="space-y-1">
        <h1 className={`font-bold text-slate-900 ${isPhone ? 'text-xl' : 'text-2xl'}`}>
          Enter Marks
        </h1>
        {sheet.isAdmin && (
          <p className="flex items-center gap-2 text-xs text-blue-700 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2 w-fit">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Admin mode: all learners in the selected class
          </p>
        )}
        <SaveStatus
          status={sheet.status}
          error={sheet.saveError}
          blocked={sheet.blocked}
          onRetry={() => void sheet.saveNow()}
        />
      </header>

      {isPhone ? (
        <>
          {!ready && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
              <MarksFilters sheet={sheet} />
            </div>
          )}
          {ready ? <MarksPhoneEntry sheet={sheet} /> : <EmptyState sheet={sheet} />}
        </>
      ) : (
        <>
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
            <MarksFilters
              sheet={sheet}
              extra={sheet.classId ? <AddLearner sheet={sheet} /> : undefined}
            />
          </div>
          {ready ? (
            <>
              <SummaryCards summary={sheet.summary} />
              <MarksDesktopGrid sheet={sheet} />
            </>
          ) : (
            <EmptyState sheet={sheet} />
          )}
        </>
      )}
    </div>
  );
}

function EmptyState({ sheet }: { sheet: MarksSheet }) {
  let title: string;
  let detail: string;
  if (sheet.loading) {
    title = 'Loading…';
    detail = '';
  } else if (!sheet.classId) {
    if (!sheet.isAdmin && sheet.classes.length === 0) {
      title = 'No class assigned yet';
      detail = 'Ask your school admin to assign you to a class.';
    } else {
      title = 'Select a class to begin';
      detail = 'Subjects load from the class curriculum level.';
    }
  } else if (!sheet.selectedClass?.level_id) {
    title = 'This class has no level';
    detail = 'Ask an admin to set a level for this class.';
  } else if (sheet.subjects.length === 0) {
    title = 'No subjects for this level';
    detail = 'Ask an admin to assign subjects to this level.';
  } else {
    title = 'No learners in this class yet';
    detail = 'Use "Add learner" to enrol learners (on a laptop or wider screen).';
  }
  return (
    <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-10 text-center">
      <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" aria-hidden="true" />
      <p className="font-medium text-slate-600">{title}</p>
      {detail && <p className="text-sm text-slate-400 mt-1">{detail}</p>}
    </div>
  );
}

function AddLearner({ sheet }: { sheet: MarksSheet }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add() {
    if (!name.trim()) return;
    setBusy(true);
    const err = await sheet.addLearner(name);
    setBusy(false);
    if (err) {
      setError(err);
      return;
    }
    setError('');
    setName('');
    setOpen(false);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-11 flex items-center gap-2 border border-slate-200 hover:border-blue-300 hover:bg-blue-50 text-slate-700 text-sm font-medium px-4 rounded-xl"
      >
        <UserPlus className="w-4 h-4" aria-hidden="true" />
        Add learner
      </button>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 w-full">
      <label htmlFor="new-learner-name" className="sr-only">
        New learner's full name
      </label>
      <input
        id="new-learner-name"
        type="text"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void add();
          if (e.key === 'Escape') setOpen(false);
        }}
        placeholder="Learner's full name…"
        className="flex-1 min-w-48 min-h-11 border border-slate-200 rounded-xl px-3 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <button
        type="button"
        onClick={() => void add()}
        disabled={busy || !name.trim()}
        className="min-h-11 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium px-4 rounded-xl"
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
        {busy ? 'Adding…' : 'Add'}
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="min-h-11 px-4 rounded-xl border border-slate-200 text-sm text-slate-700"
      >
        Cancel
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-red-700">
          Couldn't add learner: {error}
        </p>
      )}
    </div>
  );
}
