// State and autosave for the marks entry screen (one class, one subject, one
// term + year + assessment at a time). Both the laptop grid and the phone
// keypad use this hook; they differ only in when they ask it to save.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Class, Student, Subject } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { CURRENT_YEAR, DEFAULT_ASSESSMENT, TERMS } from '../lib/terms';
import { DEFAULT_MAX_SCORE, averagePercent, parseMaxScore, round1, toPercent } from '../lib/marks';
import { planSubjectSave, type SavedMark, type SubjectSavePlan } from '../lib/scoreSheet';
import { getSubLevelInfo } from '../lib/riskEngine';

/** How long the laptop grid waits after the last keystroke before saving. */
export const AUTOSAVE_DELAY_MS = 700;

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export type MarksSummary = {
  entered: number;
  total: number;
  /** Class average as a %, rounded to 1 decimal; null when nothing is entered. */
  averagePercent: number | null;
  /** Learners at BE1 or BE2. */
  belowExpectation: number;
  /** Learners whose mark is invalid and so is not saved. */
  notSaved: number;
};

type SaveContext = {
  key: string;
  subjectId: string;
  subjectName: string;
  term: string;
  year: string;
  assessment: string;
};

const ON_CONFLICT = 'student_id,subject_id,term,year,assessment';

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) return String(err.message);
  return 'Unknown error';
}

function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  const next = { ...map };
  delete next[key];
  return next;
}

export function useMarksSheet() {
  const { user, profile } = useAuth();
  const userId = user?.id ?? null;
  const schoolId = profile?.school_id ?? null;
  const isAdmin = profile?.role === 'admin';

  // ── Filters ────────────────────────────────────────────────────────────────
  const [classes, setClasses] = useState<Class[]>([]);
  const [classId, setClassId] = useState('');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [term, setTerm] = useState(TERMS[0]);
  const [year, setYear] = useState(CURRENT_YEAR);
  const [assessment, setAssessment] = useState(DEFAULT_ASSESSMENT);

  // ── Learners and marks ─────────────────────────────────────────────────────
  const [students, setStudents] = useState<Student[]>([]);
  const [structureLoading, setStructureLoading] = useState(false);
  const [structureVersion, setStructureVersion] = useState(0);
  const [marksLoading, setMarksLoading] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, SavedMark>>({});
  const [maxInput, setMaxInputState] = useState(String(DEFAULT_MAX_SCORE));

  // ── Save status ────────────────────────────────────────────────────────────
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState('');

  // Autosave reads the latest values through refs, so a debounced save never
  // works on a stale copy of the grid.
  const valuesRef = useRef(values);
  const savedRef = useRef(saved);
  const maxRef = useRef(maxInput);
  const studentsRef = useRef(students);
  const ctxRef = useRef<SaveContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const activeRef = useRef(0);
  const settledRef = useRef<SaveStatus>('idle');

  const selectedClass = classes.find((c) => c.id === classId) ?? null;
  const subject = subjects.find((s) => s.id === subjectId) ?? null;
  const context: SaveContext | null =
    classId && subject
      ? {
          key: [classId, subject.id, term, year, assessment].join('|'),
          subjectId: subject.id,
          subjectName: subject.name,
          term,
          year,
          assessment,
        }
      : null;
  const contextKey = context?.key ?? '';
  useEffect(() => {
    ctxRef.current = context;
  });

  const writeValues = useCallback((next: Record<string, string>) => {
    valuesRef.current = next;
    setValues(next);
  }, []);
  const writeSaved = useCallback((next: Record<string, SavedMark>) => {
    savedRef.current = next;
    setSaved(next);
  }, []);
  const writeMax = useCallback((next: string) => {
    maxRef.current = next;
    setMaxInputState(next);
  }, []);
  const writeStudents = useCallback((next: Student[]) => {
    studentsRef.current = next;
    setStudents(next);
  }, []);

  // ── Saving ─────────────────────────────────────────────────────────────────
  const writePlan = useCallback(
    async (ctx: SaveContext, plan: SubjectSavePlan): Promise<string | null> => {
      if (plan.upserts.length > 0) {
        const rows = plan.upserts.map((e) => ({
          ...e,
          term: ctx.term,
          year: ctx.year,
          assessment: ctx.assessment,
          teacher_id: userId,
          school_id: schoolId,
        }));
        const { error } = await supabase.from('scores').upsert(rows, { onConflict: ON_CONFLICT });
        if (error) return errorMessage(error);
      }
      if (plan.deletes.length > 0) {
        const { error } = await supabase
          .from('scores')
          .delete()
          .eq('subject_id', ctx.subjectId)
          .eq('term', ctx.term)
          .eq('year', ctx.year)
          .eq('assessment', ctx.assessment)
          .in('student_id', plan.deletes);
        if (error) return errorMessage(error);
      }
      return null;
    },
    [userId, schoolId]
  );

  /**
   * Saves every valid change in the current subject column now. The plan is
   * worked out straight away (before any await), so calling this just before
   * the filters change saves the column the teacher was working on.
   */
  const flush = useCallback((): Promise<void> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const ctx = ctxRef.current;
    if (!ctx || !userId) return queueRef.current;

    const rows = studentsRef.current.map((s) => ({
      studentId: s.id,
      studentName: s.name,
      value: valuesRef.current[s.id] ?? '',
    }));
    const plan = planSubjectSave(
      { id: ctx.subjectId, name: ctx.subjectName },
      rows,
      maxRef.current,
      savedRef.current
    );

    if (plan.blocked || (plan.upserts.length === 0 && plan.deletes.length === 0)) {
      if (activeRef.current === 0) setStatus((s) => (s === 'pending' ? settledRef.current : s));
      return queueRef.current;
    }

    activeRef.current += 1;
    setStatus('saving');
    const job = queueRef.current.then(async () => {
      const error = await writePlan(ctx, plan);
      activeRef.current -= 1;
      if (error) {
        settledRef.current = 'error';
        setSaveError(error);
        setStatus('error');
        return;
      }
      if (ctxRef.current?.key === ctx.key) {
        const next = { ...savedRef.current };
        for (const e of plan.upserts) next[e.student_id] = { score: e.score, max: e.max_score };
        for (const id of plan.deletes) delete next[id];
        writeSaved(next);
      }
      if (activeRef.current === 0) {
        // This save included every earlier change, so any earlier failure is now fixed.
        settledRef.current = 'saved';
        setSaveError('');
        setStatus('saved');
      }
    });
    queueRef.current = job;
    return job;
  }, [userId, writePlan, writeSaved]);

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  /** Saves after the teacher stops typing for AUTOSAVE_DELAY_MS. */
  const scheduleSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setStatus((s) => (s === 'saving' ? s : 'pending'));
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void flushRef.current();
    }, AUTOSAVE_DELAY_MS);
  }, []);

  // Save anything still waiting when the page is left.
  useEffect(
    () => () => {
      if (timerRef.current) void flushRef.current();
    },
    []
  );

  /** Saves the old column, then clears the grid before the filters change. */
  function beginContextChange() {
    void flush();
    writeValues({});
    writeSaved({});
    settledRef.current = 'idle';
    setStatus('idle');
    setSaveError('');
  }

  // ── Loading ────────────────────────────────────────────────────────────────
  // Teachers see only the classes assigned to them; admins see every class in
  // their school (as before #34). RLS enforces the same on the server.
  useEffect(() => {
    if (!userId || !schoolId) return;
    let cancelled = false;
    const q = supabase
      .from('classes')
      .select('*, level:levels(*)')
      .eq('school_id', schoolId)
      .order('name');
    if (!isAdmin) q.eq('teacher_id', userId);
    q.then(({ data }) => {
      if (!cancelled) setClasses((data as Class[] | null) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, schoolId, isAdmin]);

  // A teacher with one class gets it selected straight away.
  useEffect(() => {
    if (!isAdmin && classes.length === 1 && !classId) setClassId(classes[0].id);
  }, [classes, isAdmin, classId]);

  // Learners and the class level's subjects.
  const levelId = selectedClass?.level_id ?? null;
  useEffect(() => {
    if (!userId || !classId) {
      writeStudents([]);
      setSubjects([]);
      setSubjectId('');
      return;
    }
    let cancelled = false;
    setStructureLoading(true);
    const studentsQ = supabase.from('students').select('*').eq('class_id', classId).order('name');
    if (!isAdmin) studentsQ.eq('teacher_id', userId);
    Promise.all([
      studentsQ,
      levelId
        ? supabase.from('level_subjects').select('subject:subjects(*)').eq('level_id', levelId)
        : Promise.resolve({ data: [] }),
    ]).then(([studentsRes, subjectsRes]) => {
      if (cancelled) return;
      const subjectList = ((subjectsRes.data ?? []) as unknown as { subject: Subject | null }[])
        .map((ls) => ls.subject)
        .filter((s): s is Subject => !!s)
        .sort((a, b) => a.name.localeCompare(b.name));
      writeStudents((studentsRes.data as Student[] | null) ?? []);
      setSubjects(subjectList);
      setSubjectId((cur) =>
        subjectList.some((s) => s.id === cur) ? cur : (subjectList[0]?.id ?? '')
      );
      setStructureLoading(false);
      setStructureVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, classId, levelId, isAdmin, writeStudents]);

  // Saved marks for the chosen subject, term, year and assessment.
  useEffect(() => {
    const ctx = ctxRef.current;
    const ids = studentsRef.current.map((s) => s.id);
    if (!contextKey || !ctx || ids.length === 0) {
      writeValues({});
      writeSaved({});
      writeMax(String(DEFAULT_MAX_SCORE));
      return;
    }
    let cancelled = false;
    setMarksLoading(true);
    supabase
      .from('scores')
      .select('student_id, score, max_score')
      .in('student_id', ids)
      .eq('subject_id', ctx.subjectId)
      .eq('term', ctx.term)
      .eq('year', ctx.year)
      .eq('assessment', ctx.assessment)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setSaveError(`Couldn't load saved marks: ${errorMessage(error)}`);
          setStatus('error');
        }
        const nextSaved: Record<string, SavedMark> = {};
        let max = 0;
        for (const r of (data ?? []) as {
          student_id: string;
          score: number;
          max_score: number;
        }[]) {
          const m = { score: Number(r.score), max: Number(r.max_score ?? DEFAULT_MAX_SCORE) };
          nextSaved[r.student_id] = m;
          // A column shares one out-of mark; if older rows ever differ, start from the highest.
          max = Math.max(max, m.max);
        }
        writeSaved(nextSaved);
        writeValues(
          Object.fromEntries(Object.entries(nextSaved).map(([id, m]) => [id, String(m.score)]))
        );
        writeMax(String(max || DEFAULT_MAX_SCORE));
        setMarksLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // structureVersion: reload when the class's learners have been (re)loaded.
  }, [contextKey, structureVersion, writeValues, writeSaved, writeMax]);

  // ── Filter changes ─────────────────────────────────────────────────────────
  function selectClass(id: string) {
    if (id === classId) return;
    beginContextChange();
    writeStudents([]);
    setClassId(id);
  }
  function selectSubject(id: string) {
    if (id === subjectId) return;
    beginContextChange();
    setSubjectId(id);
  }
  function selectTermYear(nextTerm: string, nextYear: string) {
    if (nextTerm === term && nextYear === year) return;
    beginContextChange();
    setTerm(nextTerm);
    setYear(nextYear);
  }
  function selectAssessment(next: string) {
    if (next === assessment) return;
    beginContextChange();
    setAssessment(next);
  }

  // ── Editing ────────────────────────────────────────────────────────────────
  /** Changes a learner's mark on screen; the caller decides when to save. */
  function setMark(studentId: string, value: string) {
    writeValues({ ...valuesRef.current, [studentId]: value });
  }
  function setMaxInput(value: string) {
    writeMax(value);
    scheduleSave();
  }

  // ── Learners ───────────────────────────────────────────────────────────────
  async function addLearner(name: string): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed || !classId || !userId) return null;
    const { data, error } = await supabase
      .from('students')
      .insert({ name: trimmed, class_id: classId, teacher_id: userId, school_id: schoolId })
      .select()
      .single();
    if (error || !data) return errorMessage(error);
    writeStudents(
      [...studentsRef.current, data as Student].sort((a, b) => a.name.localeCompare(b.name))
    );
    return null;
  }

  async function renameLearner(id: string, name: string): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const { error } = await supabase.from('students').update({ name: trimmed }).eq('id', id);
    if (error) return errorMessage(error);
    writeStudents(studentsRef.current.map((s) => (s.id === id ? { ...s, name: trimmed } : s)));
    return null;
  }

  async function removeLearner(id: string): Promise<string | null> {
    const { error } = await supabase.from('students').delete().eq('id', id);
    if (error) return errorMessage(error);
    writeStudents(studentsRef.current.filter((s) => s.id !== id));
    writeValues(without(valuesRef.current, id));
    writeSaved(without(savedRef.current, id));
    return null;
  }

  // ── Derived ────────────────────────────────────────────────────────────────
  const plan = useMemo(
    () =>
      planSubjectSave(
        { id: subject?.id ?? '', name: subject?.name ?? 'This subject' },
        students.map((s) => ({ studentId: s.id, studentName: s.name, value: values[s.id] ?? '' })),
        maxInput,
        saved
      ),
    [subject, students, values, maxInput, saved]
  );
  const max = parseMaxScore(maxInput);

  const summary: MarksSummary = useMemo(() => {
    const marks =
      max === null
        ? []
        : students
            .map((s) => (values[s.id] ?? '').trim())
            .filter((v, i) => v !== '' && !plan.invalid[students[i].id])
            .map((v) => ({ score: Number(v), max }));
    return {
      entered: marks.length,
      total: students.length,
      averagePercent: marks.length > 0 ? round1(averagePercent(marks)) : null,
      belowExpectation: marks.filter(
        (m) => getSubLevelInfo(toPercent(m.score, m.max)).majorLevel === 'BE'
      ).length,
      notSaved: Object.keys(plan.invalid).length,
    };
  }, [students, values, plan, max]);

  return {
    isAdmin,
    // filters
    classes,
    classId,
    selectedClass,
    subjects,
    subjectId,
    subject,
    term,
    year,
    assessment,
    selectClass,
    selectSubject,
    selectTermYear,
    selectAssessment,
    // grid
    students,
    values,
    saved,
    maxInput,
    max,
    invalid: plan.invalid,
    blocked: plan.blocked,
    summary,
    loading: structureLoading || marksLoading,
    setMark,
    setMaxInput,
    // saving
    status,
    saveError,
    scheduleSave,
    saveNow: flush,
    // learners
    addLearner,
    renameLearner,
    removeLearner,
  };
}

export type MarksSheet = ReturnType<typeof useMarksSheet>;
