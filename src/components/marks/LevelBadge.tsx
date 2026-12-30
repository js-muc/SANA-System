import { getSubLevelInfo, levelTone, type LevelTone } from '../../lib/riskEngine';

const TONE_CLASSES: Record<LevelTone, string> = {
  red: 'bg-red-100 text-red-800 border-red-200',
  yellow: 'bg-amber-100 text-amber-900 border-amber-300',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

/** The 8-level CBC sub-level (EE1 … BE2) for a percentage. */
export default function LevelBadge({
  percent,
  size = 'sm',
}: {
  percent: number;
  size?: 'sm' | 'lg';
}) {
  const info = getSubLevelInfo(percent);
  const tone = levelTone(info.subLevel);
  return (
    <span
      data-tone={tone}
      title={info.descriptor}
      className={`inline-flex items-center rounded-full border font-semibold ${
        size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs'
      } ${TONE_CLASSES[tone]}`}
    >
      {info.subLevel}
    </span>
  );
}
