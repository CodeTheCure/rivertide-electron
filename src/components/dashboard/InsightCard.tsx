import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTranslation } from '../../i18n';
import { INSIGHTS, type Insight } from '../../data/insights';
import logoSrc from '../../assets/logo.png';
import { fetchRandomQuote } from '../../services/insightService';

/** Stable starting point: the calendar day, so the first paint changes daily. */
function dayIndex(count: number): number {
  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const day = Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000);
  return ((day % count) + count) % count;
}

/** Axis Blend grain: 120px fractal noise, blended over the gradient. */
const GRAIN = `url("data:image/svg+xml;utf8,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'>" +
    "<filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter>" +
    "<rect width='100%' height='100%' filter='url(#n)' opacity='0.300'/></svg>"
)}")`;

/*
 * Bloom Field: a mesh gradient — one radial blob per palette colour over a
 * charcoal backdrop, plus a vignette. Blobs drift with continuous sine motion
 * whose displacement is exactly 0 at ph = 0.
 */
const MESH_BACKDROP = '#242724';
const MESH_SPEED = 1;
const MESH_AMOUNT = 0.4;
const MESH_SEED = 174074637;
const MESH_STOPS = [1, 0.844, 0.5, 0.156, 0];

interface Blob {
  rgb: string;
  x: number;
  y: number;
  stops: number[];
}

const MESH_BLOBS: Blob[] = [
  { rgb: '36, 39, 36', x: 65.23, y: 46.43, stops: [0, 19.02, 38.05, 57.07, 76.1] },
  { rgb: '217, 245, 107', x: 36.89, y: 64.3, stops: [0, 16.75, 33.5, 50.25, 67] },
  { rgb: '16, 17, 16', x: 48.6, y: 23.14, stops: [0, 10.28, 20.55, 30.83, 41.1] },
  { rgb: '95, 91, 99', x: 77.47, y: 83.94, stops: [0, 13.78, 27.55, 41.33, 55.1] },
  { rgb: '13, 22, 47', x: 8.82, y: 38.74, stops: [0, 12.46, 24.93, 37.39, 49.85] },
];

/** Static per-blob phases, derived once from the seed (never re-hashed per frame). */
const MESH_PHASES = MESH_BLOBS.map((_, index) => {
  const base = Math.sin(MESH_SEED * (index + 1) * 0.0001) * 43758.5453;
  const frac = base - Math.floor(base);
  const second = Math.sin(MESH_SEED * (index + 7) * 0.00013) * 43758.5453;
  return { p: frac * Math.PI * 2, p2: (second - Math.floor(second)) * Math.PI * 2 };
});

function meshBackground(ph: number): string {
  const layers = MESH_BLOBS.map((blob, index) => {
    const { p, p2 } = MESH_PHASES[index];
    // Displacement is 0 at ph = 0, so the mesh never snaps when motion starts.
    const dx = (Math.sin(ph * 0.55 + p) - Math.sin(p)) * 14 * MESH_AMOUNT;
    const dy = (Math.sin(ph * 0.43 + p2) - Math.sin(p2)) * 14 * MESH_AMOUNT;
    const stops = blob.stops
      .map((stop, i) => `rgba(${blob.rgb}, ${MESH_STOPS[i]}) ${stop}%`)
      .join(', ');
    return `radial-gradient(circle at ${blob.x + dx}% ${blob.y + dy}%, ${stops})`;
  });
  const vignette = 'radial-gradient(circle at 50% 50%, rgba(0, 0, 0, 0) 52%, rgba(0, 0, 0, 0.384) 100%)';
  return [vignette, ...layers].join(', ');
}

/**
 * Daily quote card.
 *
 * Shows a locally stored insight immediately, then replaces it with a quote
 * from a curated slice of a free public API. If the request fails (offline,
 * blocked), it keeps cycling the local pool, so the card never ends up empty.
 *
 * Background is the animated "Axis Blend" gradient with grain.
 */
export function InsightCard() {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [item, setItem] = useState<Insight>(() => INSIGHTS[dayIndex(INSIGHTS.length)]);
  const [loading, setLoading] = useState(false);
  const alive = useRef(true);
  const lastText = useRef('');
  const fieldRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /** Returns true when a fresh remote quote was shown. */
  const loadRemote = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    const quote = await fetchRandomQuote();
    if (!alive.current) return false;
    setLoading(false);
    if (!quote || quote.text === lastText.current) return false;
    lastText.current = quote.text;
    setItem({ id: `remote-${Date.now()}`, text: quote.text, attribution: quote.attribution });
    return true;
  }, []);

  useEffect(() => { void loadRemote(); }, [loadRemote]);

  // Drive the gradient angle from a rAF clock. Angle is continuous (never
  // rounded) and starts exactly at BASE_ANGLE when ph = 0.
  useEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.backgroundColor = MESH_BACKDROP;
    if (reduceMotion) {
      el.style.backgroundImage = meshBackground(0);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const ph = ((now - started) / 1000) * MESH_SPEED;
      el.style.backgroundImage = meshBackground(ph);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduceMotion]);

  const nextLocal = () => {
    setItem((current) => {
      const idx = INSIGHTS.findIndex((i) => i.text === current.text);
      const next = INSIGHTS[(idx + 1 + INSIGHTS.length) % INSIGHTS.length];
      lastText.current = next.text;
      return next;
    });
  };

  const handleNew = async () => {
    if (loading) return;
    const shown = await loadRemote();
    // Offline or blocked: keep the card useful by advancing the local pool.
    if (!shown && alive.current) nextLocal();
  };

  return (
    <section className="relative isolate overflow-hidden rounded-[20px] border border-white/10 shadow-[0_12px_40px_-18px_rgba(29,64,122,0.65)]">
      {/* Bloom Field mesh — painted per frame from the rAF clock */}
      <div ref={fieldRef} aria-hidden="true" className="absolute inset-0" />
      {/* Dark scrim: keeps white type legible where the bright Sun blob lands */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{ background: 'linear-gradient(90deg, rgba(8,10,8,0.62) 0%, rgba(8,10,8,0.38) 55%, rgba(8,10,8,0.10) 100%)' }}
      />
      {/* Grain */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-[0.30] mix-blend-overlay"
        style={{ backgroundImage: GRAIN, backgroundSize: '120px 120px' }}
      />
      {/* Rivertide watermark in the top-right corner */}
      <img
        src={logoSrc}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute right-4 top-3 h-14 w-14 select-none object-contain opacity-30 [filter:brightness(0)_invert(1)]"
      />

      <div className="relative z-10 flex flex-col px-5 pt-4 pb-3.5">
        <div className="mt-1 min-h-[66px]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.figure
              key={item.id}
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              <blockquote>
                <p className="max-w-[82%] text-[19px] font-semibold leading-[1.35] tracking-[-0.01em] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.35)]">
                  {item.text}
                </p>
              </blockquote>
              {item.attribution && (
                <figcaption className="mt-2.5 text-[12px] font-medium text-white/70">
                  — {item.attribution}
                </figcaption>
              )}
            </motion.figure>
          </AnimatePresence>
        </div>

        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={handleNew}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/15 px-3.5 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-white/25 disabled:opacity-60"
          >
            <svg
              width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
              className={loading ? 'animate-spin' : undefined}
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
            {t('dashboard.insightNew')}
          </button>
        </div>
      </div>
    </section>
  );
}
