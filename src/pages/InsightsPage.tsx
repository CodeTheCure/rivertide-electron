import { useMemo } from 'react';
import { useConfigStore } from '../stores/configStore';
import { useTranslation } from '../i18n';
import { computeInsights, formatMinutes, formatNumber, formatTimeSaved } from '../utils/insightsStats';
import { PeakHoursChart, StreakHeatmap } from '../components/insights/StatCharts';
import { AnalysisPage } from './AnalysisPage';

/* ── Small shared pieces ── */

function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <section
      className={`relative overflow-hidden rounded-[24px] border border-surface-200/70 bg-white/70 p-7 dark:border-white/[0.06] dark:bg-[#232323] ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-500/[0.07] via-transparent to-brand-400/[0.09] dark:from-brand-400/[0.08] dark:to-brand-300/[0.04]"
      />
      <div className="relative z-10">{children}</div>
    </section>
  );
}

function StatRows({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <div className="mt-5 space-y-3 border-t border-surface-200/70 pt-5 dark:border-white/[0.08]">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-3">
          <span className="text-[14px] text-surface-500 dark:text-surface-400">{row.label}</span>
          <span className="text-[14px] font-semibold text-surface-900 dark:text-surface-100">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

function BigStat({
  value,
  unit,
  label,
  rows,
  children,
}: {
  value: string;
  unit?: string;
  label: string;
  rows: Array<{ label: string; value: string }>;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-baseline gap-2">
        <span className="text-[46px] font-semibold leading-none tracking-tight text-surface-900 dark:text-surface-50">
          {value}
        </span>
        {unit && <span className="text-[15px] font-medium text-surface-500 dark:text-surface-400">{unit}</span>}
      </div>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-surface-400 dark:text-surface-500">
        {label}
      </p>
      {children}
      <StatRows rows={rows} />
    </Card>
  );
}

export function InsightsPage() {
  const history = useConfigStore((s) => s.config.history) || [];
  const { t } = useTranslation();
  const data = useMemo(() => computeInsights(history), [history]);

  const weekdayLabel = (date: Date) => date.toLocaleString(undefined, { weekday: 'short' });

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1080px] px-8 py-8">
        {/* Header */}
        <div className="mb-7 flex items-center justify-between gap-4">
          <h1 className="text-[30px] font-semibold tracking-tight text-surface-900 dark:text-surface-50">
            {t('insights.title')}
          </h1>
          <div className="rt-btn inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium text-surface-600 dark:text-surface-300">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
            </svg>
            {t('insights.allTime')}
          </div>
        </div>

        {data.totalSessions === 0 ? (
          <Card className="flex flex-col items-center gap-3 py-16 text-center">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-surface-300 dark:text-surface-600" aria-hidden="true">
              <path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 4-6" />
            </svg>
            <p className="text-sm font-medium text-surface-700 dark:text-surface-300">{t('insights.emptyTitle')}</p>
            <p className="max-w-[320px] text-[13px] leading-relaxed text-surface-500 dark:text-surface-500">
              {t('insights.emptyBody')}
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {/* Top row */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <BigStat
                value={`${data.currentStreak}`}
                unit={data.currentStreak === 1 ? t('insights.day') : t('insights.days')}
                label={t('insights.currentStreak')}
                rows={[
                  { label: t('insights.dailyAverage'), value: `${data.dailyAvgSessions} ${t('insights.sessions')}` },
                  { label: t('insights.bestStreak'), value: `${data.bestStreak} ${data.bestStreak === 1 ? t('insights.day') : t('insights.days')}` },
                ]}
              >
                <div className="mt-5 flex items-center gap-1.5">
                  {data.last14.map((day) => (
                    <span
                      key={day.date.getTime()}
                      title={`${weekdayLabel(day.date)} · ${day.sessions} ${t('insights.sessions')}`}
                      className={`h-3.5 w-3.5 rounded-full ${
                        day.sessions > 0 ? 'bg-[#3b82f6]' : 'border border-surface-300 dark:border-surface-700'
                      }`}
                    />
                  ))}
                </div>
              </BigStat>

              <BigStat
                value={formatNumber(data.totalWords)}
                label={t('insights.totalWords')}
                rows={[
                  { label: t('insights.timeSaved'), value: formatTimeSaved(data.savedSeconds) },
                  { label: t('insights.totalSessions'), value: formatNumber(data.totalSessions) },
                  { label: t('insights.thisWeek'), value: `${formatNumber(data.weekWords)} ${t('insights.words')}` },
                ]}
              />

              <BigStat
                value={formatNumber(data.totalSessions)}
                label={t('insights.sessionsTitle')}
                rows={[
                  { label: t('insights.avgLength'), value: formatMinutes(data.avgSessionMinutes) },
                  { label: t('insights.wordsPerSession'), value: formatNumber(data.wordsPerSession) },
                ]}
              />

              <BigStat
                value={formatMinutes(data.totalMinutes)}
                label={t('dashboard.totalTime')}
                rows={[
                  { label: t('insights.totalSessions'), value: formatNumber(data.totalSessions) },
                  { label: t('insights.avgLength'), value: formatMinutes(data.avgSessionMinutes) },
                ]}
              />

              <BigStat
                value={`${data.avgWPM}`}
                unit="WPM"
                label={t('dashboard.avgSpeed')}
                rows={[
                  { label: t('insights.wordsPerSession'), value: formatNumber(data.wordsPerSession) },
                  { label: t('insights.totalWords'), value: formatNumber(data.totalWords) },
                ]}
              />

              <BigStat
                value={formatTimeSaved(data.savedSeconds)}
                label={t('dashboard.timeSaved')}
                rows={[
                  { label: t('insights.thisWeek'), value: `${formatNumber(data.weekWords)} ${t('insights.words')}` },
                  { label: t('insights.totalSessions'), value: formatNumber(data.totalSessions) },
                ]}
              />
            </div>

            {/* Streak heatmap */}
            <Card>
              <StreakHeatmap
                heatmap={data.heatmap}
                weekStarts={data.heatmapWeekStarts}
                currentStreak={data.currentStreak}
                bestStreak={data.bestStreak}
              />
            </Card>

            {/* Peak hours */}
            <Card>
              <PeakHoursChart hourly={data.hourly} busiestHour={data.busiestHour} />
            </Card>

            {/* Speech analysis, merged in from its old page */}
            <section aria-labelledby="insights-speech-analysis" className="pt-2">
              <h2
                id="insights-speech-analysis"
                className="mb-4 text-[24px] font-semibold tracking-tight text-surface-900 dark:text-surface-50"
              >
                {t('analysis.title')}
              </h2>
              <AnalysisPage embedded />
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
