import { useState, useEffect, useRef } from 'react';
import { useConfigStore } from '../../stores/configStore';
import { PasswordInput, Input, Button, SettingRow } from '../../components/ui';
import { useTranslation } from '../../i18n';
import { friendlyErrorMessage } from '../../utils/friendlyError';
import {
  WHISPER_MODEL_DISPLAY, WHISPER_MODEL_SIZE_MB,
  LLM_PROVIDERS, LLM_PROVIDER_MAP, LLMProviderConfig,
} from '../../types/config';

type DownloadStatus = 'idle' | 'downloading' | 'done' | 'error';

const EMPTY_PROVIDER: LLMProviderConfig = { apiKey: '', baseUrl: '', model: '' };

export function ProviderSettings({ onOpenGuide }: { onOpenGuide?: () => void }) {
  const config = useConfigStore((s) => s.config);
  const set = useConfigStore((s) => s.set);
  const { t } = useTranslation();
  const [dlStatus, setDlStatus] = useState<DownloadStatus>('idle');
  const [dlProgress, setDlProgress] = useState(0);
  const [dlStage, setDlStage] = useState('');
  const [dlError, setDlError] = useState('');
  const [modelSize, setModelSize] = useState(0);
  const [binaryOk, setBinaryOk] = useState(false);
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean>>({});
  const [keyDraft, setKeyDraft] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; title: string; detail: string; raw?: string } | null>(null);
  const mountedRef = useRef(true);

  const activeId = config.activeLlmProvider || 'groq';
  const def = LLM_PROVIDER_MAP[activeId];
  const current = config.llmProviders?.[activeId] ?? EMPTY_PROVIDER;
  const draftKey = (keyDraft[activeId] ?? '').trim();
  const hasPendingKey = draftKey.length > 0;
  const hasSavedKey = Boolean(keyStatus[activeId]);

  const isConfigured = (id: string): boolean => {
    const d = LLM_PROVIDER_MAP[id];
    if (!d) return false;
    if (!d.requiresKey) return true;
    // Credentials live in the main process only, so ask whether one is saved.
    return Boolean(keyStatus[id]);
  };

  const selectProvider = (id: string) => {
    set('activeLlmProvider', id);
    setTestResult(null);
  };

  const updateProvider = (patch: Partial<LLMProviderConfig>) => {
    setTestResult(null);
    set('llmProviders', { ...(config.llmProviders ?? {}), [activeId]: { ...current, ...patch } });
  };

  const commitVerifiedKey = (providerId: string, apiKey: string) => {
    const latestProviders = useConfigStore.getState().config.llmProviders ?? {};
    const latest = latestProviders[providerId] ?? EMPTY_PROVIDER;
    set('llmProviders', { ...latestProviders, [providerId]: { ...latest, apiKey } });
    if (providerId === 'groq') set('groqApiKey', apiKey);
    setKeyDraft((draft) => {
      const next = { ...draft };
      delete next[providerId];
      return next;
    });
    refreshKeyStatus();
  };

  const handleDiscardDraft = () => {
    setKeyDraft((draft) => {
      const next = { ...draft };
      delete next[activeId];
      return next;
    });
    setTestResult(null);
  };

  const handleRemoveKey = async () => {
    if (!window.electronAPI?.clearProviderKey) return;
    await window.electronAPI.clearProviderKey(activeId);
    setKeyDraft((draft) => {
      const next = { ...draft };
      delete next[activeId];
      return next;
    });
    setTestResult(null);
    refreshKeyStatus();
  };

  const checkBinary = () => {
    window.electronAPI?.whisperIsBinaryAvailable().then(setBinaryOk);
  };

  const refreshKeyStatus = () => {
    window.electronAPI?.getSecretStatus().then((status) => setKeyStatus(status ?? {}));
  };

  useEffect(() => {
    if (!window.electronAPI) return;
    Promise.all([window.electronAPI.whisperIsDownloaded(), window.electronAPI.whisperIsBinaryAvailable()]).then(([dl, binary]) => {
      if (dl) setDlStatus('done');
      set('localWhisperModelDownloaded', dl && binary);
    });
    window.electronAPI.whisperModelSize().then(setModelSize);
    checkBinary();
    refreshKeyStatus();
  }, []);

  useEffect(() => {
    if (!window.electronAPI) return;
    return window.electronAPI.onWhisperDownloadProgress((pct) => {
      if (mountedRef.current) setDlProgress(pct);
    });
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onWhisperDownloadStage) return;
    return window.electronAPI.onWhisperDownloadStage((stage) => {
      if (mountedRef.current) setDlStage(stage);
    });
  }, []);

  const handleDownload = async () => {
    if (!window.electronAPI) return;
    setDlStatus('downloading');
    setDlProgress(0);
    setDlStage('model-download');
    setDlError('');
    const r = await window.electronAPI.whisperStartDownload();
    if (r.success) {
      setDlStatus('done');
      set('localWhisperModelDownloaded', true);
      const size = await window.electronAPI.whisperModelSize();
      setModelSize(size);
      checkBinary();
    } else {
      setDlStatus('error');
      setDlError(r.error || 'Download failed');
    }
    setDlStage('');
  };

  const handleCancelDownload = async () => {
    if (!window.electronAPI) return;
    await window.electronAPI.whisperCancelDownload();
    setDlStatus('idle');
  };

  const handleTest = async () => {
    if (!window.electronAPI) return;
    setTesting(true);
    setTestResult(null);
    const providerId = activeId;
    const candidateKey = (keyDraft[providerId] ?? '').trim();
    try {
      const r = await window.electronAPI.testGroqConnection({
        providerId,
        apiKey: candidateKey || undefined,
        baseUrl: current.baseUrl,
        model: current.model,
      });
      if (r.success) {
        if (candidateKey) {
          commitVerifiedKey(providerId, candidateKey);
          setTestResult({
            ok: true,
            title: t('settings.providers.connectionOk'),
            detail: t('settings.providers.apiKeySavedMsg'),
          });
        } else {
          setTestResult({
            ok: true,
            title: t('settings.providers.connectionOk'),
            detail: r.message ?? '',
          });
        }
      } else {
        const raw = r.error ?? 'Connection failed';
        const friendly = friendlyErrorMessage(raw, t);
        setTestResult({ ok: false, title: friendly.title, detail: friendly.detail, raw });
      }
    } catch (e: any) {
      const raw = e?.message ?? String(e);
      const friendly = friendlyErrorMessage(raw, t);
      setTestResult({ ok: false, title: friendly.title, detail: friendly.detail, raw });
    }
    setTesting(false);
  };

  const stageLabel = (stage: string) => {
    switch (stage) {
      case 'model-download': return t('settings.providers.stageModel');
      case 'model-verify': return t('settings.providers.stageVerify');
      case 'engine-download': return t('settings.providers.stageEngineDownload');
      case 'engine-install': return t('settings.providers.stageEngineInstall');
      default: return '';
    }
  };

  const fmtSize = (bytes: number) => {
    if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(0)} KB`;
    return `${(bytes / 1_000_000).toFixed(1)} MB`;
  };

  return (
    <div className="space-y-6">
      {/* ── Local Whisper (STT) ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-brand-500">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
            <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
            <line x1="12" y1="19" x2="12" y2="23"/>
            <line x1="8" y1="23" x2="16" y2="23"/>
          </svg>
          <h3 className="text-sm font-semibold text-surface-800 dark:text-surface-200">
            {t('settings.providers.sttTitle')}
          </h3>
        </div>

        <div className="bg-surface-50 dark:bg-surface-850 rounded-xl p-4 border border-surface-200 dark:border-surface-800">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="text-sm font-medium text-surface-800 dark:text-surface-200">{WHISPER_MODEL_DISPLAY}</p>
              <p className="text-xs text-surface-500 mt-0.5">
                {dlStatus === 'done'
                  ? `${t('settings.providers.modelDownloaded')} (${fmtSize(modelSize)})`
                  : `~${WHISPER_MODEL_SIZE_MB} MB`}
              </p>
            </div>

            {dlStatus === 'downloading' ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-surface-500 tabular-nums">{dlProgress}%</span>
                <Button variant="ghost" size="sm" onClick={handleCancelDownload}>
                  {t('common.cancel')}
                </Button>
              </div>
            ) : dlStatus === 'done' && binaryOk ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-emerald-500/10 border border-emerald-500/20">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-emerald-500"><polyline points="20 6 9 17 4 12"/></svg>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">{t('settings.providers.ready')}</span>
              </span>
            ) : (
              <Button variant="secondary" size="sm" onClick={handleDownload}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                {t('settings.providers.download')}
              </Button>
            )}
          </div>

          {/* Progress bar + what is happening right now */}
          {dlStatus === 'downloading' && (
            <>
              <div className="w-full h-1.5 rounded-full bg-surface-200 dark:bg-surface-700 overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all duration-300"
                  style={{ width: `${dlProgress}%` }}
                />
              </div>
              {dlStage && (
                <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">
                  {stageLabel(dlStage)}
                </p>
              )}
            </>
          )}

          {/* Binary not ready after model download */}
          {dlStatus === 'done' && !binaryOk && (
            <p className="mt-2 text-xs text-amber-500">
              {t('settings.providers.engineMissing')}
            </p>
          )}

          {/* Error */}
          {dlStatus === 'error' && (
            <p className="mt-2 text-xs text-red-500">{dlError}</p>
          )}
        </div>
      </div>

<hr className="border-surface-200 dark:border-surface-800/40" />

      {/* ── LLM Provider (bring your own) ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-brand-500">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
          <h3 className="text-sm font-semibold text-surface-800 dark:text-surface-200">{t('settings.providers.llmTitle')}</h3>
        </div>

        <p className="text-xs text-surface-500 dark:text-surface-400 leading-relaxed">
          {t('settings.providers.llmDesc')}
        </p>

        {/* Provider picker */}
        <div className="flex flex-wrap gap-1.5">
          {LLM_PROVIDERS.map((p) => {
            const active = activeId === p.id;
            const configured = isConfigured(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProvider(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-brand-500 text-white border-brand-500'
                    : 'bg-surface-50 dark:bg-surface-850 text-surface-600 dark:text-surface-300 border-surface-200 dark:border-surface-800 hover:border-brand-500/50'
                }`}
              >
                {p.name}
                {configured && <span className="ml-1.5 opacity-60" aria-hidden="true">•</span>}
              </button>
            );
          })}
        </div>

        {def && (
          <div className="space-y-3 pt-1">
            {def.requiresKey && (
              <SettingRow wide label={t('settings.providers.apiKey')} description={t('settings.providers.apiKeyDesc')}>
                <div className="space-y-1.5 w-full">
                  <PasswordInput
                    value={keyDraft[activeId] ?? ''}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setKeyDraft((draft) => ({ ...draft, [activeId]: nextVal }));
                      setTestResult(null);
                    }}
                    placeholder={hasSavedKey ? t('settings.providers.apiKeySaved') : def.apiKeyPlaceholder}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className={hasPendingKey ? 'text-amber-600 dark:text-amber-400' : hasSavedKey ? 'text-emerald-600 dark:text-emerald-400' : 'text-surface-400'}>
                      {hasPendingKey
                        ? t('settings.providers.apiKeyPending')
                        : hasSavedKey
                          ? t('settings.providers.apiKeyActive')
                          : ''}
                    </span>
                    <div className="flex items-center gap-3">
                      {hasPendingKey && (
                        <button
                          type="button"
                          onClick={handleDiscardDraft}
                          className="text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200 underline"
                        >
                          {t('settings.providers.discardDraft')}
                        </button>
                      )}
                      {hasSavedKey && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveKey()}
                          className="text-red-500 hover:text-red-600 dark:text-red-400 underline"
                        >
                          {t('settings.providers.removeKey')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </SettingRow>
            )}

            {/* Custom endpoints only — presets hide this to reduce noise */}
            {(def.id === 'custom' || def.id === 'ollama') && (
              <SettingRow wide label={t('settings.providers.baseUrl')} description={t('settings.providers.baseUrlDesc')}>
                <Input
                  value={current.baseUrl}
                  onChange={(e) => updateProvider({ baseUrl: e.target.value })}
                  placeholder={def.defaultBaseUrl || 'https://api.example.com/v1'}
                />
              </SettingRow>
            )}

            <SettingRow wide label={t('settings.providers.model')} description={t('settings.providers.modelDesc')}>
              <div className="flex flex-col gap-2 w-full">
                {def.models.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {def.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateProvider({ model: m })}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono border transition-colors ${
                          current.model === m
                            ? 'bg-brand-500/10 border-brand-500/50 text-brand-600 dark:text-brand-400'
                            : 'border-surface-200 dark:border-surface-700 text-surface-500 dark:text-surface-400 hover:border-brand-500/40'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
                <Input
                  value={current.model}
                  onChange={(e) => updateProvider({ model: e.target.value })}
                  placeholder={def.defaultModel || 'model-id'}
                  className="font-mono text-xs"
                />
              </div>
            </SettingRow>

            {def.docsUrl && (
              <a
                href={def.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-brand-500 hover:text-brand-400 transition-colors"
              >
                {t('settings.providers.getApiKey')}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/>
                </svg>
              </a>
            )}

            {/* Groq has an in-app setup walkthrough; keep it reachable */}
            {activeId === 'groq' && onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="inline-flex items-center gap-1 text-xs text-brand-500 hover:text-brand-400 transition-colors"
              >
                {t('settings.providers.groqGuideLink')}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/>
                </svg>
              </button>
            )}

            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-3 flex-wrap">
                <Button variant="secondary" size="sm" onClick={handleTest} loading={testing} disabled={testing}>
                  {!testing && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>}
                  {hasPendingKey ? t('settings.providers.testAndSave') : t('settings.providers.testConnection')}
                </Button>
                {testResult && testResult.ok && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-emerald-500/10 border border-emerald-500/20">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-emerald-500"><polyline points="20 6 9 17 4 12"/></svg>
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">{testResult.title}</span>
                    {testResult.detail && (
                      <>
                        <span className="text-surface-400">·</span>
                        <span className="text-surface-500 tabular-nums">{testResult.detail}</span>
                      </>
                    )}
                  </span>
                )}
              </div>
              {testResult && !testResult.ok && (
                <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs">
                  <div className="flex items-start gap-2">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0 text-red-500"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium text-red-700 dark:text-red-300">{testResult.title}</p>
                      <p className="text-surface-600 dark:text-surface-300">{testResult.detail}</p>
                      {testResult.raw && testResult.raw !== testResult.detail && (
                        <details className="pt-0.5">
                          <summary className="cursor-pointer text-[11px] text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-200 select-none">
                            {t('settings.providers.technicalDetails')}
                          </summary>
                          <pre className="mt-1 whitespace-pre-wrap break-all rounded bg-surface-900/5 p-2 font-mono text-[11px] text-surface-600 dark:bg-black/30 dark:text-surface-300">{testResult.raw}</pre>
                        </details>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
