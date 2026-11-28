import { useState, useEffect } from 'react';
import { useConfigStore } from '../stores/configStore';
import { PrivacyPolicy } from '../components/PrivacyPolicy';
import { TermsOfService } from '../components/TermsOfService';
import { GroqGuidePage } from './GroqGuidePage';
import { CloudShader } from '../components/ui/CloudShader';
import { OnboardingMusic } from '../components/ui/OnboardingMusic';
import { OnboardingHero } from '../components/ui/OnboardingHero';
import { WHISPER_MODEL_SIZE_MB } from '../types/config';
import logoSrc from '../assets/logo.png';
import codethecureLogoSrc from '../assets/codethecure-logo.png';

type Step = 'welcome' | 'privacy' | 'name' | 'diagnosis' | 'found' | 'dictationSetup' | 'aiSetup' | 'legal' | 'practice' | 'hero' | 'done' | 'personalizing';

/** Full forward-only order. `hero` is the finale and has no progress segment. */
const STEPS: Step[] = ['welcome', 'privacy', 'name', 'diagnosis', 'found', 'dictationSetup', 'aiSetup', 'legal', 'practice', 'hero'];
/** Steps that get a progress segment — the hero is a closing screen, not a step. */
const PROGRESS_STEPS: Step[] = ['welcome', 'privacy', 'name', 'diagnosis', 'found', 'dictationSetup', 'aiSetup', 'legal', 'practice'];

export function OnboardingPage({ onComplete }: { onComplete: () => void }) {
  const set = useConfigStore((s) => s.set);
  const config = useConfigStore((s) => s.config);
  const addKnowledgeNode = useConfigStore((s) => s.addKnowledgeNode);

  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [diagnosisStage, setDiagnosisStage] = useState('');
  const [howFound, setHowFound] = useState('');
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [acceptedTos, setAcceptedTos] = useState(false);
  const [acknowledgedData, setAcknowledgedData] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showTos, setShowTos] = useState(false);
  const [showGroqGuide, setShowGroqGuide] = useState(false);
  const [whisperReady, setWhisperReady] = useState(false);
  const [whisperProgress, setWhisperProgress] = useState(0);
  const [whisperDownloading, setWhisperDownloading] = useState(false);
  const [whisperError, setWhisperError] = useState('');
  const [micPermission, setMicPermission] = useState('unknown');
  const [aiApiKey, setAiApiKey] = useState(() => config.llmProviders?.groq?.apiKey || config.groqApiKey || '');
  const [draftBody, setDraftBody] = useState('');
  const [advancing, setAdvancing] = useState(false);

  const theme = useConfigStore((s) => s.config.theme);
  const dark = theme === 'dark'
    || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    if (!window.electronAPI) return;
    // A previous interrupted onboarding session must never leave dictation
    // enabled on the earlier setup pages.
    void window.electronAPI.setConfig('onboardingDictationEnabled', false);
    let mounted = true;
    window.electronAPI.checkMicPermission().then((status) => { if (mounted) setMicPermission(status); });
    const checkModel = async () => {
      try {
        const [downloaded, binaryAvailable] = await Promise.all([
          window.electronAPI!.whisperIsDownloaded(),
          window.electronAPI!.whisperIsBinaryAvailable(),
        ]);
        if (!mounted) return;
        const ready = downloaded && binaryAvailable;
        setWhisperReady(ready);
        if (ready && !config.localWhisperModelDownloaded) set('localWhisperModelDownloaded', true);
      } catch { if (mounted) setWhisperReady(false); }
    };
    void checkModel();
    const unsubscribe = window.electronAPI.onWhisperDownloadProgress((percent) => {
      if (mounted) setWhisperProgress(percent);
    });
    return () => { mounted = false; unsubscribe(); };
  }, [set]);

  // Transcript from the practice recording. Delivered by the main process
  // during the practice step, so no Accessibility permission is involved.
  useEffect(() => {
    if (!window.electronAPI) return;
    return window.electronAPI.onPracticeText((text) => {
      setDraftBody((prev) => (prev.trim() ? `${prev.trimEnd()} ${text.trim()}` : text.trim()));
    });
  }, []);

  useEffect(() => {
    if (step !== 'practice' || !whisperReady || !window.electronAPI) return;
    const onShortcut = (event: KeyboardEvent) => {
      const isMac = window.electronAPI?.platform === 'darwin';
      const correctModifier = isMac ? event.metaKey : event.ctrlKey;
      if (event.repeat || !correctModifier || !event.shiftKey || event.code !== 'Space') return;
      event.preventDefault();
      event.stopPropagation();
      void window.electronAPI?.toggleDictationShortcut();
    };
    window.addEventListener('keydown', onShortcut, true);
    return () => window.removeEventListener('keydown', onShortcut, true);
  }, [step, whisperReady]);

  const canProceed = () => {
    switch (step) {
      case 'welcome': return true;
      case 'privacy': return true;
      case 'name': return name.trim().length > 0;
      case 'diagnosis': return true;
      case 'found': return true;
      case 'dictationSetup': return whisperReady;
      case 'aiSetup': return true;
      case 'legal': return acceptedPrivacy && acceptedTos && acknowledgedData;
      case 'practice': return true;
      case 'hero': return false;
      case 'done': return true;
      case 'personalizing': return false;
    }
  };

  const handleNext = async () => {
    if (!canProceed()) return;
    if (advancing) return;
    setAdvancing(true);
    try {
      if (step === 'name') {
        set('userName', name.trim());
      }
      if (step === 'aiSetup' && aiApiKey.trim()) {
        const previous = config.llmProviders?.groq ?? { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' };
        set('llmProviders', { ...(config.llmProviders || {}), groq: { ...previous, apiKey: aiApiKey.trim() } });
        set('groqApiKey', aiApiKey.trim());
        set('activeLlmProvider', 'groq');
      }
      if (step === 'legal') {
        // Wait for Electron to persist the practice-only allowance and register
        // the global shortcut before showing the email demo instructions.
        await window.electronAPI?.setConfig('onboardingDictationEnabled', true);
        set('onboardingDictationEnabled', true);
      }
      const idx = STEPS.indexOf(step);
      if (idx >= 0 && idx < STEPS.length - 1) setStep(STEPS[idx + 1]);
    } finally {
      setAdvancing(false);
    }
  };

  const downloadWhisper = async () => {
    if (!window.electronAPI || whisperDownloading) return;
    setWhisperDownloading(true);
    setWhisperError('');
    setWhisperProgress(0);
    try {
      const result = await window.electronAPI.whisperStartDownload();
      if (!result.success) {
        setWhisperError(result.error || 'The download did not finish. Check your connection and try again.');
        return;
      }
      setWhisperReady(true);
      set('localWhisperModelDownloaded', true);
    } catch (error) {
      setWhisperError(error instanceof Error ? error.message : String(error));
    } finally {
      setWhisperDownloading(false);
    }
  };

  const handleBack = () => {
    const idx = STEPS.indexOf(step);
    if (idx > 0) {
      if (step === 'practice') set('onboardingDictationEnabled', false);
      setStep(STEPS[idx - 1]);
    }
  };

  // When done step's "Get Started" is clicked, show personalizing delay
  const handleGetStarted = () => {
    setStep('personalizing');
  };

  // After 3 seconds on personalizing, complete
  useEffect(() => {
    if (step === 'personalizing') {
      const timer = setTimeout(() => handleComplete(), 3000);
      return () => clearTimeout(timer);
    }
  }, [step]);

  const handleComplete = () => {
    if (name.trim()) {
      set('userName', name.trim());
      addKnowledgeNode({
        label: 'Preferred Name',
        content: `The user prefers to be called "${name.trim()}" by Rivertide.`,
        category: 'personal',
        source: 'manual',
      });
    }
    if (diagnosis.trim()) {
      const stageText = diagnosisStage.trim() ? ` (${diagnosisStage.trim()})` : '';
      addKnowledgeNode({
        label: 'Health Condition',
        content: `Diagnosed with ${diagnosis.trim()}${stageText}.`,
        category: 'health',
        source: 'manual',
      });
    }
    if (howFound.trim()) {
      addKnowledgeNode({
        label: 'How Found Rivertide',
        content: `Heard about Rivertide via: ${howFound.trim()}.`,
        category: 'other',
        source: 'manual',
      });
    }

    set('onboardingCompleted', true);
    set('onboardingDictationEnabled', false);
    onComplete();
  };

  return (
    <div className="relative h-screen flex flex-col overflow-hidden">
      {/* Cloud background.
          Wrapped in an absolutely-positioned layer: CloudShader's root sets
          `position: relative` so its canvas can anchor to it, and Tailwind
          emits `.relative` after `.absolute` — so passing `absolute inset-0`
          straight to it would be silently overridden and drop the shader into
          flex flow, where it gets shrunk and leaves a bare strip below. */}
      <div
        className="absolute inset-0"
        // Fallback for when WebGL is unavailable — the shader returns early in
        // that case, and this keeps the page from flashing bare white.
        style={dark
          ? { background: 'linear-gradient(180deg, #0d1b30 0%, #24405f 100%)' }
          : { background: 'linear-gradient(180deg, #3876ba 0%, #8cbfe8 100%)' }}
      >
        <CloudShader
          className="h-full w-full"
          speed={0.55}
          count={6}
          cloudColor={dark ? '#c9d6e6' : '#fbf8f2'}
          skyTopColor={dark ? '#0d1b30' : '#3876ba'}
          skyBottomColor={dark ? '#24405f' : '#8cbfe8'}
        />
      </div>

      {/* Onboarding-only background music + play/pause */}
      <OnboardingMusic />

      {/* Closing hero — full-bleed over the clouds, progress bar and footer included */}
      {step === 'hero' && (
        <div className="absolute inset-0 z-20">
          <OnboardingHero onEnter={() => setStep('done')} />
        </div>
      )}

      {/* Privacy/ToS Modals */}
      {showPrivacy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setShowPrivacy(false)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative bg-white dark:bg-surface-900 rounded-2xl shadow-xl border border-surface-200 dark:border-surface-800 w-[560px] max-h-[75vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <PrivacyPolicy onClose={() => setShowPrivacy(false)} />
          </div>
        </div>
      )}
      {showTos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setShowTos(false)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative bg-white dark:bg-surface-900 rounded-2xl shadow-xl border border-surface-200 dark:border-surface-800 w-[560px] max-h-[75vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <TermsOfService onClose={() => setShowTos(false)} />
          </div>
        </div>
      )}
      {showGroqGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowGroqGuide(false)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative flex max-h-[88vh] w-[min(760px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-surface-200 bg-white shadow-xl dark:border-surface-800 dark:bg-surface-900" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-surface-200 px-5 py-3 dark:border-surface-700">
              <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100">How to get a Groq API key</h2>
              <button type="button" onClick={() => setShowGroqGuide(false)} aria-label="Close Groq API key guide" className="rounded-lg px-2 py-1 text-lg text-surface-500 hover:bg-surface-100 hover:text-surface-800 dark:hover:bg-surface-800 dark:hover:text-surface-100">×</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <GroqGuidePage />
            </div>
          </div>
        </div>
      )}

      {/* Progress bar */}
      <div className="relative z-10 px-8 pt-6">
        <div className="flex items-center gap-2 mb-1">
          <img src={logoSrc} className="w-5 h-5 rounded" alt="" />
          <span className="text-sm font-bold text-surface-900 dark:text-surface-100 tracking-tight">Rivertide</span>
          <span className="text-surface-400 dark:text-surface-600 mx-1" aria-hidden="true">|</span>
          <span className="flex items-center gap-1.5">
            <img src={codethecureLogoSrc} className="h-4 w-auto" alt="" />
            <span className="text-xs font-semibold text-surface-700 dark:text-surface-300 tracking-tight">CodeTheCure Labs</span>
          </span>
        </div>
        <div className="flex gap-1 mt-4">
          {PROGRESS_STEPS.map((s) => {
            const stepIndex = PROGRESS_STEPS.indexOf(s);
            const currentIndex = PROGRESS_STEPS.indexOf(step as Step);
            const filled = stepIndex <= currentIndex || (step === 'done') || (step === 'personalizing') || (step === 'hero');
            const active = stepIndex === currentIndex;
            return (
              <div
                key={s}
                className={`flex-1 h-1 rounded-full transition-all duration-500 ${
                  filled ? 'bg-brand-500' : 'bg-surface-200 dark:bg-surface-700'
                } ${active ? 'shadow-sm shadow-brand-500/30' : ''}`}
              />
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="relative z-10 flex-1 flex items-center justify-center px-8">
        <div className="w-full max-w-md">
          {step === 'welcome' && (
            <div className="text-center space-y-6 animate-fade-in">
              <img src={logoSrc} className="relative top-2 mx-auto -mb-2 h-[5.5rem] w-[5.5rem] object-contain" alt="Rivertide" />
              <div>
                <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 tracking-tight">
                  Welcome to Rivertide!!
                </h1>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-3 leading-relaxed">
                  Your personal voice assistant designed to help you manage the cognitive load of treatment.
                  Let's get to know each other so I can give you better, more personalized responses.
                </p>
              </div>
            </div>
          )}

          {step === 'privacy' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
                  Your Privacy
                </h2>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-1">
                  Before we continue, here's exactly what leaves your computer.
                </p>
              </div>
              <div className="bg-white/75 dark:bg-surface-900/75 border border-white/70 dark:border-surface-700 rounded-xl px-5 py-4 text-left space-y-2.5 shadow-sm backdrop-blur-sm">
                <div className="flex items-center gap-2">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-emerald-600 dark:text-emerald-400 shrink-0">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                    <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                  </svg>
                  <span className="text-xs font-semibold text-surface-800 dark:text-surface-200 tracking-wide">Your Privacy</span>
                </div>
                <p className="text-[13px] text-surface-800 dark:text-surface-200 leading-relaxed">
                  Your voice is transcribed on this device with Whisper. Your settings, saved history, and knowledge graph stay on this device.
                </p>
                <p className="text-[12px] text-surface-600 dark:text-surface-400 leading-relaxed">
                  AI chat, read-aloud, and enabled AI options send text to the chosen provider. Text polishing is on by default; you can review each option below. Providers handle requests under their own privacy terms.
                </p>
              </div>
            </div>
          )}

          {step === 'name' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
                  What should I call you?
                </h2>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-1">
                  Your first name, a nickname, whatever feels right.
                </p>
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Alex"
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700/60 focus:outline-none focus:ring-2 focus:ring-brand-500/30 text-sm placeholder-surface-400 dark:placeholder-surface-500"
                autoFocus
                onKeyDown={(e) => e.key === 'Enter' && handleNext()}
              />
            </div>
          )}

          {step === 'diagnosis' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
                  Anything about your health you'd like to share?
                </h2>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-1">
                  This helps me personalize responses and track what matters to you. <em>Optional.</em>
                </p>
              </div>
              <div className="space-y-3">
                <input
                  type="text"
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder="e.g. Breast cancer, ADHD, diabetes..."
                  className="w-full px-4 py-3 rounded-xl bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700/60 focus:outline-none focus:ring-2 focus:ring-brand-500/30 text-sm placeholder-surface-400 dark:placeholder-surface-500"
                  autoFocus
                />
                <input
                  type="text"
                  value={diagnosisStage}
                  onChange={(e) => setDiagnosisStage(e.target.value)}
                  placeholder="Stage (optional)"
                  className="w-full px-4 py-3 rounded-xl bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700/60 focus:outline-none focus:ring-2 focus:ring-brand-500/30 text-sm placeholder-surface-400 dark:placeholder-surface-500"
                />
              </div>
            </div>
          )}

          {step === 'found' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
                  How did you hear about Rivertide?
                </h2>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-1">
                  Helps us understand where our community finds us. <em>Optional.</em>
                </p>
              </div>
              <input
                type="text"
                value={howFound}
                onChange={(e) => setHowFound(e.target.value)}
                placeholder="e.g. Doctor recommended, online search, friend..."
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 border border-surface-200 dark:border-surface-700/60 focus:outline-none focus:ring-2 focus:ring-brand-500/30 text-sm placeholder-surface-400 dark:placeholder-surface-500"
                autoFocus
              />
            </div>
          )}

          {step === 'dictationSetup' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">Set up voice dictation</h2>
                <p className="mt-1 text-sm text-surface-900 dark:text-surface-300">Whisper turns speech into text on your device. Download its model to enable the dictation shortcut.</p>
              </div>
              <div className="space-y-3 rounded-xl border border-white/70 bg-white/75 p-4 shadow-sm backdrop-blur-sm dark:border-surface-700 dark:bg-surface-900/75">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-surface-800 dark:text-surface-200">Whisper Small</p>
                    <p className="text-xs text-surface-500">One-time download · about {WHISPER_MODEL_SIZE_MB} MB</p>
                  </div>
                  {whisperReady ? <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Ready</span> : (
                    <button type="button" onClick={() => void downloadWhisper()} disabled={whisperDownloading} className="rounded-lg bg-brand-500 px-3 py-2 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-60">
                      {whisperDownloading ? `${whisperProgress}%` : 'Download model'}
                    </button>
                  )}
                </div>
                {whisperDownloading && <div className="h-1.5 overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700"><div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${whisperProgress}%` }} /></div>}
                {whisperError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{whisperError}</p>}
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/60 bg-white/55 px-4 py-3 dark:border-surface-700 dark:bg-surface-900/50">
                <div>
                  <p className="text-sm font-medium text-surface-800 dark:text-surface-200">Microphone</p>
                  <p className="text-xs text-surface-500">{micPermission === 'granted' ? 'Access is ready.' : 'Rivertide asks only when you choose to record.'}</p>
                </div>
                {micPermission !== 'granted' && <button type="button" onClick={async () => { const granted = await window.electronAPI?.requestMicPermission(); setMicPermission(granted ? 'granted' : 'denied'); }} className="rounded-lg border border-surface-300 px-3 py-2 text-xs font-medium text-surface-700 hover:bg-white/80 dark:border-surface-600 dark:text-surface-200 dark:hover:bg-surface-800">Allow microphone</button>}
              </div>
              {!whisperReady && <p className="text-xs text-surface-600 dark:text-surface-400">The shortcut stays off until Whisper is ready. You can finish this setup after downloading the model.</p>}
            </div>
          )}

          {step === 'aiSetup' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">Set up AI, if you want it</h2>
                <p className="mt-1 text-sm text-surface-900 dark:text-surface-300">Dictation works without an AI key. A key enables AI chat and optional text polishing.</p>
              </div>
              <label className="block space-y-2">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-surface-800 dark:text-surface-200">
                  Groq API key <span className="font-normal text-surface-500">(optional)</span>
                  <button type="button" onClick={() => setShowGroqGuide(true)} className="text-xs font-normal text-brand-600 underline underline-offset-2 hover:text-brand-500 dark:text-brand-300 dark:hover:text-brand-200">Need a key? See how to get one</button>
                </span>
                <input type="password" autoComplete="new-password" value={aiApiKey} onChange={(event) => setAiApiKey(event.target.value)} placeholder="Paste your key, or leave this blank" className="w-full rounded-xl border border-surface-200 bg-white/85 px-4 py-3 text-sm text-surface-800 outline-none focus:border-brand-400 dark:border-surface-700 dark:bg-surface-900/85 dark:text-surface-100" />
              </label>
              <div className="space-y-3 rounded-xl border border-white/70 bg-white/75 p-4 text-sm shadow-sm backdrop-blur-sm dark:border-surface-700 dark:bg-surface-900/75">
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={config.llmPostProcessing} onChange={(event) => set('llmPostProcessing', event.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-500" />
                  <span><span className="font-medium text-surface-800 dark:text-surface-200">Polish dictation with AI</span><span className="mt-0.5 block text-xs leading-relaxed text-surface-500">Sends transcript text to your AI provider. You can turn this off.</span></span>
                </label>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={config.historyEnabled} onChange={(event) => set('historyEnabled', event.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-500" />
                  <span><span className="font-medium text-surface-800 dark:text-surface-200">Save dictation history on this device</span><span className="mt-0.5 block text-xs leading-relaxed text-surface-500">Turn off to skip saving transcripts and audio recordings.</span></span>
                </label>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={config.contextL0Enabled} onChange={(event) => set('contextL0Enabled', event.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-500" />
                  <span><span className="font-medium text-surface-800 dark:text-surface-200">Use active app context</span><span className="mt-0.5 block text-xs leading-relaxed text-surface-500">When enabled, Rivertide can use the active app and window title to shape dictation.</span></span>
                </label>
              </div>
              <p className="text-xs leading-relaxed text-surface-600 dark:text-surface-400">Your key is saved in Rivertide’s local settings. Text sent to Groq is handled under Groq’s own privacy terms. You can also add a different provider later in Settings.</p>
            </div>
          )}

          {step === 'legal' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
                  One last thing
                </h2>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-1">
                  Please review and accept the following before we start.
                </p>
              </div>

              <div className="space-y-3 bg-white dark:bg-surface-850 rounded-xl border border-surface-200 dark:border-surface-700/60 p-4">
                {/* Privacy Policy */}
                <label className="flex items-start gap-3 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={acceptedPrivacy}
                    onChange={(e) => setAcceptedPrivacy(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-brand-500 focus:ring-brand-500/30"
                  />
                  <div className="flex-1">
                    <span className="text-sm text-surface-700 dark:text-surface-300">
                      I have read and accept the{' '}
                      <button
                        onClick={(e) => { e.preventDefault(); setShowPrivacy(true); }}
                        className="text-brand-500 hover:text-brand-400 underline underline-offset-2"
                      >
                        Privacy Policy
                      </button>
                    </span>
                  </div>
                </label>

                {/* Terms of Service */}
                <label className="flex items-start gap-3 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={acceptedTos}
                    onChange={(e) => setAcceptedTos(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-brand-500 focus:ring-brand-500/30"
                  />
                  <div className="flex-1">
                    <span className="text-sm text-surface-700 dark:text-surface-300">
                      I have read and accept the{' '}
                      <button
                        onClick={(e) => { e.preventDefault(); setShowTos(true); }}
                        className="text-brand-500 hover:text-brand-400 underline underline-offset-2"
                      >
                        Terms of Service
                      </button>
                    </span>
                  </div>
                </label>

                {/* Data Acknowledgement */}
                <label className="flex items-start gap-3 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={acknowledgedData}
                    onChange={(e) => setAcknowledgedData(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-brand-500 focus:ring-brand-500/30"
                  />
                  <div className="flex-1">
                    <span className="text-sm text-surface-700 dark:text-surface-300">
                      I understand that voice transcription uses Whisper on this device; saved history and knowledge stay on this device. AI chat, text polishing, and read-aloud send the relevant text and context to my selected provider under its privacy terms.
                    </span>
                  </div>
                </label>
              </div>
            </div>
          )}

          {step === 'practice' && (
            <div className="space-y-5 animate-fade-in">
              <div>
                <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">Try a sample email</h2>
                <p className="mt-1 text-sm text-surface-900 dark:text-surface-300">This is a private practice draft. Nothing is sent. Speak a sentence, then edit it here.</p>
              </div>
              <div className="overflow-hidden rounded-xl border border-white/70 bg-white/85 shadow-sm backdrop-blur-sm dark:border-surface-700 dark:bg-surface-900/85">
                <div className="space-y-3 border-b border-surface-200/70 px-4 py-3 dark:border-surface-700/70">
                  <p className="text-xs text-surface-500">To: <span className="text-surface-700 dark:text-surface-300">care-team@example.test</span></p>
                  <p className="text-xs text-surface-500">Subject: <span className="text-surface-700 dark:text-surface-300">A question for my next visit</span></p>
                </div>
                <textarea value={draftBody} onChange={(event) => setDraftBody(event.target.value)} placeholder="Your practice message will appear here…" rows={4} className="w-full resize-none bg-transparent px-4 py-3 text-sm text-surface-800 outline-none placeholder:text-surface-400 dark:text-surface-200" />
                <div className="flex items-center justify-between border-t border-surface-200/70 px-3 py-2 dark:border-surface-700/70">
                  <span className="text-xs text-surface-500">Email demo</span>
                </div>
              </div>
              <p className="text-sm leading-relaxed text-surface-600 dark:text-surface-300">
                Click in the draft, press <kbd className="rounded border border-surface-300 bg-white px-1.5 py-0.5 font-mono text-xs dark:border-surface-600 dark:bg-surface-800">{window.electronAPI?.platform === 'darwin' ? '⌘ Shift Space' : 'Ctrl Shift Space'}</kbd> to start dictating, then press it again to finish.
                {' '}Try: <span className="font-medium text-surface-800 dark:text-surface-100">“I’ve been feeling nauseous after treatment. What can I do?”</span>
              </p>
              {!whisperReady && <p className="text-xs text-amber-800 dark:text-amber-300">Download Whisper on the previous setup page to use the dictation shortcut. You can still continue without dictating.</p>}
            </div>
          )}

          {step === 'done' && (
            <div className="text-center space-y-6 animate-fade-in">
              <div className="flex h-16 w-16 items-center justify-center mx-auto">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-emerald-500">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
              </div>
              <div>
                <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 tracking-tight">
                  You're all set{name ? `, ${name.trim()}` : ''}!
                </h1>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-3 leading-relaxed">
                  Everything you shared is saved to your personal knowledge. You can edit or delete
                  anything anytime. Press <kbd className="inline-block mx-0.5 px-1.5 py-0.5 bg-white dark:bg-surface-700 border border-surface-200 dark:border-surface-600 rounded text-[11px] font-mono shadow-sm">{window.electronAPI?.platform === 'darwin' ? 'Cmd+Shift+Space' : 'Ctrl+Shift+Space'}</kbd> to start dictating.
                </p>
              </div>
            </div>
          )}

          {step === 'personalizing' && (
            <div className="text-center space-y-6 animate-fade-in">
              <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-500/10 flex items-center justify-center mx-auto border border-brand-500/10">
                <svg className="animate-spin text-brand-500" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" strokeDasharray="31.4 31.4" strokeLinecap="round"/>
                </svg>
              </div>
              <div>
                <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100 tracking-tight">
                  Personalizing your experience...
                </h1>
                <p className="text-sm text-surface-900 dark:text-surface-300 mt-3 leading-relaxed">
                  Setting up your knowledge graph and preferences.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer with navigation */}
      <div className="relative z-10 px-8 py-6 flex items-center justify-between">
        <div className="text-xs text-surface-900 dark:text-surface-400">
          {(() => {
            // Only the mid-flow steps get a counter. Indexing a non-member
            // step ('hero', 'done', 'personalizing') would render a false step count.
            const i = PROGRESS_STEPS.indexOf(step as Step);
            if (i <= 1 || i < 0) return '';
            return `${i + 1} of ${PROGRESS_STEPS.length}`;
          })()}
        </div>
        <div className="flex gap-3">
          {(step !== 'done' && step !== 'personalizing' && step !== 'hero') && (
            <>
              {step !== 'welcome' && (
                <button
                  onClick={handleBack}
                  className="px-5 py-2.5 rounded-xl text-sm font-medium text-surface-900 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                >
                  Back
                </button>
              )}
              <button
                onClick={handleNext}
                disabled={!canProceed() || advancing}
                className={`px-6 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  canProceed()
                    ? 'bg-brand-500 text-white hover:bg-brand-600 shadow-sm shadow-brand-500/20'
                    : 'bg-surface-200 dark:bg-surface-700 text-surface-400 dark:text-surface-500 cursor-not-allowed'
                }`}
              >
                Continue
              </button>
            </>
          )}
          {step === 'done' && (
            <button
              onClick={handleGetStarted}
              className="px-8 py-2.5 rounded-xl bg-brand-500 text-white text-sm font-medium hover:bg-brand-600 shadow-sm shadow-brand-500/20 transition-all"
            >
              Get Started
            </button>
          )}
          {step === 'personalizing' && (
            <button
              disabled
              className="px-8 py-2.5 rounded-xl bg-brand-500/60 text-white text-sm font-medium cursor-not-allowed"
            >
              <span className="flex items-center gap-2">
                <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <circle cx="12" cy="12" r="10" strokeDasharray="31.4 31.4" strokeLinecap="round"/>
                </svg>
                Personalizing your experience...
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
