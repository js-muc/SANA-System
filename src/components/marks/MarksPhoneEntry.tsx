import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Delete, SlidersHorizontal } from 'lucide-react';
import type { MarksSheet } from '../../hooks/useMarksSheet';
import { markError, round1, typedPercent } from '../../lib/marks';
import LevelBadge from './LevelBadge';
import MarksFilters from './MarksFilters';
import SummaryCards from './SummaryCards';

const MAX_DIGITS = 4;
const KEY =
  'h-14 rounded-2xl text-xl font-semibold bg-white border border-slate-200 text-slate-900 active:bg-slate-100 disabled:opacity-40';

/**
 * Option D: one learner at a time with an on-screen keypad.
 * Next on the keypad saves the mark and moves on; the arrows move without saving.
 * The score box is not an input, so the phone keyboard never opens.
 */
export default function MarksPhoneEntry({ sheet }: { sheet: MarksSheet }) {
  const { students } = sheet;
  const [index, setIndex] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [finished, setFinished] = useState(false);

  const last = students.length - 1;
  const position = Math.min(index, Math.max(last, 0));
  const learner = students[position];
  const storedValue = learner ? (sheet.values[learner.id] ?? '') : '';

  // What the teacher is typing for this learner; it only reaches the sheet on Next.
  const [draft, setDraft] = useState(storedValue);
  useEffect(() => {
    setDraft(storedValue);
  }, [learner?.id, storedValue]);

  const error = draft !== '' && sheet.max !== null ? markError(draft, sheet.max) : null;
  const percent = typedPercent(draft, sheet.max);

  function goTo(next: number) {
    setFinished(false);
    setIndex(Math.max(0, Math.min(last, next)));
  }

  function press(digit: string) {
    setDraft((d) => (d === '0' ? digit : d + digit).slice(0, MAX_DIGITS));
  }

  function next() {
    if (!learner || error) return;
    sheet.setMark(learner.id, draft);
    void sheet.saveNow();
    if (position < last) goTo(position + 1);
    else setFinished(true);
  }

  const { entered, total } = sheet.summary;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="font-bold text-slate-900 truncate">
              {sheet.selectedClass?.name ?? 'No class'} · {sheet.subject?.name ?? 'No subject'}
            </p>
            <p className="text-sm text-slate-500">
              {sheet.term} {sheet.year} · {sheet.assessment} · Out of {sheet.max ?? '?'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            aria-expanded={showFilters}
            aria-controls="phone-filters"
            className="min-h-11 px-3 flex items-center gap-1.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            Change
          </button>
        </div>
        <div className="mt-3">
          <div className="flex justify-between text-xs text-slate-500 mb-1">
            <span id="phone-progress-label">
              {entered} of {total} entered
            </span>
          </div>
          <div
            role="progressbar"
            aria-labelledby="phone-progress-label"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={entered}
            className="h-2 rounded-full bg-slate-100 overflow-hidden"
          >
            <div
              className="h-full bg-blue-600 transition-all"
              style={{ width: `${total > 0 ? (entered / total) * 100 : 0}%` }}
            />
          </div>
        </div>
        {showFilters && (
          <div id="phone-filters" className="mt-4 pt-4 border-t border-slate-100 space-y-4">
            <MarksFilters sheet={sheet} />
            <SummaryCards summary={sheet.summary} />
          </div>
        )}
      </div>

      {learner && (
        <>
          {/* Learner */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goTo(position - 1)}
              disabled={position === 0}
              aria-label="Previous learner"
              className="min-h-11 min-w-11 flex items-center justify-center rounded-xl border border-slate-200 bg-white disabled:opacity-40"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="flex-1 text-center min-w-0">
              <p className="text-xs text-slate-500">
                Learner {position + 1} of {students.length}
              </p>
              <p className="font-semibold text-slate-900 truncate" data-testid="phone-learner-name">
                {learner.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => goTo(position + 1)}
              disabled={position === last}
              aria-label="Skip to next learner without saving"
              className="min-h-11 min-w-11 flex items-center justify-center rounded-xl border border-slate-200 bg-white disabled:opacity-40"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Score */}
          <div
            className={`rounded-2xl border-2 p-5 text-center ${
              error ? 'border-red-400 bg-red-50' : 'border-slate-200 bg-white'
            }`}
          >
            <output
              aria-live="polite"
              aria-label={`Mark for ${learner.name}`}
              className={`block text-5xl font-bold tabular-nums ${
                error ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {draft === '' ? '—' : draft}
              <span className="text-2xl font-medium text-slate-400"> / {sheet.max ?? '?'}</span>
            </output>
            <div className="mt-3 min-h-8 flex items-center justify-center gap-2">
              {error ? (
                <p role="alert" className="text-sm font-medium text-red-700">
                  Not saved: {error}
                </p>
              ) : percent !== null ? (
                <>
                  <span className="text-lg font-semibold text-slate-700">{round1(percent)}%</span>
                  <LevelBadge percent={percent} size="lg" />
                </>
              ) : (
                <span className="text-sm text-slate-400">No mark (absent)</span>
              )}
            </div>
          </div>

          {finished && (
            <p role="status" className="text-center text-sm text-slate-600">
              That was the last learner in the class.
            </p>
          )}

          {/* Keypad */}
          <div className="grid grid-cols-3 gap-2" aria-label="Mark keypad" role="group">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} type="button" onClick={() => press(d)} className={KEY}>
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDraft((d) => d.slice(0, -1))}
              disabled={draft === ''}
              aria-label="Delete last digit"
              className={`${KEY} flex items-center justify-center`}
            >
              <Delete className="w-6 h-6" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => press('0')} className={KEY}>
              0
            </button>
            <button
              type="button"
              onClick={next}
              disabled={!!error}
              className="h-14 rounded-2xl text-lg font-semibold bg-blue-600 text-white active:bg-blue-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
