import type { HistoryItem } from '../types/config';

/**
 * Aggregations for the Insights page, computed from the local dictation
 * history. Pure functions so the page stays presentational and the numbers
 * are easy to reason about (and test).
 */

const DAY_MS = 86_400_000;
/** Average typing speed used for the "time saved" estimate. */
const TYPING_WPM = 40;

export interface DayCell {
  /** Local midnight of the day. */
  date: Date;
  sessions: number;
  words: number;
  /** 0–4, GitHub-contribution style. */
  level: 0 | 1 | 2 | 3 | 4;
}

export interface AppUsage {
  name: string;
  sessions: number;
  percent: number;
}

export interface InsightsData {
  totalWords: number;
  totalSessions: number;
  totalMinutes: number;
  savedMinutes: number;
  savedSeconds: number;
  weekWords: number;
  weekSessions: number;
  activeDays: number;
  dailyAvgSessions: number;
  currentStreak: number;
  bestStreak: number;
  avgSessionMinutes: number;
  wordsPerSession: number;
  avgWPM: number;
  appsUsed: number;
  apps: AppUsage[];
  /** Oldest → newest, last 14 days. */
  last14: DayCell[];
  /** Columns of 7 days (Sun → Sat), oldest week first. */
  heatmap: DayCell[][];
  /** Heatmap column start dates, for month labels. */
  heatmapWeekStarts: Date[];
  hourly: number[];
  busiestHour: number;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function levelFor(sessions: number): DayCell['level'] {
  if (sessions <= 0) return 0;
  if (sessions === 1) return 1;
  if (sessions <= 3) return 2;
  if (sessions <= 6) return 3;
  return 4;
}

function isValid(item: HistoryItem): boolean {
  return !(item.error && !item.processedText);
}

export function computeInsights(history: HistoryItem[], now: number = Date.now()): InsightsData {
  const today = startOfDay(new Date(now));
  const counts = new Map<number, { sessions: number; words: number }>();

  let totalWords = 0;
  let totalSessions = 0;
  let totalMs = 0;
  let weekWords = 0;
  let weekSessions = 0;
  const weekCutoff = now - 7 * DAY_MS;
  const hourly = new Array<number>(24).fill(0);
  const appCounts = new Map<string, number>();

  for (const item of history) {
    if (!isValid(item)) continue;
    const ts = item.timestamp || 0;
    const words = item.wordCount || 0;
    const duration = item.durationMs || 0;

    totalWords += words;
    totalSessions += 1;
    totalMs += duration;
    if (ts >= weekCutoff) {
      weekWords += words;
      weekSessions += 1;
    }

    const dayStart = startOfDay(new Date(ts)).getTime();
    const entry = counts.get(dayStart) ?? { sessions: 0, words: 0 };
    entry.sessions += 1;
    entry.words += words;
    counts.set(dayStart, entry);

    hourly[new Date(ts).getHours()] += 1;

    const app = (item.sourceApp || '').trim();
    if (app) appCounts.set(app, (appCounts.get(app) ?? 0) + 1);
  }

  // ── Streaks ──
  const hasSessionsOn = (date: Date) => (counts.get(date.getTime())?.sessions ?? 0) > 0;

  let currentStreak = 0;
  const cursor = new Date(today);
  if (!hasSessionsOn(cursor)) cursor.setDate(cursor.getDate() - 1);
  while (hasSessionsOn(cursor)) {
    currentStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  let bestStreak = 0;
  let run = 0;
  let previous: number | null = null;
  for (const key of [...counts.keys()].sort((a, b) => a - b)) {
    if ((counts.get(key)?.sessions ?? 0) === 0) continue;
    run = previous !== null && key - previous === DAY_MS ? run + 1 : 1;
    if (run > bestStreak) bestStreak = run;
    previous = key;
  }

  // ── Calendar cells ──
  const cellFor = (date: Date): DayCell => {
    const entry = counts.get(date.getTime());
    const sessions = entry?.sessions ?? 0;
    return { date, sessions, words: entry?.words ?? 0, level: levelFor(sessions) };
  };

  const last14: DayCell[] = [];
  for (let i = 13; i >= 0; i -= 1) {
    const day = new Date(today);
    day.setDate(day.getDate() - i);
    last14.push(cellFor(day));
  }

  // 16 weeks ending with the current week; columns start on Sunday.
  const heatmap: DayCell[][] = [];
  const heatmapWeekStarts: Date[] = [];
  const thisWeekStart = new Date(today);
  thisWeekStart.setDate(thisWeekStart.getDate() - thisWeekStart.getDay());
  for (let w = 15; w >= 0; w -= 1) {
    const weekStart = new Date(thisWeekStart);
    weekStart.setDate(weekStart.getDate() - w * 7);
    heatmapWeekStarts.push(weekStart);
    const column: DayCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const day = new Date(weekStart);
      day.setDate(day.getDate() + d);
      column.push(cellFor(day));
    }
    heatmap.push(column);
  }

  // ── Apps ──
  const appsTotal = [...appCounts.values()].reduce((sum, n) => sum + n, 0);
  const apps: AppUsage[] = [...appCounts.entries()]
    .map(([name, sessions]) => ({
      name,
      sessions,
      percent: appsTotal > 0 ? Math.round((sessions / appsTotal) * 100) : 0,
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const totalMinutes = Math.round(totalMs / 60000);
  const savedSeconds = Math.max(0, Math.round((totalWords / TYPING_WPM - totalMs / 60000) * 60));
  const savedMinutes = Math.max(0, Math.round(savedSeconds / 60));

  const activeDays = counts.size;
  const busiestHour = hourly.reduce((best, count, hour) => (count > hourly[best] ? hour : best), 0);

  return {
    totalWords,
    totalSessions,
    totalMinutes,
    savedMinutes,
    savedSeconds,
    weekWords,
    weekSessions,
    activeDays,
    dailyAvgSessions: activeDays > 0 ? Math.round((totalSessions / activeDays) * 10) / 10 : 0,
    currentStreak,
    bestStreak,
    avgSessionMinutes: totalSessions > 0 ? Math.round((totalMs / totalSessions / 60000) * 10) / 10 : 0,
    wordsPerSession: totalSessions > 0 ? Math.round(totalWords / totalSessions) : 0,
    avgWPM: totalMs > 60_000 ? Math.round(totalWords / (totalMs / 60_000)) : 0,
    appsUsed: apps.length,
    apps,
    last14,
    heatmap,
    heatmapWeekStarts,
    hourly,
    busiestHour,
  };
}

/** 4567 → "4,567" */
export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

/** 1891 minutes → "31h 31m"; under an hour → "42m" */
export function formatMinutes(totalMinutes: number): string {
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

/** Format saved time accurately so short high-WPM sessions never show a contradictory "0m". */
export function formatTimeSaved(savedSeconds: number): string {
  if (savedSeconds <= 0) return '0m';
  if (savedSeconds < 60) return '< 1m';
  return formatMinutes(Math.round(savedSeconds / 60));
}

/** 14 → "2 PM", 0 → "12 AM" */
export function formatHour(hour: number): string {
  const suffix = hour < 12 ? 'AM' : 'PM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display} ${suffix}`;
}
