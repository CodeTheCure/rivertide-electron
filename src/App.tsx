import { useState, useEffect } from 'react';
import { useConfigStore } from './stores/configStore';
import { useTranslation, detectLocale, Locale } from './i18n';
import { useChatStore } from './stores/chatStore';
import { TitleBar } from './components/layout/TitleBar';
import { Sidebar, PageID } from './components/layout/Sidebar';
import { DashboardPage } from './pages/DashboardPage';
import { InsightsPage } from './pages/InsightsPage';
import { DictationPage } from './pages/DictationPage';
import { HistoryPage } from './pages/HistoryPage';
import { DictionaryPage } from './pages/DictionaryPage';
import { ChatPage } from './pages/ChatPage';
import { KnowledgeGraphPage } from './pages/KnowledgeGraphPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { GroqGuidePage } from './pages/GroqGuidePage';
import { SettingsModal } from './pages/settings/SettingsLayout';
import { OverlayPage } from './pages/OverlayPage';
import { UpdateNotification } from './components/UpdateNotification';
import { MeditationPage } from './pages/MeditationPage';
import { MeditationMiniPlayer } from './components/ui/MeditationMiniPlayer';
import { meditationAudio } from './services/meditationAudio';
import { CalendarPage } from './pages/CalendarPage';
import { AnalysisPage } from './pages/AnalysisPage';

function applyTheme(theme: string) {
  const root = document.documentElement;
  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark', prefersDark);
  } else {
    root.classList.toggle('dark', theme === 'dark');
  }
}

export default function App() {
  const [page, setPage] = useState<PageID>('dashboard');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const appendMessage = useChatStore((s) => s.appendMessage);
  const initializeChat = useChatStore((s) => s.initialize);
  const theme = useConfigStore((s) => s.config.theme);
  const uiLanguage = useConfigStore((s) => s.config.uiLanguage);
  const onboardingCompleted = useConfigStore((s) => s.config.onboardingCompleted);
  const loaded = useConfigStore((s) => s.loaded);
  const load = useConfigStore((s) => s.load);
  const { setLocale } = useTranslation();
  const navigate = (nextPage: PageID) => {
    if (nextPage === 'meditation') void meditationAudio.play();
    setPage(nextPage);
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { initializeChat(); }, [initializeChat]);

  useEffect(() => {
    if (!window.electronAPI?.onCommandMessage) return;
    return window.electronAPI.onCommandMessage((message) => appendMessage(message));
  }, [appendMessage]);

  // Listen for navigation events from main process (e.g. Dock menu)
  useEffect(() => {
    if (!window.electronAPI) return;
    return window.electronAPI.onNavigate((p) => {
      if (p === 'settings') {
        setSettingsOpen(true);
      } else {
        navigate(p as PageID);
      }
    });
  }, []);

  // Sync UI language from config to i18n context
  useEffect(() => {
    if (!loaded) return;
    const lang = uiLanguage === 'auto' ? detectLocale() : uiLanguage as Locale;
    setLocale(lang);
  }, [loaded, uiLanguage, setLocale]);

  // Apply theme on config change
  useEffect(() => {
    if (!loaded) return;
    applyTheme(theme);
  }, [loaded, theme]);

  // Listen for system theme changes when in 'system' mode
  useEffect(() => {
    if (!loaded || theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [loaded, theme]);

  // Check if this is the overlay window
  if (window.location.hash === '#/overlay') {
    return <OverlayPage />;
  }

  if (!loaded) {
    return (
      <div className="h-screen flex items-center justify-center bg-paper dark:bg-surface-950">
        <div className="w-6 h-6 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Show onboarding if not completed
  if (!onboardingCompleted) {
    return (
      <div className="h-screen flex flex-col bg-paper dark:bg-surface-950">
        <OnboardingPage onComplete={() => {}} />
      </div>
    );
  }

  const renderPage = () => {
    switch (page) {
      case 'insights': return <InsightsPage />;
      case 'dashboard': return <DashboardPage onNavigate={(p) => { if (p === 'settings') setSettingsOpen(true); else navigate(p as PageID); }} />;
      case 'dictation': return <DictationPage />;
      case 'history': return <HistoryPage />;
      case 'calendar': return <CalendarPage />;
      case 'dictionary': return <DictionaryPage />;
      case 'chat': return <ChatPage />;
      case 'knowledgeGraph': return <KnowledgeGraphPage />;
      case 'guide': return <GroqGuidePage onOpenSettings={() => setSettingsOpen(true)} />;
      case 'analysis': return <AnalysisPage />;
      case 'meditation': return <MeditationPage />;
    }
  };

  return (
    <div className="relative h-screen flex flex-col bg-paper dark:bg-surface-950">
      <TitleBar />
      {page !== 'meditation' && <MeditationMiniPlayer />}
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          current={page}
          onNavigate={navigate}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        <main className="flex-1 flex flex-col overflow-hidden bg-paper dark:bg-surface-900">
          {renderPage()}
        </main>
      </div>

      {/* Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          onOpenGuide={() => {
            setSettingsOpen(false);
            setPage('guide');
          }}
        />
      )}

      <UpdateNotification />
    </div>
  );
}
