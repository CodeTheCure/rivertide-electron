import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import audioSrc from '../../assets/Tranquility.mp3';

const VOLUME = 0.3;

/**
 * Onboarding background music with a play/pause button.
 *
 * Rendered only from OnboardingPage, which App mounts only while
 * `onboardingCompleted` is false — so this can never play outside onboarding.
 * Playback is hard-stopped and rewound on unmount.
 */
export function OnboardingMusic() {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);

  const start = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = VOLUME;
    // Chromium blocks audible autoplay until the user interacts. Swallow the
    // rejection and leave the button in the paused state so a click can start it.
    el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }, []);

  useEffect(() => {
    start();
    const el = audioRef.current;
    return () => {
      if (!el) return;
      el.pause();
      el.currentTime = 0;
    };
  }, [start]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      start();
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  return (
    <>
      <audio ref={audioRef} src={audioSrc} loop preload="auto" />
      <button
        type="button"
        onClick={toggle}
        aria-pressed={playing}
        aria-label={playing ? t('onboarding.musicPause') : t('onboarding.musicPlay')}
        title={playing ? t('onboarding.musicPause') : t('onboarding.musicPlay')}
        className="fixed top-4 right-4 z-30 grid place-items-center h-9 w-9 rounded-full bg-white/70 dark:bg-surface-900/70 backdrop-blur-md border border-white/50 dark:border-surface-700/60 text-surface-700 dark:text-surface-200 shadow-sm hover:bg-white dark:hover:bg-surface-800 transition-colors"
      >
        {playing ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1.2" />
            <rect x="14" y="5" width="4" height="14" rx="1.2" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z" />
          </svg>
        )}
      </button>
    </>
  );
}

OnboardingMusic.displayName = 'OnboardingMusic';