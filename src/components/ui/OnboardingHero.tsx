import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TiltedGridHero, TiltedGridImage } from './TiltedGridHero';
import rivertideLogo from '../../assets/logo.png';
import img01 from '../../assets/carousel/carousel-01.jpg';
import img02 from '../../assets/carousel/carousel-02.jpg';
import img03 from '../../assets/carousel/carousel-03.jpg';
import img04 from '../../assets/carousel/carousel-04.jpg';
import img05 from '../../assets/carousel/carousel-05.jpg';
import img06 from '../../assets/carousel/carousel-06.jpg';
import img07 from '../../assets/carousel/carousel-07.jpg';
import img08 from '../../assets/carousel/carousel-08.jpg';
import img09 from '../../assets/carousel/carousel-09.jpg';
import img10 from '../../assets/carousel/carousel-10.jpg';

/** The template's own artwork, bundled locally so the app stays offline. */
const IMAGES: TiltedGridImage[] = [
  { src: img01, alt: '' },
  { src: img02, alt: '' },
  { src: img03, alt: '' },
  { src: img04, alt: '' },
  { src: img05, alt: '' },
  { src: img06, alt: '' },
  { src: img07, alt: '' },
  { src: img08, alt: '' },
  { src: img09, alt: '' },
  { src: img10, alt: '' },
];

/** Beat timings, in ms. */
const T_BOTTOM_MORPH = 6500;
const T_HEADLINE = 13500;
const T_TAGLINE = 18000;
const T_ENTER = 23000;

/** Outgoing copy lingers this long while it fades, then is unmounted. */
const CROSSFADE_MS = 900;

type Stage = 0 | 1 | 2 | 3 | 4;

/**
 * Crossfades between two pieces of copy.
 *
 * Both are mounted at once in the same grid cell so the old line can fade
 * *out* while the new one fades in — replacing the node outright gives an
 * instant cut, then a fade in, which reads as a hitch rather than a dissolve.
 */
function Crossfade({ cacheKey, children }: { cacheKey: string; children: ReactNode }) {
  const prevRef = useRef<{ key: string; node: ReactNode } | null>(null);
  const [outgoing, setOutgoing] = useState<{ key: string; node: ReactNode } | null>(null);

  // Derived-state-during-render: safe because it only calls setState on this
  // same component, and React re-renders immediately without committing.
  if (prevRef.current?.key !== cacheKey) {
    if (prevRef.current) setOutgoing(prevRef.current);
    prevRef.current = { key: cacheKey, node: children };
  }

  useEffect(() => {
    if (!outgoing) return;
    const t = window.setTimeout(() => setOutgoing(null), CROSSFADE_MS);
    return () => window.clearTimeout(t);
  }, [outgoing]);

  return (
    <span className="relative inline-grid align-middle">
      {outgoing && (
        <span
          key={`out-${outgoing.key}`}
          aria-hidden
          className="onb-fade-out col-start-1 row-start-1 inline-block"
        >
          {outgoing.node}
        </span>
      )}
      <span key={`in-${cacheKey}`} className="onb-fade-in col-start-1 row-start-1 inline-block">
        {children}
      </span>
    </span>
  );
}

export function OnboardingHero({ onEnter }: { onEnter: () => void }) {
  const [stage, setStage] = useState<Stage>(0);

  useEffect(() => {
    const timers = [
      window.setTimeout(() => setStage(1), T_BOTTOM_MORPH),
      window.setTimeout(() => setStage(2), T_HEADLINE),
      window.setTimeout(() => setStage(3), T_TAGLINE),
      window.setTimeout(() => setStage(4), T_ENTER),
    ];
    return () => timers.forEach(window.clearTimeout);
  }, []);

  return (
    <TiltedGridHero
      images={IMAGES}
      speed={9}
      axis={62}
      curve={80}
      className="h-full w-full"
    >
      {/* Legibility scrim — the tiles pass behind the copy, and a bare
          drop-shadow wasn't enough to hold contrast against light frames. */}
      <div className="absolute inset-0 bg-gradient-to-b from-surface-950/75 via-surface-950/45 to-surface-950/85" />

      <div className="relative z-10 flex h-full w-full flex-col items-center justify-between px-8 pt-24 pb-14 text-center">
        <div className="max-w-3xl" style={{ animation: 'onbFadeIn 1.4s cubic-bezier(0.22,1,0.36,1) both' }}>
          <h1 className="text-balance text-4xl font-semibold leading-tight tracking-tight text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.7)] sm:text-5xl">
            {/* Line 1 holds through the first morph, then changes with the headline beat */}
            <Crossfade cacheKey={stage < 2 ? 'intro' : 'meet'}>
              {stage < 2 ? (
                <>Imagine a computer experience</>
              ) : (
                <span className="inline-flex items-center gap-3">
                  <img src={rivertideLogo} alt="" className="h-9 w-9 rounded-lg shadow-lg shadow-black/40" />
                  Meet Rivertide,
                </span>
              )}
            </Crossfade>
            <br />
            {/* Only the bottom line morphs across the first two beats */}
            <Crossfade cacheKey={stage === 0 ? 'speak' : stage === 1 ? 'journey' : 'hub'}>
              {stage === 0 ? (
                <>where you only speak</>
              ) : stage === 1 ? (
                <>made for <em className="italic font-semibold">your</em> cancer journey</>
              ) : (
                <>the <em className="italic font-semibold">one</em> and <em className="italic font-semibold">only</em> productivity hub</>
              )}
            </Crossfade>
          </h1>
        </div>

        {/* Green one-liner, then the Enter button */}
        <div className="flex min-h-[130px] flex-col items-center justify-end gap-6">
          {stage >= 3 && (
            <p
              key="tagline"
              className="onb-rise text-balance text-2xl font-semibold tracking-tight text-emerald-300 drop-shadow-[0_2px_16px_rgba(0,0,0,0.9)] sm:text-3xl"
            >
              for cancer patients
            </p>
          )}

          {stage >= 4 && (
            <button
              key="enter"
              type="button"
              onClick={onEnter}
              autoFocus
              className="onb-rise px-9 py-3 rounded-xl bg-white text-surface-900 text-sm font-semibold shadow-lg shadow-black/30 hover:bg-surface-100 transition-colors"
            >
              Enter
            </button>
          )}
        </div>
      </div>
    </TiltedGridHero>
  );
}

OnboardingHero.displayName = 'OnboardingHero';