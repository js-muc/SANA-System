import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { MarksSheet } from '../../hooks/useMarksSheet';
import type { Student } from '../../lib/supabase';
import { round1, typedPercent } from '../../lib/marks';
import LevelBadge from './LevelBadge';

/**
 * Option A: every learner in the class for one subject.
 * Enter or ↓ moves to the next learner's box, ↑ moves back.
 */
export default function MarksDesktopGrid({ sheet }: { sheet: MarksSheet }) {
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const [removeTarget, setRemoveTarget] = useState<Student | null>(null);
  const [actionError, setActionError] = useState('');

  function focusRow(index: number) {
    const el = inputs.current[index];
    if (el) {
      el.focus();
      el.select();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>, index: number) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusRow(index + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusRow(index - 1);
    }
  }

  const maxLabel = sheet.max ?? '?';

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      {actionError && (
        <p
          role="alert"
          className="px-5 py-3 text-sm text-red-700 bg-red-50 border-b border-red-200"
        >
          {actionError}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">
            {sheet.subject?.name} marks, {sheet.term} {sheet.year}, {sheet.assessment}
          </caption>
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-left text-slate-700">
              <th scope="col" className="px-4 py-3 w-12 font-semibold">
                #
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Learner
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Score
              </th>
              <th scope="col" className="px-4 py-3 w-20 font-semibold">
                %
              </th>
              <th scope="col" className="px-4 py-3 w-24 font-semibold">
                Level
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {sheet.students.map((student, index) => {
              const value = sheet.values[student.id] ?? '';
              const error = sheet.invalid[student.id];
              const percent = typedPercent(value, sheet.max);
              const errorId = `mark-error-${student.id}`;
              return (
                <tr key={student.id} className={error ? 'bg-red-50/40' : undefined}>
                  <td className="px-4 py-2 text-slate-500 tabular-nums">{index + 1}</td>
                  <td className="px-4 py-2">
                    <LearnerCell
                      student={student}
                      onRename={async (name) => {
                        setActionError((await sheet.renameLearner(student.id, name)) ?? '');
                      }}
                      onRemove={() => setRemoveTarget(student)}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <input
                        ref={(el) => {
                          inputs.current[index] = el;
                        }}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={value}
                        onChange={(e) => {
                          sheet.setMark(student.id, e.target.value);
                          sheet.scheduleSave();
                        }}
                        onKeyDown={(e) => onKeyDown(e, index)}
                        placeholder="—"
                        aria-label={`Score for ${student.name}, out of ${maxLabel}`}
                        aria-invalid={!!error}
                        aria-describedby={error ? errorId : undefined}
                        className={`w-20 h-11 text-center border rounded-lg px-2 text-sm focus:outline-none focus:ring-2 ${
                          error
                            ? 'border-red-400 bg-red-50 text-red-800 focus:ring-red-400'
                            : 'border-slate-200 bg-white focus:ring-blue-500'
                        }`}
                      />
                      <span className="text-slate-500" aria-hidden="true">
                        / {maxLabel}
                      </span>
                      {error && (
                        <span id={errorId} className="text-xs font-medium text-red-700">
                          Not saved: {error}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2 tabular-nums text-slate-700">
                    {percent === null ? '—' : `${round1(percent)}%`}
                  </td>
                  <td className="px-4 py-2">
                    {percent !== null && <LevelBadge percent={percent} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {removeTarget && (
        <RemoveDialog
          student={removeTarget}
          onCancel={() => setRemoveTarget(null)}
          onConfirm={async () => {
            const target = removeTarget;
            setRemoveTarget(null);
            setActionError((await sheet.removeLearner(target.id)) ?? '');
          }}
        />
      )}
    </div>
  );
}

function LearnerCell({
  student,
  onRename,
  onRemove,
}: {
  student: Student;
  onRename: (name: string) => Promise<void>;
  onRemove: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(student.name);
  const wrapper = useRef<HTMLDivElement>(null);
  const editInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  useEffect(() => {
    if (editing) editInput.current?.select();
  }, [editing]);

  async function commit() {
    setEditing(false);
    if (name.trim() && name.trim() !== student.name) await onRename(name);
    else setName(student.name);
  }

  if (editing) {
    return (
      <input
        ref={editInput}
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void commit();
          if (e.key === 'Escape') {
            setName(student.name);
            setEditing(false);
          }
        }}
        onBlur={() => void commit()}
        aria-label={`New name for ${student.name}`}
        className="w-full min-h-11 border border-blue-300 rounded-lg px-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
    );
  }

  return (
    <div ref={wrapper} className="relative flex items-center gap-1">
      <span className="font-medium text-slate-900 truncate">{student.name}</span>
      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}
        aria-label={`More actions for ${student.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className="ml-auto min-h-11 min-w-11 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
      >
        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
      </button>
      {menuOpen && (
        <div
          role="menu"
          aria-label={`Actions for ${student.name}`}
          onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}
          className="absolute right-0 top-full z-20 mt-1 w-40 rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setName(student.name);
              setEditing(true);
            }}
            className="flex w-full min-h-11 items-center gap-2 px-3 text-sm text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onRemove();
            }}
            className="flex w-full min-h-11 items-center gap-2 px-3 text-sm text-red-700 hover:bg-red-50"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

function RemoveDialog({
  student,
  onCancel,
  onConfirm,
}: {
  student: Student;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="remove-learner-title"
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-sm text-center"
      >
        <h2 id="remove-learner-title" className="text-lg font-bold text-slate-900 mb-2">
          Remove learner
        </h2>
        <p className="text-sm text-slate-600 mb-4">
          Remove <span className="font-semibold">"{student.name}"</span> from this class?
          <br />
          <span className="text-xs text-red-600">All their marks will also be deleted.</span>
        </p>
        <div className="flex gap-2 justify-center">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="min-h-11 px-4 rounded-xl border border-slate-200 text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}
