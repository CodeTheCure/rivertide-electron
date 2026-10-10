import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { useConfigStore } from '../stores/configStore';
import { MorphOrb } from '../components/ui/MorphOrb';
import { friendlyErrorMessage } from '../utils/friendlyError';
import { getLLMProviderOpts } from '../types/config';
import type { ChatMessage } from '../types/config';

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function ChatPage() {
  const { t } = useTranslation();
  const config = useConfigStore((s) => s.config);

  const [history, setHistory] = useState<ChatMessage[]>([]);
  // The orb reads this through a ref so its animation loop never re-runs on
  // a history append — only the final string matters to it.
  const historyRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    let cancelled = false;
    const api = window.electronAPI;
    if (!api?.loadChatMessages) return;
    api.loadChatMessages().then((msgs) => {
      if (!cancelled && Array.isArray(msgs)) setHistory(msgs);
    }).catch(() => { /* corrupt history file — start clean */ });
    return () => { cancelled = true; };
  }, []);

  const handleSubmit = useCallback(async (text: string): Promise<string> => {
    const api = window.electronAPI;
    if (!api?.sendChatMessage) return t('chat.orb.offline');
    if (!getLLMProviderOpts(config)) return t('chat.orb.noKey');

    const userMsg: ChatMessage = { id: newId(), role: 'user', content: text, timestamp: Date.now() };
    const prior = historyRef.current;
    const withUser = [...prior, userMsg];
    setHistory(withUser);
    historyRef.current = withUser;

    const res = await api.sendChatMessage(
      text,
      prior.map(({ role, content }) => ({ role, content })),
    );

    if (!res.success || !res.response) {
      // Surface the reason inside the answer card rather than throwing —
      // the orb falls back to a canned body on rejection and would hide it.
      const { title, detail } = friendlyErrorMessage(res.error || '', t);
      return `${title}${detail ? ` — ${detail}` : ''}`;
    }

    const assistantMsg: ChatMessage = { id: newId(), role: 'assistant', content: res.response, timestamp: Date.now() };
    const next = [...withUser, assistantMsg];
    setHistory(next);
    historyRef.current = next;
    api.saveChatMessages?.(next);
    return res.response;
  }, [config, t]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-surface-200 dark:border-surface-800/60">
        <h1 className="text-[17px] font-semibold text-surface-900 dark:text-surface-100">
          {t('chat.title')}
        </h1>
      </div>

      {/* Chat stage */}
      <div className="flex-1 min-h-0">
        <MorphOrb
          onSubmit={handleSubmit}
          strings={{
            placeholder: t('chat.orb.placeholder'),
            labels: [
              t('chat.orb.label1'),
              t('chat.orb.label2'),
              t('chat.orb.label3'),
              t('chat.orb.label4'),
            ],
            done: t('chat.orb.done'),
            answerTitle: t('chat.orb.answerTitle'),
            reset: t('chat.orb.reset'),
            send: t('chat.orb.send'),
          }}
        />
      </div>

      {/* Account link — optional. Chat works fully offline with your own key;
          linking only unlocks the hosted CodeTheCure agents. */}
      <div className="shrink-0 px-6 pb-4">
        <div className="rt-card px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-surface-800 dark:text-surface-200">{t('chat.ctaTitle')}</h2>
              <p className="text-xs text-surface-500 dark:text-surface-400 mt-1 leading-relaxed">{t('chat.ctaDesc')}</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <a
                href="https://www.codethecure.app/login"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl bg-brand-500 text-white text-sm font-medium hover:bg-brand-600 transition-colors"
              >
                {t('chat.ctaSignIn')}
              </a>
              <a
                href="https://www.codethecure.app/signup"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-xl border border-surface-200 dark:border-surface-700 text-surface-700 dark:text-surface-300 text-sm font-medium hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors"
              >
                {t('chat.ctaSignUp')}
              </a>
            </div>
          </div>
          <p className="text-[11px] text-surface-400 dark:text-surface-500 mt-3 leading-relaxed">
            {t('chat.ctaPrivacy')}
          </p>
        </div>
      </div>
    </div>
  );
}