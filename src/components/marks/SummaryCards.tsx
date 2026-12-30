import type { MarksSummary } from '../../hooks/useMarksSheet';

function Card({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'red';
}) {
  return (
    <div
      className={`rounded-2xl border p-4 ${
        tone === 'red' ? 'bg-red-50 border-red-200' : 'bg-white border-slate-100 shadow-sm'
      }`}
    >
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd
        className={`mt-1 text-2xl font-bold ${tone === 'red' ? 'text-red-700' : 'text-slate-900'}`}
      >
        {value}
      </dd>
    </div>
  );
}

/** Entered, class average, below expectation and not saved. */
export default function SummaryCards({ summary }: { summary: MarksSummary }) {
  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <Card label="Entered" value={`${summary.entered} of ${summary.total}`} />
      <Card
        label="Class average"
        value={summary.averagePercent === null ? '—' : `${summary.averagePercent}%`}
      />
      <Card label="Below expectation" value={String(summary.belowExpectation)} />
      <Card
        label="Not saved"
        value={String(summary.notSaved)}
        tone={summary.notSaved > 0 ? 'red' : 'neutral'}
      />
    </dl>
  );
}
