import { useState, useMemo } from 'react';
import { useConfigStore } from '../stores/configStore';
import { PageHeader } from '../components/layout/PageHeader';
import { useTranslation } from '../i18n';
import type { AudioDynamics, HistoryItem, SpeechAnalysis } from '../types/config';

function formatScore(score: number): string {
  return `${Math.round(score)}`;
}

function DynamicsLineChart({ values, scaleMax, label }: {
  values: { timestamp: number; value: number }[];
  scaleMax: number;
  label: string;
}) {
  const points = values.map((entry, index) => ({
    x: values.length === 1 ? 180 : 10 + index * 340 / (values.length - 1),
    y: 78 - Math.min(1, entry.value / scaleMax) * 58,
  }));
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  const labelIndexes = new Set([0, Math.floor((values.length - 1) / 2), values.length - 1]);

  return (
    <div className="min-w-0 rounded-lg border border-surface-200 p-3 dark:border-surface-700">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium text-surface-700 dark:text-surface-200">{label}</p>
        <p className="shrink-0 text-sm tabular-nums text-surface-500 dark:text-surface-400">
          {values[values.length - 1].value}
        </p>
      </div>
      <svg viewBox="0 0 360 108" className="h-24 w-full text-brand-600 dark:text-brand-300" role="img" aria-label={label}>
        <line x1="10" y1="20" x2="350" y2="20" stroke="currentColor" className="opacity-10" />
        <line x1="10" y1="78" x2="350" y2="78" stroke="currentColor" className="opacity-20" />
        <text x="8" y="16" textAnchor="start" className="fill-current text-[9px] opacity-60">{scaleMax}</text>
        <text x="8" y="94" textAnchor="start" className="fill-current text-[9px] opacity-60">0</text>
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((point, index) => (
          <circle key={values[index].timestamp} cx={point.x} cy={point.y} r="3" fill="currentColor" />
        ))}
        {values.map((entry, index) => labelIndexes.has(index) && (
          <text key={entry.timestamp} x={points[index].x} y="101" textAnchor="middle" className="fill-current text-[9px] text-surface-400">
            {new Date(entry.timestamp).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })}
          </text>
        ))}
      </svg>
    </div>
  );
}

function PatternMetric({ label, score }: { label: string; score: number }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="truncate text-xs text-surface-500 dark:text-surface-400">{label}</span>
        <span className="shrink-0 text-xs tabular-nums text-surface-700 dark:text-surface-200">{formatScore(score)}</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-700"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(score)}
        aria-label={label}
      >
        <div className="h-full rounded-full bg-brand-500/70" style={{ width: `${score}%` }} />
      </div>
    </div>
  );
}

/** Simple deviation analytics over a series of speech analyses.
 *  Compares each new analysis against the user's personal baseline. */
export interface SpeechDeviationAnalysis {
  dateKey: string;
  /** Per-dimension deviation in points vs baseline */
  fluency: number;
  lexicalDiversity: number;
  syntacticComplexity: number;
  coherence: number;
  clarity: number;
  /** Overall deviation in points */
  overall: number;
  /** Trend vs previous analysis */
  trend: 'improving' | 'stable' | 'declining' | 'unknown';
  /** Unix timestamp of this analysis */
  analyzedAt: number;
}

/** Wrapper for per-utterance behavioral signals gathered during dictation. */
export interface DictationCaptureSnapshot {
  /** Date key (YYYY-MM-DD) */
  dateKey: string;
  /** Timestamp when the dictation ended */
  timestamp: number;
  /** Word count of the processed text */
  wordCount: number;
  /** Estimated speaking rate in words per minute */
  speakingWpm: number;
  /** Number of filler words detected */
  fillerCount: number;
  /** Number of self-corrections detected */
  selfCorrectionCount: number;
  /** Number of repetitions detected */
  repetitionCount: number;
  /** Average words per sentence */
  avgSentenceLength: number;
  /** Unique word ratio (type-token ratio, 0-1) */
  uniqueWordRatio: number;
  /** Vocabulary complexity level */
  vocabularyLevel: 'basic' | 'intermediate' | 'advanced';
  /** Raw text for reference */
  rawText: string;
  /** Processed text for reference */
  processedText: string;
  /** Duration in seconds */
  durationSec: number;
  /** Short label used for quick lookup */
  label: string;
}

function formatTrendLabel(trend: SpeechDeviationAnalysis['trend'], t: (key: string) => string): string {
  return t(`analysis.trend${trend[0].toUpperCase()}${trend.slice(1)}`);
}

export function AnalysisPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const history = useConfigStore((s) => s.config.history) || [];
  const [search, setSearch] = useState('');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const dynamicsHistory = useMemo(
    () => history
      .filter((item): item is HistoryItem & { audioDynamics: AudioDynamics } => Boolean(item.audioDynamics))
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-12),
    [history],
  );
  const recentDynamics = dynamicsHistory.slice(-4);
  const dynamicsAdvice = useMemo(() => {
    if (recentDynamics.length < 4) return '';
    const activity = recentDynamics.map((item) => item.audioDynamics.speechActivityPercent);
    const pauses = recentDynamics.map((item) => item.audioDynamics);
    const averagePauses = pauses.reduce((sum, item) => sum + item.pauseCount, 0) / pauses.length;
    const averagePauseDuration = pauses.reduce((sum, item) => sum + item.averagePauseDurationSec, 0) / pauses.length;
    const earlierActivity = (activity[0] + activity[1]) / 2;
    const latestActivity = (activity[2] + activity[3]) / 2;

    if (averagePauses >= 4 && averagePauseDuration >= 1) return t('analysis.advicePauses');
    if (earlierActivity - latestActivity >= 15) return t('analysis.adviceActivityDrop');
    if (latestActivity - earlierActivity >= 15) return t('analysis.adviceActivityRise');
    return t('analysis.adviceSteady');
  }, [recentDynamics, t]);
  const activitySeries = recentDynamics.map((item) => ({
    timestamp: item.timestamp,
    value: item.audioDynamics.speechActivityPercent,
  }));
  const pauseSeries = recentDynamics.map((item) => ({
    timestamp: item.timestamp,
    value: item.audioDynamics.pauseCount,
  }));
  const pauseScaleMax = Math.max(1, ...pauseSeries.map((entry) => entry.value));

  // Aggregate per-day analysis results from history items
  const dayAnalyses = useMemo(() => {
    const map = new Map<string, HistoryItem[]>();
    for (const item of history) {
      if (!item.analysis) continue;
      const date = new Date(item.timestamp);
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      if (!map.has(dateKey)) map.set(dateKey, []);
      map.get(dateKey)!.push(item);
    }
    return Array.from(map.entries()).map(([dateKey, items]) => ({
      dateKey,
      analyses: items.filter((i) => i.analysis).sort((a, b) => a.timestamp - b.timestamp),
      count: items.filter((i) => i.analysis).length,
    })).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [history]);

  // Chronological series of analyses for deviation tracking
  const chronologicalAnalyses = useMemo(() => {
    const list: { dateKey: string; analysis: SpeechAnalysis; count: number }[] = [];
    for (const d of dayAnalyses) {
      if (d.analyses.length > 0) {
        const latest = d.analyses[d.analyses.length - 1];
        if (latest.analysis) list.push({ dateKey: d.dateKey, analysis: latest.analysis, count: d.count });
      }
    }
    return list;
  }, [dayAnalyses]);

  // Compare each day with the earliest available analyses as a personal baseline.
  const deviationSeries = useMemo((): SpeechDeviationAnalysis[] => {
    const results: SpeechDeviationAnalysis[] = [];
    if (chronologicalAnalyses.length === 0) return results;

    // Build baseline from a window of the earliest analyses
    const baselineWindow = chronologicalAnalyses.slice(0, 7);
    if (baselineWindow.length === 0) return results;

    const baseline = {
      fluency: baselineWindow.reduce((s, a) => s + a.analysis.fluency, 0) / baselineWindow.length,
      lexicalDiversity: baselineWindow.reduce((s, a) => s + a.analysis.lexicalDiversity, 0) / baselineWindow.length,
      syntacticComplexity: baselineWindow.reduce((s, a) => s + a.analysis.syntacticComplexity, 0) / baselineWindow.length,
      coherence: baselineWindow.reduce((s, a) => s + a.analysis.coherence, 0) / baselineWindow.length,
      clarity: baselineWindow.reduce((s, a) => s + a.analysis.clarity, 0) / baselineWindow.length,
    };

    for (let i = 0; i < chronologicalAnalyses.length; i++) {
      const current = chronologicalAnalyses[i].analysis;
      const deviation: SpeechDeviationAnalysis = {
        dateKey: chronologicalAnalyses[i].dateKey,
        fluency: Math.round(current.fluency - baseline.fluency),
        lexicalDiversity: Math.round(current.lexicalDiversity - baseline.lexicalDiversity),
        syntacticComplexity: Math.round(current.syntacticComplexity - baseline.syntacticComplexity),
        coherence: Math.round(current.coherence - baseline.coherence),
        clarity: Math.round(current.clarity - baseline.clarity),
        overall: Math.round(current.overallScore - baselineWindow.reduce((s, a) => s + a.analysis.overallScore, 0) / baselineWindow.length),
        trend: 'stable',
        analyzedAt: current.analyzedAt,
      };

      // Determine trend vs previous
      if (i > 0) {
        const prev = chronologicalAnalyses[i - 1].analysis.overallScore;
        const curr = current.overallScore;
        if (curr > prev + 3) deviation.trend = 'improving';
        else if (curr < prev - 3) deviation.trend = 'declining';
        else deviation.trend = 'stable';
      }

      results.push(deviation);
    }

    return results;
  }, [chronologicalAnalyses]);

  const deviationByDate = new Map(deviationSeries.map((deviation) => [deviation.dateKey, deviation]));

  const filteredAnalyses = useMemo(() => {
    if (!search.trim()) return chronologicalAnalyses;
    const q = search.toLowerCase();
    return chronologicalAnalyses.filter((a) =>
      a.analysis.disclaimer.includes(q) ||
      a.analysis.overallScore.toString().includes(q) ||
      a.dateKey.toLowerCase().includes(q)
    );
  }, [chronologicalAnalyses, search]);

  const selectedAnalysis = selectedDateKey
    ? chronologicalAnalyses.find((entry) => entry.dateKey === selectedDateKey)
    : undefined;
  const averageWpm = chronologicalAnalyses.length
    ? chronologicalAnalyses.reduce((sum, entry) => sum + entry.analysis.details.speakingWpm, 0) / chronologicalAnalyses.length
    : 0;

  function formatDateKey(dateKey: string): string {
    if (!dateKey) return '';
    return new Date(`${dateKey}T00:00:00`).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function formatWpm(wpm: number): string {
    return wpm.toFixed(0);
  }

  return (
    <div className={embedded ? '' : 'flex-1 flex flex-col overflow-hidden'}>
      {/* Header */}
      {!embedded && (
      <PageHeader
        title={t('analysis.title')}
        actions={
          <div className="flex items-center gap-2">
            {chronologicalAnalyses.length > 0 && (
              <div className="relative">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-surface-400">
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('analysis.search')}
                  className="w-48 bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-surface-800 dark:text-surface-200 placeholder-surface-400 dark:placeholder-surface-600 focus:outline-none focus:border-brand-500"
                />
              </div>
            )}
          </div>
        }
      />
      )}

      <main className={embedded ? '' : 'flex-1 overflow-y-auto px-6 pb-6'}>
        <div className={embedded ? 'space-y-6' : 'mx-auto max-w-4xl space-y-6'}>
          {chronologicalAnalyses.length > 0 && (
            <section aria-labelledby="analysis-summary-heading">
              <div className="mb-3">
                <h2 id="analysis-summary-heading" className="text-sm font-semibold text-surface-800 dark:text-surface-200">
                  {t('analysis.summaryTitle')}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                  {t('analysis.summaryHint')}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-surface-200 bg-white p-4 dark:border-surface-800 dark:bg-surface-850">
                  <p className="text-xs text-surface-500 dark:text-surface-400">{t('analysis.overallScore')}</p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <p className="text-2xl font-semibold tabular-nums text-surface-800 dark:text-surface-100">
                      {formatScore(chronologicalAnalyses[chronologicalAnalyses.length - 1].analysis.overallScore)}
                    </p>
                    <span className="text-xs text-surface-400">/ 100</span>
                  </div>
                </div>
                <div className="rounded-xl border border-surface-200 bg-white p-4 dark:border-surface-800 dark:bg-surface-850">
                  <p className="text-xs text-surface-500 dark:text-surface-400">{t('analysis.speakingRate')}</p>
                  <div className="mt-1 flex items-baseline gap-2">
                    <p className="text-2xl font-semibold tabular-nums text-surface-800 dark:text-surface-100">{formatWpm(averageWpm)}</p>
                    <span className="text-xs text-surface-400">{t('analysis.wordsPerMinute')}</span>
                  </div>
                </div>
              </div>
              {deviationSeries.length > 0 && (
                <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">
                  {t('analysis.trendSummary', {
                    trend: formatTrendLabel(deviationSeries[deviationSeries.length - 1].trend, t),
                  })}
                </p>
              )}
            </section>
          )}

          {dynamicsHistory.length > 0 && (
            <section aria-labelledby="audio-dynamics-heading">
              <div className="mb-3">
                <h2 id="audio-dynamics-heading" className="text-sm font-semibold text-surface-800 dark:text-surface-200">
                  {t('analysis.audioDynamicsTitle')}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                  {t(dynamicsHistory.length < 4 ? 'analysis.recordingsUntilTrend' : 'analysis.recordingTrendCount', {
                    n: Math.min(dynamicsHistory.length, 4),
                  })}
                </p>
              </div>
              <div className="rounded-xl border border-surface-200 bg-white p-4 dark:border-surface-800 dark:bg-surface-850">
                {dynamicsHistory.length < 4 ? (
                  <p className="text-xs leading-relaxed text-surface-500 dark:text-surface-400">{t('analysis.audioDynamicsHint')}</p>
                ) : (
                  <>
                    <div className="grid gap-4 md:grid-cols-2">
                      <DynamicsLineChart values={activitySeries} scaleMax={100} label={t('analysis.speechActivity')} />
                      <DynamicsLineChart values={pauseSeries} scaleMax={pauseScaleMax} label={t('analysis.pauseCount')} />
                    </div>
                    <div className="mt-3 border-t border-surface-100 pt-3 text-xs leading-relaxed text-surface-600 dark:border-surface-700 dark:text-surface-300">
                      <p>{dynamicsAdvice}</p>
                      <p className="mt-1 text-[11px] text-surface-400">{t('analysis.audioDynamicsDisclaimer')}</p>
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          <section aria-labelledby="analysis-history-heading">
            <div className="mb-3">
              <h2 id="analysis-history-heading" className="text-sm font-semibold text-surface-800 dark:text-surface-200">
                {t('analysis.patternHistory')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                {t('analysis.patternHistoryHint')}
              </p>
            </div>
            {chronologicalAnalyses.length === 0 ? (
              <div className="rounded-xl border border-surface-200 bg-white px-6 py-12 text-center dark:border-surface-800 dark:bg-surface-850">
                <p className="text-sm font-medium text-surface-700 dark:text-surface-200">{t('analysis.noAnalyses')}</p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-surface-500 dark:text-surface-400">{t('analysis.noAnalysesHint')}</p>
              </div>
            ) : filteredAnalyses.length === 0 ? (
              <p className="rounded-xl border border-surface-200 px-4 py-8 text-center text-sm text-surface-500 dark:border-surface-800 dark:text-surface-400">
                {t('history.noMatches')}
              </p>
            ) : (
              <div className="space-y-3">
                {filteredAnalyses.map((entry) => {
                  const deviation = deviationByDate.get(entry.dateKey);
                  const dimensions = [
                    [t('analysis.fluency'), entry.analysis.fluency],
                    [t('analysis.vocabularyVariety'), entry.analysis.lexicalDiversity],
                    [t('analysis.sentenceStructure'), entry.analysis.syntacticComplexity],
                    [t('analysis.topicFlow'), entry.analysis.coherence],
                    [t('analysis.clarity'), entry.analysis.clarity],
                  ] as const;
                  return (
                    <button
                      type="button"
                      key={entry.dateKey}
                      onClick={() => setSelectedDateKey(entry.dateKey)}
                      className="w-full rounded-xl border border-surface-200 bg-white p-4 text-left transition-colors hover:border-surface-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:border-surface-800 dark:bg-surface-850 dark:hover:border-surface-700"
                    >
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-surface-800 dark:text-surface-100">{formatDateKey(entry.dateKey)}</p>
                          <p className="mt-0.5 text-xs text-surface-500 dark:text-surface-400">
                            {entry.count} {entry.count === 1 ? t('analysis.analysisCountSingular') : t('analysis.analysisCount')}
                            {deviation && ` · ${t('analysis.trend')}: ${formatTrendLabel(deviation.trend, t)}`}
                          </p>
                        </div>
                        <span className="text-xs text-surface-500 dark:text-surface-400">
                          {t('analysis.speakingRate')}: <span className="font-medium tabular-nums text-surface-700 dark:text-surface-200">{formatWpm(entry.analysis.details.speakingWpm)} {t('analysis.wordsPerMinute')}</span>
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                        {dimensions.map(([label, score]) => (
                          <PatternMetric key={label} label={label} score={score} />
                        ))}
                      </div>
                      <div className="mt-4 flex items-center justify-between border-t border-surface-100 pt-3 text-xs dark:border-surface-700">
                        <span className="text-surface-500 dark:text-surface-400">{t('analysis.viewDetails')}</span>
                        <span className="text-surface-400" aria-hidden="true">→</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Detail modal: one analysis in full */}
      {selectedAnalysis && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
          <div className="mx-4 flex max-h-[85vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-xl dark:border-surface-800 dark:bg-surface-900">
            <div className="flex items-center justify-between px-5 py-4 border-b border-surface-200 dark:border-surface-800">
              <h3 className="text-sm font-semibold text-surface-800 dark:text-surface-200">
                {t('analysis.detailTitle')}
              </h3>
              <button
                onClick={() => setSelectedDateKey(null)}
                aria-label={t('common.close')}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            {selectedAnalysis && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* Overall */}
                <div className="flex items-center gap-3">
                  <div className="text-4xl font-semibold tabular-nums text-surface-800 dark:text-surface-100">
                    {formatScore(selectedAnalysis.analysis.overallScore)}
                  </div>
                  <div className="flex-1">
                    <div className="h-2 rounded-full bg-surface-200 dark:bg-surface-700 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand-500/70"
                        style={{ width: `${selectedAnalysis.analysis.overallScore}%` }}
                      />
                    </div>
                    <p className="text-xs text-surface-500 mt-1">{t('analysis.overallScore')} · / 100</p>
                  </div>
                </div>

                {/* Dimensions */}
                <div className="grid grid-cols-2 gap-3">
                  {([
                    [t('analysis.fluency'), selectedAnalysis.analysis.fluency],
                    [t('analysis.vocabularyVariety'), selectedAnalysis.analysis.lexicalDiversity],
                    [t('analysis.sentenceStructure'), selectedAnalysis.analysis.syntacticComplexity],
                    [t('analysis.topicFlow'), selectedAnalysis.analysis.coherence],
                    [t('analysis.clarity'), selectedAnalysis.analysis.clarity],
                  ] as const).map(([label, score]) => (
                    <div key={label} className="rounded-lg border border-surface-200 p-3 dark:border-surface-700">
                      <PatternMetric label={label} score={score} />
                    </div>
                  ))}
                </div>

                {/* Details */}
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3">
                    <p className="text-xs text-surface-500 mb-1">{t('analysis.wpm')}</p>
                    <p className="font-mono text-lg text-surface-800 dark:text-surface-200">
                      {formatWpm(selectedAnalysis.analysis.details.speakingWpm)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3">
                    <p className="text-xs text-surface-500 mb-1">{t('analysis.uniqueWords')}</p>
                    <p className="font-mono text-lg text-surface-800 dark:text-surface-200">
                      {(selectedAnalysis.analysis.details.uniqueWordRatio * 100).toFixed(0)}%
                    </p>
                  </div>
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3">
                    <p className="text-xs text-surface-500 mb-1">{t('analysis.filler')}</p>
                    <p className="font-mono text-lg text-surface-800 dark:text-surface-200">
                      {selectedAnalysis.analysis.details.fillerWordCount}
                    </p>
                  </div>
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3">
                    <p className="text-xs text-surface-500 mb-1">{t('analysis.vocabulary')}</p>
                    <p className="font-mono text-lg text-surface-800 dark:text-surface-200">
                      {selectedAnalysis.analysis.details.vocabularyLevel}
                    </p>
                  </div>
                </div>

                {/* Trend */}
                {deviationByDate.has(selectedAnalysis.dateKey) && (
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3">
                    <p className="text-[10px] text-surface-400 mb-1">{t('analysis.trend')}</p>
                    <p className="text-sm font-medium text-surface-700 dark:text-surface-200">
                      {formatTrendLabel(deviationByDate.get(selectedAnalysis.dateKey)!.trend, t)}
                    </p>
                    <p className="text-[10px] text-surface-400 mt-1">
                      {formatDateKey(selectedAnalysis.dateKey)}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
