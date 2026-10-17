import { useSyncExternalStore } from 'react';
import { meditationAudio } from '../../services/meditationAudio';

export function MeditationMiniPlayer() {
  const { active, playing, volume } = useSyncExternalStore(meditationAudio.subscribe, meditationAudio.getSnapshot);
  if (!active) return null;
  return (
    <div className="absolute right-4 top-11 z-40 flex h-12 items-center gap-2 rounded-2xl border border-white/60 bg-white/85 px-2 shadow-lg shadow-slate-900/10 backdrop-blur-xl dark:border-surface-700 dark:bg-surface-900/90" aria-label="Meditation audio controls">
      <span className="px-2 text-xs font-medium text-surface-600 dark:text-surface-300">Meditation</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-surface-600 dark:text-surface-300"><path d="M11 5 6 9H3v6h3l5 4z"/>{volume > 0 && <path d="M15.5 8.5a5 5 0 0 1 0 7"/>}</svg>
      <input type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => meditationAudio.setVolume(Number(event.target.value))} aria-label="Meditation music volume" className="h-1.5 w-20 cursor-pointer accent-emerald-700" />
      <button type="button" onClick={() => void meditationAudio.toggle()} aria-label={playing ? 'Pause meditation music' : 'Play meditation music'} title={playing ? 'Pause meditation music' : 'Play meditation music'} className="grid h-9 w-9 place-items-center rounded-xl text-surface-700 hover:bg-surface-100 dark:text-surface-200 dark:hover:bg-surface-800">
        {playing ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg> : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z"/></svg>}
      </button>
      <button type="button" onClick={() => meditationAudio.stopAndDismiss()} aria-label="Stop meditation and dismiss player" title="Stop meditation" className="grid h-9 w-9 place-items-center rounded-xl text-surface-500 hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}
