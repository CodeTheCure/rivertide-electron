import { useSyncExternalStore } from 'react';
import { meditationAudio } from '../../services/meditationAudio';

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MeditationMiniPlayer({
  collapsed = false,
  onOpen,
}: {
  collapsed?: boolean;
  onOpen?: () => void;
}) {
  const { active, playing, elapsedSeconds } = useSyncExternalStore(
    meditationAudio.subscribe,
    meditationAudio.getSnapshot,
  );
  if (!active) return null;

  const elapsed = formatElapsed(elapsedSeconds);

  if (collapsed) {
    return (
      <div
        role="region"
        className="mx-auto mb-1 flex flex-col items-center gap-1 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-1.5"
        aria-label="Active meditation session"
      >
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Open meditation page (${elapsed})`}
            title={`Open meditation (${elapsed})`}
            className="grid h-7 w-7 place-items-center rounded-lg text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>
          </button>
        )}
        <button
          type="button"
          onClick={() => void meditationAudio.toggle()}
          aria-label={playing ? 'Pause meditation session' : 'Resume meditation session'}
          title={`Meditation ${elapsed}`}
          className="grid h-7 w-7 place-items-center rounded-lg text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
        >
          {playing ? (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z"/></svg>
          )}
        </button>
        <button
          type="button"
          onClick={() => meditationAudio.stopAndDismiss()}
          aria-label="Stop meditation session"
          title="Stop meditation"
          className="grid h-6 w-6 place-items-center rounded-md text-surface-500 hover:bg-surface-200/70 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      className="flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-2"
      aria-label="Active meditation session"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open meditation (${elapsed})`}
        className="flex min-w-0 flex-1 flex-col text-left"
      >
        <span className="truncate text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
          {playing ? 'Meditation' : 'Paused'}
        </span>
        <span className="text-[11px] tabular-nums text-emerald-700/80 dark:text-emerald-300/80">
          {elapsed}
        </span>
      </button>
      <button
        type="button"
        onClick={() => void meditationAudio.toggle()}
        aria-label={playing ? 'Pause meditation session' : 'Resume meditation session'}
        title={playing ? 'Pause meditation' : 'Resume meditation'}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
      >
        {playing ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z"/></svg>
        )}
      </button>
      <button
        type="button"
        onClick={() => meditationAudio.stopAndDismiss()}
        aria-label="Stop meditation session"
        title="Stop meditation"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-surface-500 hover:bg-surface-200/70 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}
