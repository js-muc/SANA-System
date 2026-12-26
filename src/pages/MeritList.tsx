// MeritList.tsx — CBC Class Performance List
//
// Format matches screenshot 3:
//   Title: CBC CLASS PERFORMANCE LIST
//   Header row: School Name | Class | Term | Year
//   Columns: #  | Name | [Subject Score + Sub-Level] ... | Mean | Position
//   Footer row: Subject averages for the whole class
//
// Teacher selects class + term → scores load from DB → printable merit list.
// All data is scoped to the logged-in teacher's school (RLS enforced at DB level).

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { Trophy, Printer, BookOpen, ChevronDown, Info, Download } from 'lucide-react';
import React from 'react';
import { supabase } from '../lib/supabase';
import type { Class, Subject, Student } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { getSubLevelInfo, getSubLevelColor } from '../lib/riskEngine';
import { buildMeritRows, escapeHtml, sharedMaxScore, type MeritRow } from '../lib/meritList';
import type { Mark } from '../lib/marks';
import { TERMS, CURRENT_YEAR, yearOptions } from '../lib/terms';
import html2pdf from 'html2pdf.js';

// ── Print styles ───────────────────────────────────────────────────────────────
const PRINT_CSS = `
* { box-sizing:border-box; margin:0; padding:0; }
body { font-family:'Segoe UI',Arial,sans-serif; font-size:10px; color:#0f172a; background:#fff; padding:20px 24px; }
.report-title { text-align:center; font-size:16px; font-weight:900; text-transform:uppercase; letter-spacing:0.08em; color:#1e3a5f; margin-bottom:6px; }
.report-meta { text-align:center; font-size:11px; color:#475569; margin-bottom:14px; }
.meta-grid { display:flex; justify-content:center; gap:28px; margin-bottom:14px; font-size:11px; }
.meta-item { display:flex; gap:5px; }
.meta-label { font-weight:700; color:#374151; }
.meta-value { color:#111827; border-bottom:1px solid #94a3b8; min-width:80px; padding-bottom:1px; }
table { width:100%; border-collapse:collapse; table-layout:fixed; page-break-inside:auto; }
th { background:#1e3a5f; color:#fff; padding:6px 4px; text-align:center; font-size:9px; font-weight:700; border:1px solid #334155; white-space:normal; word-break:break-word; min-width:40px; }
th.name-col { text-align:left; white-space:nowrap; word-break:normal; }
th.subject-header { padding:6px 4px; height:40px; vertical-align:middle; }
th.subject-header .subject-label { display:block; font-size:9px; font-weight:700; text-align:center; line-height:1.2; padding:2px 4px; white-space:normal; }
th.score-sub-header { font-size:7.5px; background:#334155; padding:3px 2px; }
td { padding:4px 3px; border:1px solid #e2e8f0; font-size:9px; text-align:center; overflow:visible; text-overflow:ellipsis; white-space:normal; }
td.name-col { text-align:left; font-weight:600; white-space:normal; word-break:break-word; font-size:9px; }
td.score-cell { font-weight:700; }
td.sub-cell { font-size:8px; color:#475569; }
tr:nth-child(even) td { background:#f8fafc; }
.avg-row td { background:#1e3a5f !important; color:#fff; font-weight:700; font-size:8.5px; }
.pos-cell { font-weight:800; color:#1e3a5f; }
.footer-note { margin-top:12px; font-size:9px; color:#94a3b8; text-align:center; page-break-inside: avoid; white-space:nowrap; }
@media print { body { padding:10px 12px; } @page { size:A4 landscape; margin:10mm; } }
`;

export default function MeritList() {
  const { user, profile, school } = useAuth();
  const schoolId = profile?.school_id ?? null;
  const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin';

  const [classes, setClasses] = useState<Class[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('Term 1');
  const [selectedYear, setSelectedYear] = useState(CURRENT_YEAR);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  // subjectId → the out-of mark shared by the subject's marks, or null to show percentages.
  const [subjectMaxes, setSubjectMaxes] = useState<Record<string, number | null>>({});
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<MeritRow[]>([]);
  const [showPrintTip, setShowPrintTip] = useState(false);
  const [hasSeenPrintTip, setHasSeenPrintTip] = useState(false);

  // Load classes
  useEffect(() => {
    if (!user || !schoolId) return;
    supabase
      .from('classes')
      .select('*, level:levels(*)')
      .eq('school_id', schoolId)
      .order('name')
      .then(({ data }) => setClasses(data ?? []));
  }, [user, schoolId]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId]
  );

  // ── Load merit list data ────────────────────────────────────────────────────

  // Incremented on every load; a response is applied only if it is still the latest.
  const requestIdRef = useRef(0);

  const loadData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const isStale = () => requestId !== requestIdRef.current;

    if (!selectedClassId || !user) {
      setRows([]);
      setSubjects([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setRows([]);

    const levelId = classes.find((c) => c.id === selectedClassId)?.level_id ?? null;
    if (!levelId) {
      setSubjects([]);
      setLoading(false);
      return;
    }

    let studentsQuery = supabase
      .from('students')
      .select('*')
      .eq('class_id', selectedClassId)
      .order('name');
    if (!isAdmin) studentsQuery = studentsQuery.eq('teacher_id', user.id);

    const [subjectsRes, studentsRes] = await Promise.all([
      supabase
        .from('level_subjects')
        .select('subject:subjects(*)')
        .eq('level_id', levelId)
        .returns<{ subject: Subject | null }[]>(),
      studentsQuery.returns<Student[]>(),
    ]);
    if (isStale()) return;

    const subjectList = (subjectsRes.data ?? [])
      .map((ls) => ls.subject)
      .filter((sub): sub is Subject => sub !== null);
    const studentList = studentsRes.data ?? [];

    if (studentList.length === 0 || subjectList.length === 0) {
      setSubjects(subjectList);
      setLoading(false);
      return;
    }

    const { data: scoresData } = await supabase
      .from('scores')
      .select('student_id, subject_id, score, max_score')
      .in(
        'student_id',
        studentList.map((s) => s.id)
      )
      .eq('term', selectedTerm)
      .eq('year', selectedYear)
      .returns<{ student_id: string; subject_id: string; score: number; max_score: number }[]>();
    if (isStale()) return;

    // A term can hold several assessments; buildMeritRows averages their percentages.
    const markMap: Record<string, Record<string, Mark[]>> = {};
    for (const sc of scoresData ?? []) {
      ((markMap[sc.student_id] ??= {})[sc.subject_id] ??= []).push({
        score: Number(sc.score),
        max: Number(sc.max_score),
      });
    }

    setSubjects(subjectList);
    setSubjectMaxes(
      Object.fromEntries(subjectList.map((sub) => [sub.id, sharedMaxScore(sub.id, markMap)]))
    );
    setRows(buildMeritRows(studentList, subjectList, markMap));
    setLoading(false);
  }, [selectedClassId, selectedTerm, selectedYear, classes, user, isAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ── Subject averages (bottom row) ──────────────────────────────────────────

  const rankedRows = useMemo(() => rows.filter((r) => r.position !== null), [rows]);

  const subjectAverages = useMemo(() => {
    const avgs: Record<string, number> = {};
    for (const sub of subjects) {
      const vals = rankedRows
        .map((r) => r.percents[sub.id])
        .filter((v): v is number => v !== undefined);
      avgs[sub.id] =
        vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : 0;
    }
    return avgs;
  }, [rankedRows, subjects]);

  const classOverallMean = useMemo(() => {
    if (rankedRows.length === 0) return 0;
    return (
      Math.round((rankedRows.reduce((a, r) => a + r.mean, 0) / rankedRows.length) * 10) / 10
    );
  }, [rankedRows]);

  /** Raw marks when the subject has one out-of mark, otherwise percentages. */
  const markText = (row: MeritRow, subjectId: string): string | undefined => {
    if (row.percents[subjectId] === undefined) return undefined;
    return subjectMaxes[subjectId] != null
      ? String(row.marks[subjectId])
      : `${row.percents[subjectId]}%`;
  };
  const markHeader = (subjectId: string) => {
    const max = subjectMaxes[subjectId];
    return max != null ? `/${max}` : 'Score';
  };

  // ── Print ──────────────────────────────────────────────────────────────────

  function buildMeritListHTML(): string {
    const subjectHeaders = subjects
      .map(
        (sub) =>
          `<th colspan="2" class="subject-header"><div class="subject-label">${escapeHtml(sub.name)}</div></th>`
      )
      .join('');

    const subSubHeaders = subjects
      .map(
        (sub) =>
          `<th class="score-sub-header">${markHeader(sub.id)}</th><th class="score-sub-header">Sub</th>`
      )
      .join('');

    const dataRows = rows
      .map((row) => {
        const subjectCells = subjects
          .map((sub) => {
            const score = markText(row, sub.id);
            const sl = row.subLevels[sub.id] ?? '';
            return score !== undefined
              ? `<td class="score-cell">${score}</td><td class="sub-cell">${sl}</td>`
              : `<td>—</td><td>—</td>`;
          })
          .join('');

        const pos = row.position ?? '—';
        const flag = row.incomplete ? ' *' : '';
        return `<tr>
        <td style="text-align:center">${pos}</td>
        <td class="name-col">${escapeHtml(row.student.name)}${flag}</td>
        ${subjectCells}
        <td style="font-weight:800">${row.position === null ? '—' : `${row.mean}%`}</td>
        <td class="pos-cell">${pos}</td>
      </tr>`;
      })
      .join('');

    const avgCells = subjects
      .map((sub) => {
        const avg = subjectAverages[sub.id];
        const sl = avg > 0 ? getSubLevelInfo(avg).subLevel : '—';
        return `<td style="font-weight:800">${avg > 0 ? avg + '%' : '—'}</td><td>${sl}</td>`;
      })
      .join('');

    return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<title>Merit List — ${escapeHtml(selectedClass?.name)} ${escapeHtml(selectedTerm)} ${escapeHtml(selectedYear)}</title>
<style>${PRINT_CSS}</style>
</head><body>
<div class="report-title">CBC Class Performance List</div>
<div class="meta-grid">
  <div class="meta-item"><span class="meta-label">School:</span><span class="meta-value">${escapeHtml(school?.name)}</span></div>
  <div class="meta-item"><span class="meta-label">Class:</span><span class="meta-value">${escapeHtml(selectedClass?.name)}</span></div>
  <div class="meta-item"><span class="meta-label">Term:</span><span class="meta-value">${escapeHtml(selectedTerm)}</span></div>
  <div class="meta-item"><span class="meta-label">Year:</span><span class="meta-value">${escapeHtml(selectedYear)}</span></div>
</div>
<table>
  <thead>
    <tr>
      <th rowspan="2" style="width:28px">#</th>
      <th rowspan="2" class="name-col" style="min-width:110px">Name</th>
      ${subjectHeaders}
      <th rowspan="2" style="width:44px">Mean</th>
      <th rowspan="2" style="width:30px">Pos.</th>
    </tr>
    <tr>${subSubHeaders}</tr>
  </thead>
  <tbody>
    ${dataRows}
    <tr class="avg-row">
      <td colspan="2" style="text-align:left;padding-left:8px">CLASS AVERAGE</td>
      ${avgCells}
      <td>${classOverallMean}%</td>
      <td></td>
    </tr>
  </tbody>
</table>
${rows.some((r) => r.incomplete) ? '<div class="footer-note">* Some learning areas have no score; they count as 0 in the mean.</div>' : ''}
<div class="footer-note">Generated by SANA OS · ${new Date().toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
</body></html>`;
  }

  function downloadMeritList() {
    if (rows.length === 0) return;

    const html = buildMeritListHTML();

    const element = document.createElement('div');
    element.innerHTML = html;

    const opt = {
      margin: [10, 10, 20, 10] as [number, number, number, number],
      filename:
        `Merit-List_${selectedClass?.name ?? 'Class'}_${selectedTerm}_${selectedYear}.pdf`.replace(
          /\s+/g,
          '-'
        ),
      image: { type: 'jpeg' as const, quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' as const },
    };

    html2pdf().set(opt).from(element).save();
  }

  function printMeritList() {
    if (rows.length === 0) return;

    if (hasSeenPrintTip) {
      runActualPrint(); // already seen → print directly
    } else {
      setShowPrintTip(true); // first time → show modal
    }
  }

  function runActualPrint() {
    if (rows.length === 0) return;
    const html = buildMeritListHTML();
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;';
    iframe.src = url;

    document.body.appendChild(iframe);

    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();

      setTimeout(() => {
        document.body.removeChild(iframe);
        URL.revokeObjectURL(url);
      }, 2000);
    };
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  const hasData = rankedRows.length > 0 && subjects.length > 0;

  return (
    <div className="p-4 sm:p-6 max-w-full mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-9 h-9 bg-blue-700 rounded-xl flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Class Merit List</h1>
            <p className="text-sm text-slate-500">
              CBC class performance list — ranked by mean score · print-ready
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-48">
            <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-1.5">
              Class
            </label>
            <div className="relative">
              <select
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none pr-8"
              >
                <option value="">— Select class —</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.level?.name ? ` (${c.level.name})` : ''}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            </div>
          </div>

          <div className="min-w-32">
            <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-1.5">
              Term
            </label>
            <select
              value={selectedTerm}
              onChange={(e) => setSelectedTerm(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {TERMS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>

          <div className="min-w-28">
            <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-1.5">
              Year
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {yearOptions().map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {hasData && (
            <div className="flex items-center gap-2">
              <button
                onClick={downloadMeritList}
                className="flex items-center gap-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition shadow-sm"
              >
                <Download className="w-4 h-4" />
                Download
              </button>
              <button
                onClick={printMeritList}
                className="flex items-center gap-2 border border-slate-200 hover:border-blue-300 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-sm font-medium px-4 py-2.5 rounded-xl transition"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Empty state */}
      {!selectedClassId ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-14 text-center">
          <Trophy className="w-10 h-10 text-slate-200 mx-auto mb-3" />
          <p className="font-medium text-slate-500">Select a class to view the merit list</p>
          <p className="text-sm text-slate-400 mt-1">
            Scores entered in "Enter Scores" appear here ranked by performance.
          </p>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : !hasData ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-200 p-14 text-center">
          <BookOpen className="w-10 h-10 text-slate-200 mx-auto mb-3" />
          <p className="font-medium text-slate-500">No scores found for {selectedTerm} {selectedYear}</p>
          <p className="text-sm text-slate-400 mt-1">
            Enter scores in the "Enter Scores" page first.
          </p>
        </div>
      ) : (
        <>
          {/* Report header preview */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm mb-4 overflow-hidden">
            <div className="bg-blue-700 px-6 py-5 text-center">
              <h2 className="text-lg font-black text-white uppercase tracking-widest">
                CBC Class Performance List
              </h2>
              <p className="text-blue-200 text-sm mt-1">{school?.name ?? ''}</p>
            </div>
            <div className="px-6 py-3 flex flex-wrap gap-x-8 gap-y-1 bg-slate-50 border-b border-slate-100">
              {[
                { label: 'Class', value: selectedClass?.name ?? '' },
                { label: 'Term', value: selectedTerm },
                { label: 'Year', value: selectedYear },
                { label: 'Students', value: rows.length },
                { label: 'Ranked', value: rankedRows.length },
                { label: 'Subjects', value: subjects.length },
                { label: 'Class Mean', value: `${classOverallMean}%` },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-baseline gap-1.5 text-sm">
                  <span className="font-bold text-slate-600 text-xs">{label}:</span>
                  <span className="font-semibold text-slate-900">{value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Merit list table */}
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                {/* Header */}
                <thead>
                  <tr className="bg-slate-800 text-white">
                    <th className="px-3 py-3 text-center font-bold w-10 border-r border-slate-700">
                      #
                    </th>
                    <th className="px-4 py-3 text-left font-bold min-w-36 border-r border-slate-700">
                      Student Name
                    </th>
                    {subjects.map((sub) => (
                      <th
                        key={sub.id}
                        colSpan={2}
                        className="px-2 py-3 text-center font-bold border-r border-slate-700"
                      >
                        <div
                          style={{
                            fontSize: '10px',
                            textAlign: 'center',
                            lineHeight: '1.2',
                            padding: '2px 4px',
                            whiteSpace: 'normal',
                          }}
                        >
                          {sub.name}
                        </div>
                      </th>
                    ))}
                    <th className="px-3 py-3 text-center font-bold w-16 border-r border-slate-700">
                      Mean
                    </th>
                    <th className="px-3 py-3 text-center font-bold w-12">Pos.</th>
                  </tr>
                  {/* Sub-header: Score | Sub for each subject */}
                  <tr className="bg-slate-700 text-slate-200">
                    <th className="border-r border-slate-600" />
                    <th className="border-r border-slate-600" />
                    {subjects.map((sub) => (
                      <React.Fragment key={sub.id}>
                        <th className="px-2 py-1.5 text-center text-[9px] font-medium border-r border-slate-600">
                          {markHeader(sub.id)}
                        </th>
                        <th className="px-2 py-1.5 text-center text-[9px] font-medium border-r border-slate-600">
                          Sub
                        </th>
                      </React.Fragment>
                    ))}
                    <th className="border-r border-slate-600" />
                    <th />
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, idx) => {
                    // Position medal colors
                    const posClass =
                      row.position === null
                        ? 'bg-slate-50 opacity-60'
                        : row.position === 1
                        ? 'bg-amber-50'
                        : row.position === 2
                          ? 'bg-slate-50'
                          : row.position === 3
                            ? 'bg-orange-50'
                            : idx % 2 === 0
                              ? 'bg-white'
                              : 'bg-slate-50/50';

                    return (
                      <tr
                        key={row.student.id}
                        className={`${posClass} hover:bg-blue-50/30 transition`}
                      >
                        <td className="px-3 py-3 text-center font-bold text-slate-500 border-r border-slate-100">
                          {row.position ?? '—'}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900 border-r border-slate-100">
                          {row.student.name}
                          {row.incomplete && (
                            <span
                              title="Some learning areas have no score; they count as 0 in the mean"
                              className="ml-1.5 text-[9px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded"
                            >
                              incomplete
                            </span>
                          )}
                          {row.position === null && (
                            <span className="ml-1.5 text-[9px] font-medium text-slate-500">
                              no scores
                            </span>
                          )}
                        </td>
                        {subjects.map((sub) => {
                          const score = markText(row, sub.id);
                          const sl = row.subLevels[sub.id];
                          return (
                            <React.Fragment key={sub.id}>
                              <td className="px-2 py-3 text-center font-bold text-slate-900 border-r border-slate-50">
                                {score !== undefined ? (
                                  score
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-2 py-3 text-center border-r border-slate-100">
                                {sl ? (
                                  <span
                                    className={`text-[9px] font-black px-1.5 py-0.5 rounded ${getSubLevelColor(sl)}`}
                                  >
                                    {sl}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 text-[9px]">—</span>
                                )}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="px-3 py-3 text-center border-r border-slate-100">
                          <span className="font-black text-slate-900">
                            {row.position === null ? '—' : `${row.mean}%`}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className={`font-black text-sm ${
                              row.position === 1
                                ? 'text-amber-600'
                                : row.position === 2
                                  ? 'text-slate-500'
                                  : row.position === 3
                                    ? 'text-orange-600'
                                    : 'text-slate-700'
                            }`}
                          >
                            {row.position ?? '—'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Class average row */}
                  <tr className="bg-blue-700 text-white border-t-2 border-blue-800">
                    <td className="px-3 py-3 text-center font-bold text-blue-200" />
                    <td className="px-4 py-3 font-black text-white text-xs uppercase tracking-wide border-r border-blue-600">
                      Class Average
                    </td>
                    {subjects.map((sub) => {
                      const avg = subjectAverages[sub.id];
                      const sl = avg > 0 ? getSubLevelInfo(avg).subLevel : null;
                      return (
                        <React.Fragment key={sub.id}>
                          <td className="px-2 py-3 text-center font-black text-white border-r border-blue-600">
                            {avg > 0 ? `${avg}%` : '—'}
                          </td>
                          <td className="px-2 py-3 text-center border-r border-blue-600">
                            {sl ? (
                              <span className="text-[9px] font-black bg-blue-500 text-white px-1.5 py-0.5 rounded">
                                {sl}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </React.Fragment>
                      );
                    })}
                    <td className="px-3 py-3 text-center font-black text-white border-r border-blue-600">
                      {classOverallMean}%
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Footer actions */}
            <div className="px-5 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Info className="w-3.5 h-3.5" />
                {rankedRows.length} of {rows.length} students ranked · Mean over all{' '}
                {subjects.length} learning areas (missing = 0)
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={downloadMeritList}
                  className="flex items-center gap-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold px-5 py-2.5 rounded-xl transition shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  Download
                </button>
                <button
                  onClick={printMeritList}
                  className="flex items-center gap-2 border border-slate-200 hover:border-blue-300 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-sm font-medium px-4 py-2.5 rounded-xl transition"
                >
                  <Printer className="w-4 h-4" />
                  Print
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      {showPrintTip && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-[90%] max-w-sm text-center">
            <h3 className="text-lg font-bold text-slate-900 mb-2">Print Tip</h3>

            <p className="text-sm text-slate-600 mb-4">
              Disable <span className="font-semibold">"Headers and Footers"</span> in print
              settings.
            </p>

            <div className="flex gap-2 justify-center">
              {/* Cancel */}
              <button
                onClick={() => {
                  setShowPrintTip(false);
                  setHasSeenPrintTip(true); // don't show again
                }}
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
              >
                Cancel
              </button>

              {/* Continue */}
              <button
                onClick={() => {
                  setShowPrintTip(false);
                  setHasSeenPrintTip(true); // mark as seen

                  setTimeout(() => {
                    runActualPrint();
                  }, 200);
                }}
                className="bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
