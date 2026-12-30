import type { ReactNode } from 'react';
import type { MarksSheet } from '../../hooks/useMarksSheet';
import { ASSESSMENTS, TERMS, yearOptions } from '../../lib/terms';

const SELECT =
  'w-full min-h-11 border border-slate-200 rounded-xl px-3 text-sm text-slate-900 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500';
const LABEL = 'block text-xs font-medium text-slate-500 mb-1.5 uppercase tracking-wide';

/** Class, Term (with year), Assessment, Subject and "Out of". */
export default function MarksFilters({ sheet, extra }: { sheet: MarksSheet; extra?: ReactNode }) {
  const maxInvalid = sheet.max === null || sheet.blocked !== null;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex-1 min-w-44">
        <label htmlFor="marks-class" className={LABEL}>
          Class
        </label>
        <select
          id="marks-class"
          value={sheet.classId}
          onChange={(e) => sheet.selectClass(e.target.value)}
          className={SELECT}
        >
          <option value="">— Select a class —</option>
          {sheet.classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.level?.name ? ` (${c.level.name})` : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="min-w-40">
        <label htmlFor="marks-term" className={LABEL}>
          Term
        </label>
        <select
          id="marks-term"
          value={`${sheet.term}|${sheet.year}`}
          onChange={(e) => {
            const [term, year] = e.target.value.split('|');
            sheet.selectTermYear(term, year);
          }}
          className={SELECT}
        >
          {yearOptions().map((y) =>
            TERMS.map((t) => (
              <option key={`${t}|${y}`} value={`${t}|${y}`}>
                {t} {y}
              </option>
            ))
          )}
        </select>
      </div>

      <div className="min-w-40">
        <label htmlFor="marks-assessment" className={LABEL}>
          Assessment
        </label>
        <select
          id="marks-assessment"
          value={sheet.assessment}
          onChange={(e) => sheet.selectAssessment(e.target.value)}
          className={SELECT}
        >
          {ASSESSMENTS.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </div>

      <div className="flex-1 min-w-44">
        <label htmlFor="marks-subject" className={LABEL}>
          Subject
        </label>
        <select
          id="marks-subject"
          value={sheet.subjectId}
          onChange={(e) => sheet.selectSubject(e.target.value)}
          disabled={sheet.subjects.length === 0}
          className={SELECT}
        >
          {sheet.subjects.length === 0 && <option value="">—</option>}
          {sheet.subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <div className="w-28">
        <label htmlFor="marks-out-of" className={LABEL}>
          Out of
        </label>
        <input
          id="marks-out-of"
          type="number"
          min="1"
          step="0.5"
          inputMode="decimal"
          value={sheet.maxInput}
          onChange={(e) => sheet.setMaxInput(e.target.value)}
          aria-invalid={maxInvalid}
          className={`w-full min-h-11 border rounded-xl px-3 text-sm text-center focus:outline-none focus:ring-2 ${
            maxInvalid
              ? 'border-red-400 bg-red-50 focus:ring-red-400'
              : 'border-slate-200 bg-slate-50 focus:ring-blue-500'
          }`}
        />
      </div>

      {extra}
    </div>
  );
}
