import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CloudShader } from '../components/ui/CloudShader';
import { meditationAudio } from '../services/meditationAudio';

type BreathPhase = 'inhale' | 'hold' | 'exhale';
const phases: Array<{ name: BreathPhase; label: string; seconds: number }> = [
  { name: 'inhale', label: 'Breathe in', seconds: 6 },
  { name: 'hold', label: 'Rest softly', seconds: 3 },
  { name: 'exhale', label: 'Breathe out', seconds: 8 },
];
export function MeditationPage() {
  const pageRef = useRef<HTMLElement>(null);
  const nativeFullscreenRef = useRef(false);
  const { playing, volume } = useSyncExternalStore(meditationAudio.subscribe, meditationAudio.getSnapshot);
  const [guided, setGuided] = useState(false);
  const [phaseIndex, setPhaseIndex] = useState(0);
  const [seconds, setSeconds] = useState(6);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const phase = phases[phaseIndex];
  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement === pageRef.current) {
        nativeFullscreenRef.current = true;
        setIsFullscreen(true);
      } else if (nativeFullscreenRef.current) {
        nativeFullscreenRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    // Native window fullscreen (our toggle, Esc, or the macOS green button)
    const unsubscribe = window.electronAPI?.onFullscreenChange?.((active) => setIsFullscreen(active));
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      unsubscribe?.();
    };
  }, []);
  useEffect(() => { void meditationAudio.play(); }, []);
  useEffect(() => {
    if (!guided) return;
    const timer = window.setInterval(() => setSeconds((value) => {
      if (value > 1) return value - 1;
      setPhaseIndex((index) => { const next = (index + 1) % phases.length; setSeconds(phases[next].seconds); return next; });
      return 1;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [guided]);
  const toggleMusic = () => {
    void meditationAudio.toggle();
  };
  const startGuide = () => {
    setPhaseIndex(0); setSeconds(phases[0].seconds); setGuided(true);
    if (!playing) void meditationAudio.play();
  };
  const toggleFullscreen = async () => {
    // Prefer the native window fullscreen: element fullscreen keeps the
    // window chrome, so the clouds never really fill the screen.
    if (window.electronAPI?.toggleFullscreen) {
      try {
        const next = await window.electronAPI.toggleFullscreen();
        setIsFullscreen(Boolean(next));
        return;
      } catch { /* fall through to the in-page fullscreen below */ }
    }
    if (isFullscreen) {
      if (document.fullscreenElement) {
        try { await document.exitFullscreen(); } catch { /* Fall through to the app-sized fullscreen view. */ }
      }
      nativeFullscreenRef.current = false;
      setIsFullscreen(false);
      return;
    }
    try {
      await pageRef.current?.requestFullscreen();
      nativeFullscreenRef.current = true;
    } catch (error) {
      // Electron builds without native Fullscreen API support still get a
      // viewport-filling cloud view with the same audio controls.
      console.warn('[Meditation] Native fullscreen unavailable; using app fullscreen:', error);
    }
    setIsFullscreen(true);
  };
  return (
    <section ref={pageRef} className={`relative isolate flex h-full min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#8cbfe8] text-slate-800 ${isFullscreen ? 'fixed inset-0 z-[100] h-screen w-screen' : ''}`}>
      <div className="absolute inset-0 z-0" style={{ background: 'linear-gradient(180deg, #3876ba 0%, #8cbfe8 100%)' }}>
        <CloudShader className="h-full w-full" speed={0.55} count={6} cloudColor="#fbf8f2" skyTopColor="#3876ba" skyBottomColor="#8cbfe8" />
      </div>
      {!isFullscreen && !guided && <div className="absolute inset-x-5 top-1/2 z-10 -translate-y-1/2 text-center">
        <h1 className="text-3xl font-medium tracking-tight text-slate-800 sm:text-4xl">Meditation</h1>
      </div>}
      <div className="absolute right-5 top-5 z-30 flex items-center gap-2 rounded-2xl border border-white/40 bg-white/35 p-1.5 shadow-sm backdrop-blur-md">
        <button type="button" onClick={() => void toggleFullscreen()} aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen clouds'} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-700 transition hover:bg-white/70">
          {isFullscreen ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3v5H3m13-5v5h5M3 16h5v5m13-5h-5v5"/></svg> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/></svg>}
        </button>
        {!isFullscreen && !guided && <button type="button" onClick={startGuide} className="rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-950/15 transition hover:bg-emerald-800">Start Guided Meditation</button>}
        {guided && <button type="button" onClick={() => setGuided(false)} className="rounded-xl bg-slate-900/80 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-900">End meditation</button>}
        <div className="flex h-10 items-center gap-2 px-1.5" title={`Ambient volume ${Math.round(volume * 100)}%`}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-slate-700"><path d="M11 5 6 9H3v6h3l5 4z"/>{volume > 0 && <><path d="M15.5 8.5a5 5 0 0 1 0 7"/>{volume > 0.55 && <path d="M19 5a10 10 0 0 1 0 14"/>}</>}</svg>
          <input type="range" min="0" max="1" step="0.01" value={volume} onChange={(event) => meditationAudio.setVolume(Number(event.target.value))} aria-label="Ambient music volume" className="h-1.5 w-20 cursor-pointer accent-emerald-700" />
        </div>
        <button onClick={toggleMusic} aria-label={playing ? 'Pause ambient music' : 'Play ambient music'} title={playing ? 'Pause music' : 'Play music'} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/65 text-slate-700 transition hover:bg-white/90">
          {playing ? <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg> : <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z"/></svg>}
        </button>
      </div>
      {guided && <div className="absolute inset-0 z-20 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
        <div className={`meditation-orb meditation-orb-${phase.name}`} aria-hidden="true"><span /></div>
        <p className="mt-10 text-2xl font-medium text-slate-800 drop-shadow-sm">{phase.label}</p>
        <p className="mt-2 text-sm text-slate-700/75">{seconds}</p>
      </div>}
      <style>{`.meditation-orb{width:124px;height:124px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.86),rgba(214,244,240,.74) 34%,rgba(120,186,180,.62) 70%,rgba(58,128,122,.52));box-shadow:0 0 38px rgba(255,255,255,.42),inset 0 0 26px rgba(255,255,255,.45);opacity:.88;transition:transform 6s ease-in-out;will-change:transform}.meditation-orb span{width:62%;height:62%;border-radius:50%;background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.48),rgba(125,193,189,.16));filter:blur(4px);animation:meditationGlow 4.5s ease-in-out infinite alternate;will-change:transform,filter}@keyframes meditationGlow{from{transform:scale(.78);filter:blur(6px) brightness(.88)}to{transform:scale(1.18);filter:blur(2px) brightness(1.24)}}.meditation-orb-inhale{transform:scale(1.2)}.meditation-orb-hold{transform:scale(1.2);transition-duration:3s}.meditation-orb-exhale{transform:scale(.82);transition-duration:8s}`}</style>
    </section>
  );
}
