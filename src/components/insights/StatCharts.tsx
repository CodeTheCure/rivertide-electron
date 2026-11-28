import { useTranslation } from '../../i18n';
import { formatHour, type DayCell } from '../../utils/insightsStats';

const ACCENT = '#3b82f6';

const LEVEL_STYLES: Record<DayCell['level'], string> = {
  0: 'bg-surface-200/70 dark:bg-white/[0.05]',
  1: 'bg-[#3b82f6]/30 dark:bg-[#3b82f6]/35',
  2: 'bg-[#3b82f6]/55 dark:bg-[#3b82f6]/55',
  3: 'bg-[#3b82f6]/80 dark:bg-[#3b82f6]/80',
  4: 'bg-[#3b82f6]',
};

const TOOLTIP =
  'pointer-events-none absolute z-30 hidden whitespace-nowrap rounded-lg bg-surface-900 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-white shadow-xl group-hover:block dark:bg-white dark:text-surface-900';

interface StreakHeatmapProps {
  heatmap: DayCell[][];
  weekStarts: Date[];
  currentStreak: number;
  bestStreak: number;
}

/** GitHub-style contribution grid with month labels and a Less→More legend. */
export function StreakHeatmap({ heatmap, weekStarts, currentStreak, bestStreak }: StreakHeatmapProps) {
  const { t } = useTranslation();
  const unit = currentStreak === 1 ? t('insights.dayStreak') : t('insights.dayStreakPlural');
  const bestUnit = bestStreak === 1 ? t('insights.day') : t('insights.days');

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[20px] font-semibold tracking-tight text-surface-900 dark:text-surface-50">
          {`${currentStreak} ${unit}`}
        </h2>
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-surface-400 dark:text-surface-500">
          {`${t('insights.longest')} | ${bestStreak} ${bestUnit}`}
        </span>
      </div>

      <div className="mt-5">
        <div className="mb-1.5 flex gap-[5px]">
          {weekStarts.map((weekStart, index) => {
            const previous = weekStarts[index - 1];
            const show = !previous || previous.getMonth() !== weekStart.getMonth();
            return (
              <span
                key={weekStart.getTime()}
                className="w-[13px] shrink-0 text-[9px] leading-none text-surface-400 dark:text-surface-500"
              >
                {show ? weekStart.toLocaleString(undefined, { month: 'short' }) : ''}
              </span>
            );
          })}
        </div>
        <div className="flex gap-[5px]">
          {heatmap.map((week) => (
            <div key={week[0].date.getTime()} className="flex flex-col gap-[5px]">
              {week.map((day) => (
                <span key={day.date.getTime()} className="group relative flex">
                  <span className={`h-[13px] w-[13px] rounded-[3px] transition group-hover:ring-1 group-hover:ring-surface-900/30 dark:group-hover:ring-white/50 ${LEVEL_STYLES[day.level]}`} />
                  <span className={`${TOOLTIP} bottom-full left-1/2 mb-1.5 -translate-x-1/2 text-center`}>
                    <span className="block font-semibold">
                      {day.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                    </span>
                    <span className="block font-normal opacity-80">
                      {day.sessions} {t('insights.sessions')}
                      {day.words > 0 ? ` · ${day.words.toLocaleString()} ${t('insights.words')}` : ''}
                    </span>
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between text-[10px] text-surface-400 dark:text-surface-500">
          <div className="flex items-center gap-1.5">
            <span>{t('insights.less')}</span>
            {[0, 1, 2, 3, 4].map((level) => (
              <span key={level} className={`h-[11px] w-[11px] rounded-[3px] ${LEVEL_STYLES[level as DayCell['level']]}`} />
            ))}
            <span>{t('insights.more')}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-[11px] w-[11px] rounded-[3px] border border-surface-300 dark:border-surface-600" />
            <span>{t('insights.today')}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PeakHoursChartProps {
  hourly: number[];
  busiestHour: number;
}

/** 24 rounded bars, tallest highlighted, with hover detail per hour. */
export function PeakHoursChart({ hourly, busiestHour }: PeakHoursChartProps) {
  const { t } = useTranslation();
  const busiest = Math.max(...hourly, 0);
  const total = hourly.reduce((sum, count) => sum + count, 0);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[20px] font-semibold tracking-tight text-surface-900 dark:text-surface-50">
          {t('insights.peakHours')}
        </h2>
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-surface-400 dark:text-surface-500">
          {busiest > 0 ? `${t('insights.busiest')} | ${formatHour(busiestHour)}` : ''}
        </span>
      </div>

      <div className="mt-6 flex h-[150px] items-end gap-[7px]">
        {hourly.map((count, hour) => {
          const height = busiest > 0 ? Math.max(6, Math.round((count / busiest) * 100)) : 6;
          const isBusiest = count > 0 && count === busiest;
          const share = total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <div key={hour} className="group relative flex h-full flex-1 items-end">
              <div
                className="w-full rounded-full transition-colors"
                style={{ height: `${height}%`, backgroundColor: isBusiest ? ACCENT : undefined }}
              >
                {!isBusiest && (
                  <div className="h-full w-full rounded-full bg-surface-200 transition-colors group-hover:bg-surface-300 dark:bg-white/[0.09] dark:group-hover:bg-white/[0.16]" />
                )}
              </div>
              <span className={`${TOOLTIP} bottom-full left-1/2 mb-1.5 -translate-x-1/2 text-center`}>
                <span className="block font-semibold">{`${formatHour(hour)} – ${formatHour((hour + 1) % 24)}`}</span>
                <span className="block font-normal opacity-80">
                  {`${count} ${t('insights.sessions')} · ${share}%`}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex justify-between text-[12px] text-surface-400 dark:text-surface-500">
        {[0, 6, 12, 18, 23].map((hour) => (
          <span key={hour}>{formatHour(hour)}</span>
        ))}
      </div>
    </div>
  );
}
