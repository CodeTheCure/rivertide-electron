import { useState, useMemo, useRef } from 'react';
import { useConfigStore } from '../stores/configStore';
import { PageHeader } from '../components/layout/PageHeader';
import { Button } from '../components/ui';
import { useTranslation } from '../i18n';
import type { HistoryItem } from '../types/config';
import { countWords } from '../utils/wordCount';

/** A calendar entry: a note explicitly created from the calendar. */
export interface CalendarEvent {
  id: string;
  date: string;            // YYYY-MM-DD (local date at capture time)
  time: string;            // HH:MM (24h) at capture time
  wordCount: number;
  durationSec: number;
  processedText: string;
  rawText: string;
  sourceApp?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

function formatDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTimeShort(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function formatDateKeyShort(dateKey: string): string {
  if (!dateKey) return '';
  const [y, m, d] = dateKey.split('-');
  return `${m}/${d}/${y.slice(2)}`;
}

export function CalendarPage() {
  const { t } = useTranslation();
  const history = useConfigStore((s) => s.config.history) || [];
  const addHistoryItem = useConfigStore((s) => s.addHistoryItem);
  const deleteHistoryItem = useConfigStore((s) => s.deleteHistoryItem);
  const updateHistoryItem = useConfigStore((s) => s.updateHistoryItem);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draftDate, setDraftDate] = useState(formatDateKey(new Date()));

  // Height of the recent-events panel. Starts compact so the calendar gets the room;
  // the user can drag the divider above it to resize.
  const [panelHeight, setPanelHeight] = useState(224);
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = { startY: e.clientY, startHeight: panelHeight };
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const next = drag.startHeight + (drag.startY - ev.clientY);
      const max = Math.max(96, window.innerHeight * 0.65);
      setPanelHeight(Math.min(Math.max(next, 96), max));
    };
    const onUp = () => {
      dragRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Only show notes created in the calendar, not every dictation in history.
  const events = useMemo((): CalendarEvent[] => {
    return history
      .filter((item) => item.sourceApp === 'Calendar note' && (item.processedText || item.rawText))
      .map((item) => ({
        id: item.id,
        date: formatDateKey(new Date(item.timestamp)),
        time: new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        wordCount: item.wordCount || 0,
        durationSec: item.durationMs ? item.durationMs / 1000 : 0,
        processedText: item.processedText || '',
        rawText: item.rawText || '',
        sourceApp: item.sourceApp,
        error: item.error || undefined,
        createdAt: item.timestamp,
        updatedAt: item.timestamp,
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [history]);

  // Build calendar grid (current month + next)
  const months = useMemo(() => {
    const now = new Date();
    const result: { month: Date; days: { dateKey: string; events: CalendarEvent[] }[] }[] = [];
    for (let i = 0; i < 2; i++) {
      const month = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const year = month.getFullYear();
      const monthIndex = month.getMonth();
      const firstDay = new Date(year, monthIndex, 1);
      const startOffset = firstDay.getDay(); // 0=Sun
      const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
      const daysInPrev = new Date(year, monthIndex, 0).getDate();

      const cells: { dateKey: string; events: CalendarEvent[] }[] = [];

      // Previous month padding
      for (let d = startOffset - 1; d >= 0; d--) {
        const prevDate = new Date(year, monthIndex - 1, daysInPrev - d);
        cells.push({ dateKey: formatDateKey(prevDate), events: [] });
      }

      // Current month
      for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(year, monthIndex, d);
        const dateKey = formatDateKey(date);
        const query = search.trim().toLowerCase();
        const dayEvents = events.filter((e) =>
          e.date === dateKey &&
          (!query ||
            e.processedText.toLowerCase().includes(query) ||
            e.rawText.toLowerCase().includes(query) ||
            e.sourceApp?.toLowerCase().includes(query) ||
            e.id.toLowerCase().includes(query))
        );
        cells.push({ dateKey, events: dayEvents });
      }

      // Pad to complete weeks
      const totalCells = cells.length;
      const nextPad = (totalCells % 7 === 0) ? 0 : 7 - (totalCells % 7);
      for (let d = 1; d <= nextPad; d++) {
        const nextDate = new Date(year, monthIndex + 1, d);
        cells.push({ dateKey: formatDateKey(nextDate), events: [] });
      }

      result.push({ month, days: cells });
    }
    return result;
  }, [events, search]);

  const filteredEvents = useMemo(() => {
    if (!search.trim()) return events;
    const q = search.toLowerCase();
    return events.filter((e) =>
      e.processedText?.toLowerCase().includes(q) ||
      e.rawText?.toLowerCase().includes(q) ||
      (e.sourceApp?.toLowerCase().includes(q) ?? false) ||
      e.id.toLowerCase().includes(q)
    );
  }, [events, search]);

  const displayText = (e: CalendarEvent): string => {
    if (e.error) return `${t('history.error')}: ${e.error}`;
    return e.processedText || e.rawText || t('calendar.noText');
  };

  const handleAdd = () => {
    setEditingId('');
    setDraftText('');
    setDraftDate(formatDateKey(new Date()));
    setShowAdd(true);
  };

  const handleSave = () => {
    if (!draftText.trim() || !showAdd || !/^\d{4}-\d{2}-\d{2}$/.test(draftDate)) return;
    const [year, month, day] = draftDate.split('-').map(Number);
    const now = new Date();
    const timestamp = new Date(year, month - 1, day, now.getHours(), now.getMinutes()).getTime();

    if (editingId) {
      updateHistoryItem(editingId, {
        rawText: draftText.trim(),
        processedText: draftText.trim(),
        timestamp,
        wordCount: countWords(draftText),
      });
    } else {
      const historyItem: HistoryItem = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        timestamp,
        rawText: draftText.trim(),
        processedText: draftText.trim(),
        durationMs: 0,
        wordCount: countWords(draftText),
        sourceApp: 'Calendar note',
      };
      addHistoryItem(historyItem);
    }

    setShowAdd(false);
    setEditingId(null);
    setDraftText('');
  };

  const handleDelete = () => {
    if (!deletingId) return;
    deleteHistoryItem(deletingId);
    setDeletingId(null);
  };

  const getMonthLabel = (month: Date): string => {
    return month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  };

  const isToday = (dateKey: string): boolean => {
    const today = new Date();
    return dateKey === formatDateKey(today);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <PageHeader
        title={t('calendar.title')}
        actions={
          <div className="flex items-center gap-2">
            {events.length > 0 && (
              <div className="relative">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-surface-400">
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('calendar.search')}
                  className="w-48 bg-surface-100 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-surface-800 dark:text-surface-200 placeholder-surface-400 dark:placeholder-surface-600 focus:outline-none focus:border-brand-500"
                />
              </div>
            )}
            <Button variant="primary" size="sm" onClick={handleAdd}>
              {t('calendar.addEvent')}
            </Button>
          </div>
        }
      />

      {/* Add/edit form */}
      {showAdd && (
        <div className="px-6 pt-4 pb-2 border-b border-surface-200 dark:border-surface-800/60 space-y-3 animate-fade-in">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-surface-800 dark:text-surface-200">
              {editingId ? t('calendar.editEvent') : t('calendar.addEvent')}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { setShowAdd(false); setEditingId(null); setDraftText(''); }}
            >
              {t('common.cancel')}
            </Button>
          </div>
          <label className="flex items-center gap-3 text-xs text-surface-500 dark:text-surface-400">
            <span className="font-medium">{t('calendar.recordDate')}</span>
            <input
              type="date"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              className="rounded-lg border border-surface-300 bg-white px-2 py-1.5 text-sm text-surface-800 dark:border-surface-700 dark:bg-surface-850 dark:text-surface-200"
            />
          </label>
          <textarea
            autoFocus
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder={t('calendar.quickNote')}
            rows={3}
            className="w-full resize-y rounded-lg border border-surface-300 bg-white px-3.5 py-2 text-sm text-surface-800 placeholder-surface-400 focus:border-brand-500 focus:outline-none dark:border-surface-700 dark:bg-surface-850 dark:text-surface-200"
          />
          <div className="flex justify-end">
            <Button variant="primary" size="sm" onClick={handleSave} disabled={!draftText.trim()}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      )}

      {/* Calendar grid */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
        {months.map((monthGroup, mi) => (
          <div key={mi} className="mb-3">
            <h3 className="text-sm font-semibold text-surface-700 dark:text-surface-300 mb-2">
              {getMonthLabel(monthGroup.month)}
            </h3>

            <div className="grid grid-cols-7 gap-1 mb-1">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="text-center text-[10px] font-semibold text-surface-400 uppercase tracking-wider">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {monthGroup.days.map((cell, ci) => {
                const isCurrentMonth = cell.dateKey >= formatDateKey(new Date(monthGroup.month.getFullYear(), monthGroup.month.getMonth(), 1)) &&
                                        cell.dateKey <= formatDateKey(new Date(monthGroup.month.getFullYear(), monthGroup.month.getMonth() + 1, 0));
                const dayEvents = cell.events;
                const hasEvents = dayEvents.length > 0;

                return (
                  <div
                    key={ci}
                    className={`relative min-h-[48px] rounded-lg border transition-colors ${
                      isCurrentMonth
                        ? 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800'
                        : 'border-surface-100 dark:border-surface-800 bg-surface-50 dark:bg-surface-900/30 opacity-40'
                    }`}
                  >
                    {/* Day number */}
                    <div className={`flex items-center justify-center h-5 rounded-t-lg text-[11px] font-medium ${
                      isToday(cell.dateKey) ? 'text-brand-600 dark:text-brand-400 font-bold' : 'text-surface-500 dark:text-surface-400'
                    }`}>
                      {new Date(cell.dateKey + 'T00:00:00').getDate()}
                    </div>

                    {/* Events on this day */}
                    {hasEvents && (
                      <div className="space-y-0.5 px-1 pb-1">
                        {dayEvents.slice(0, 2).map((e) => (
                          <div
                            key={e.id}
                            className={`rounded px-1 py-px text-[9px] truncate ${
                              e.error
                                ? 'bg-red-500/10 text-red-500'
                                : 'bg-brand-500/10 text-brand-700 dark:text-brand-300'
                            }`}
                            title={displayText(e)}
                          >
                            {e.time} · {e.wordCount} w
                          </div>
                        ))}
                        {dayEvents.length > 2 && (
                          <div className="text-[9px] text-surface-400 text-center">
                            +{dayEvents.length - 2} more
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Drag handle between calendar and event list */}
      <div
        role="separator"
        aria-orientation="horizontal"
        onPointerDown={handleDragStart}
        className="group flex h-2 shrink-0 cursor-row-resize items-center justify-center border-t border-surface-200 bg-transparent dark:border-surface-800"
        title={t('calendar.dragToResize')}
      >
        <span className="h-1 w-10 rounded-full bg-surface-300 transition-colors group-hover:bg-brand-500 dark:bg-surface-700 dark:group-hover:bg-brand-500" />
      </div>

      {/* Event list (bottom panel) */}
      <div
        style={{ height: panelHeight }}
        className="flex shrink-0 flex-col overflow-hidden px-6 pb-3 pt-2"
      >
        <h3 className="mb-1.5 shrink-0 text-sm font-semibold text-surface-700 dark:text-surface-300">
          {t('calendar.recentEvents')}
          <span className="ml-1.5 text-xs font-normal text-surface-400 dark:text-surface-500">
            ({filteredEvents.length})
          </span>
        </h3>

        {deletingId && (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-red-500/5 px-3 py-2">
            <span className="text-xs text-red-500">{t('calendar.confirmDelete')}</span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDeletingId(null)}>
                {t('common.cancel')}
              </Button>
              <Button variant="ghost" size="sm" onClick={handleDelete}>
                {t('calendar.delete')}
              </Button>
            </div>
          </div>
        )}

        {filteredEvents.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-y-auto py-6 text-center text-surface-400 dark:text-surface-500">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="mb-3 mx-auto opacity-40">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
            <p className="text-sm">{search ? t('history.noMatches') : t('calendar.noEvents')}</p>
            {!search && (
              <Button variant="primary" size="sm" onClick={handleAdd} className="mt-2">
                {t('calendar.addFirstEvent')}
              </Button>
            )}
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {filteredEvents.map((e) => (
              <div
                key={e.id}
                className={`rounded-lg border p-3 transition-colors ${
                  e.error
                    ? 'border-red-500/20 bg-red-500/5'
                    : 'border-surface-200 dark:border-surface-800 bg-white dark:bg-surface-850 hover:border-brand-500/20'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[10px] font-mono text-surface-400">
                        {formatDateKeyShort(e.date)}
                      </span>
                      <span className="text-[10px] font-mono text-surface-400">
                        {e.sourceApp || t('calendar.unknown')}
                      </span>
                      {e.error && (
                        <span className="text-[10px] text-red-500">{t('history.error')}</span>
                      )}
                    </div>
                    <p className="text-xs text-surface-600 dark:text-surface-300 line-clamp-2 leading-relaxed">
                      {displayText(e)}
                    </p>
                    <div className="flex items-center gap-3 mt-1 text-[10px] text-surface-400">
                      <span>{e.wordCount} {t('dashboard.wordsUnit')}</span>
                      <span>·</span>
                      <span>{formatTimeShort(e.durationSec * 1000)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingId(e.id);
                        setDraftText(e.processedText || e.rawText);
                        setDraftDate(e.date);
                        setShowAdd(true);
                      }}
                      title={t('calendar.edit')}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeletingId(e.id)}
                      title={t('calendar.delete')}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
