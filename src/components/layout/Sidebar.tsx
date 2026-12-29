import { useEffect, useState } from 'react';
import { useConfigStore } from '../../stores/configStore';
import { useTranslation } from '../../i18n';
import logoSrc from '../../assets/logo.png';
import { MeditationMiniPlayer } from '../ui/MeditationMiniPlayer';
import ctcLogo from '../../assets/codethecure-logo.png';

export type PageID = 'dashboard' | 'insights' | 'dictation' | 'history' | 'calendar' | 'dictionary' | 'chat' | 'knowledgeGraph' | 'guide' | 'analysis' | 'meditation';

interface SidebarProps {
  current: PageID;
  onNavigate: (page: PageID) => void;
  onOpenSettings: () => void;
}

const navItems: Array<{ id: PageID; i18nKey: string; icon: JSX.Element }> = [
  {
    id: 'dashboard',
    i18nKey: 'sidebar.home',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
  },
  {
    id: 'insights',
    i18nKey: 'sidebar.insights',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="6" y1="20" x2="6" y2="14"/><line x1="12" y1="20" x2="12" y2="8"/><line x1="18" y1="20" x2="18" y2="11"/></svg>,
  },
  {
    id: 'dictation',
    i18nKey: 'sidebar.dictation',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>,
  },
  {
    id: 'history',
    i18nKey: 'sidebar.history',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  },
  {
    id: 'calendar',
    i18nKey: 'sidebar.calendar',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="3" y1="14" x2="21" y2="14"/><line x1="3" y1="18" x2="21" y2="18"/></svg>,
  },
  {
    id: 'dictionary',
    i18nKey: 'sidebar.dictionary',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>,
  },
  {
    id: 'chat',
    i18nKey: 'sidebar.chat',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
  },
  {
    id: 'meditation',
    i18nKey: 'sidebar.meditation',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.64 5.64l12.72 12.72M18.36 5.64 5.64 18.36"/></svg>,
  },
  {
    id: 'knowledgeGraph',
    i18nKey: 'sidebar.knowledgeGraph',
    icon: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4.5a3 3 0 0 0-5.8 1.4 3.5 3.5 0 0 0-1.1 6.4 3.3 3.3 0 0 0 3 5.7A3.2 3.2 0 0 0 12 20z"/><path d="M12 4.5a3 3 0 0 1 5.8 1.4 3.5 3.5 0 0 1 1.1 6.4 3.3 3.3 0 0 1-3 5.7A3.2 3.2 0 0 1 12 20z"/><path d="M12 4.5v15.2M8.4 8.5c1.6 0 2.4.8 2.4 2m4.8-2c-1.6 0-2.4.8-2.4 2m-4.2 4.4c1.5 0 2.4.7 2.8 1.8m4.2-1.8c-1.5 0-2.4.7-2.8 1.8"/></svg>,
  },
];

const REPO_ISSUES_URL = 'https://github.com/CodeTheCure/rivertide-electron/issues';

export function Sidebar({ current, onNavigate, onOpenSettings }: SidebarProps) {
  const theme = useConfigStore((s) => s.config.theme);
  const set = useConfigStore((s) => s.set);
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const [logoHovered, setLogoHovered] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  useEffect(() => {
    if (!feedbackOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFeedbackOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [feedbackOpen]);
  useEffect(() => {
    if (current !== 'meditation') return;
    const timer = window.setTimeout(() => setCollapsed(true), 240);
    return () => window.clearTimeout(timer);
  }, [current]);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    set('theme', next);
  };
  const isDark = theme === 'dark';

  return (
    <div className={`flex flex-col border-r border-surface-200 dark:border-surface-800/60 bg-paper-deep dark:bg-surface-950 transition-all duration-200 ${collapsed ? 'w-[60px]' : 'w-[172px]'}`}>
      {/* Brand + collapse toggle (click logo to collapse, hover shows arrow) */}
      <div className="relative px-3 pt-5 pb-4">
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          onMouseEnter={() => setLogoHovered(true)}
          onMouseLeave={() => setLogoHovered(false)}
          aria-label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          aria-expanded={!collapsed}
          title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          className={`w-full flex items-center cursor-pointer select-none rounded-xl transition-all duration-150
            ${collapsed ? 'justify-center mx-auto' : 'gap-2.5 pl-5'}
            ${logoHovered ? 'bg-surface-100 dark:bg-surface-800/50' : ''}
            py-2 -mx-1 px-3`}
        >
          <img src={logoSrc} className={`${collapsed ? 'w-10 h-10 max-w-none' : 'w-6 h-6'} rounded shrink-0 object-contain ${logoHovered ? 'opacity-90' : ''}`} alt="" />
          {!collapsed && (
            <>
              <span className="rt-display text-[17px] font-bold text-surface-900 dark:text-surface-100 tracking-tight">
                Rivertide
              </span>
              {/* Collapse arrow — only visible on hover */}
              <span
                className={`ml-auto transition-all duration-150 ease-out
                  ${logoHovered ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-1'}
                  text-surface-400`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <path d="M15 10l-4 4-4-4" />
                </svg>
              </span>
            </>
          )}
          {collapsed && logoHovered && (
            <span className="absolute right-0 top-1/2 -translate-y-1/2 w-5 h-8 flex items-center justify-center">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-surface-400">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M9 18l6-6-6-6" />
              </svg>
            </span>
          )}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-2 space-y-1.5">
        {navItems.map((item) => {
          const active = current === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-label={t(item.i18nKey)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-[13px] rt-nav-btn
                ${collapsed ? 'justify-center' : ''}
                ${active
                  ? 'rt-nav-btn-active bg-brand-500/10 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300 font-semibold'
                  : 'text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-850'
                }`}
              title={collapsed ? t(item.i18nKey) : undefined}
            >
              <span className={collapsed ? '' : 'shrink-0'}>{item.icon}</span>
              {!collapsed && <span>{t(item.i18nKey)}</span>}
            </button>
          );
        })}
      </nav>

      {current !== 'meditation' && (
        <div className="px-2 pt-2">
          <MeditationMiniPlayer collapsed={collapsed} onOpen={() => onNavigate('meditation')} />
        </div>
      )}

      {/* Feedback */}
      <div className={`px-2 pt-3 pb-2 ${collapsed ? 'flex justify-center' : ''}`}>
        <button
          type="button"
          onClick={() => setFeedbackOpen(true)}
          aria-label={t('sidebar.feedback')}
          title={t('sidebar.feedback')}
          className={`rt-btn flex items-center bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700
            text-surface-700 dark:text-surface-200 text-[13px] font-medium transition-colors
            ${collapsed ? 'w-9 h-9 justify-center' : 'w-full gap-2.5 px-3 py-2.5'}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
            <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-3.8-.8L3 21l1.9-5.2a8.4 8.4 0 0 1-1.4-4.6 8.4 8.4 0 0 1 9-8.2 8.4 8.4 0 0 1 8.5 8.5z"/>
          </svg>
          {!collapsed && <span>{t('sidebar.feedback')}</span>}
        </button>
      </div>

      {/* Bottom icons */}
      <div className={`px-2 py-3 border-t border-surface-200 dark:border-surface-800/40 flex items-center gap-1 ${collapsed ? 'flex-col' : ''}`}>
        <button
          type="button"
          onClick={onOpenSettings}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
          aria-label={t('sidebar.settings')}
          title={t('sidebar.settings')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
          aria-label={isDark ? t('sidebar.lightMode') : t('sidebar.darkMode')}
          title={isDark ? t('sidebar.lightMode') : t('sidebar.darkMode')}
        >
          {isDark ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          )}
        </button>
      </div>

      {feedbackOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center animate-fade-in"
          onClick={(e) => { if (e.target === e.currentTarget) setFeedbackOpen(false); }}
        >
          <div className="rt-card w-[420px] max-w-[90vw] p-6 relative">
            <button
              onClick={() => setFeedbackOpen(false)}
              className="absolute top-3 right-3 w-8 h-8 flex items-center justify-center rounded-lg text-surface-400 hover:text-surface-700 dark:hover:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
              aria-label={t('common.close')}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
            <h2 className="text-base font-bold text-surface-900 dark:text-surface-100 mb-2">
              {t('sidebar.feedbackTitle')}
            </h2>
            <p className="text-sm text-surface-600 dark:text-surface-400 leading-relaxed mb-5">
              {t('sidebar.feedbackBody')}
            </p>
            <a
              href={REPO_ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="rt-btn inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium bg-[#1a1a1a] hover:bg-[#2a2a2a] dark:bg-white dark:hover:bg-surface-200 text-white dark:text-[#1a1a1a] transition-colors"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.9a3.4 3.4 0 0 0-.9-2.6c3-.3 6.2-1.5 6.2-6.7A5.2 5.2 0 0 0 19.9 5a4.9 4.9 0 0 0-.1-3.7s-1.2-.4-4 1.5a13.6 13.6 0 0 0-7.6 0C5.4.9 4.2 1.3 4.2 1.3A4.9 4.9 0 0 0 4.1 5a5.2 5.2 0 0 0-1.4 3.8c0 5.2 3.2 6.4 6.2 6.7a3.4 3.4 0 0 0-.9 2.6V22"/>
              </svg>
              {t('sidebar.feedbackLink')}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
              </svg>
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
