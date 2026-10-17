import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { MorphOrb } from '../components/ui/MorphOrb';
import { friendlyErrorMessage } from '../utils/friendlyError';
import type { ChatMessage } from '../types/config';
import { useChatStore } from '../stores/chatStore';
import ctcLogo from '../assets/codethecure-logo.png';
import { useConfigStore } from '../stores/configStore';
import { LLM_PROVIDER_MAP } from '../types/config';

function speechChunks(text: string) {
  const chunks: string[] = [];
  let rest = text.replace(/\s+/g, ' ').trim();
  while (rest.length > 200) {
    let cut = rest.lastIndexOf(' ', 200);
    if (cut < 100) cut = 200;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function recordedAudioToWav(blob: Blob): Promise<ArrayBuffer> {
  const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
  const context: AudioContext = new AudioContextCtor();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const channels = Math.min(decoded.numberOfChannels, 1);
    const samples = decoded.length * channels;
    const buffer = new ArrayBuffer(44 + samples * 2);
    const view = new DataView(buffer);
    const write = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
    write(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); write(8, 'WAVE');
    write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, channels, true); view.setUint32(24, decoded.sampleRate, true);
    view.setUint32(28, decoded.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, samples * 2, true);
    const pcm = decoded.getChannelData(0);
    for (let i = 0; i < decoded.length; i++) {
      const sample = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return buffer;
  } finally {
    await context.close();
  }
}

export function ChatPage({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const { t } = useTranslation();
  const orbStrings = useMemo(() => ({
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
  }), [t]);
  const [chatMode, setChatMode] = useState(false);
  const [draft, setDraft] = useState('');
  const [recording, setRecording] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [voicePhase, setVoicePhase] = useState<'idle' | 'listening' | 'processing' | 'speaking'>('idle');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [showAgentNote, setShowAgentNote] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showWhisperDialog, setShowWhisperDialog] = useState(false);
  const [downloadingWhisper, setDownloadingWhisper] = useState(false);
  const [whisperProgress, setWhisperProgress] = useState(0);
  const [whisperError, setWhisperError] = useState('');
  const mediaRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const speakResponseRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [history, setHistory] = useState<ChatMessage[]>([]);
  const sessions = useChatStore((s) => s.sessions);
  const activeId = useChatStore((s) => s.activeId);
  const initializeChats = useChatStore((s) => s.initialize);
  const createChat = useChatStore((s) => s.createSession);
  const selectChat = useChatStore((s) => s.selectSession);
  const renameChat = useChatStore((s) => s.renameSession);
  const setStoredMessages = useChatStore((s) => s.setMessages);
  const llmConfig = useConfigStore((s) => s.config);
  const [ttsErrors, setTtsErrors] = useState<Record<string, string>>({});
  const [ttsActiveMessageId, setTtsActiveMessageId] = useState<string | null>(null);
  const [ttsPaused, setTtsPaused] = useState(false);
  const ttsPausedRef = useRef(false);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const currentAudioUrlRef = useRef<string | null>(null);
  const speechRunRef = useRef(0);
  const groqKeyMissing = !(llmConfig.llmProviders?.groq?.apiKey || llmConfig.groqApiKey || '').trim();
  const activeProviderId = llmConfig.activeLlmProvider || 'groq';
  const activeProviderName = activeProviderId === 'groq' ? 'GROQ' : activeProviderId === 'gemini' ? 'Gemini' : activeProviderId === 'anthropic' ? 'Claude' : (LLM_PROVIDER_MAP[activeProviderId]?.name || activeProviderId || 'AI');
  const activeChat = sessions.find((session) => session.id === activeId);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [chatTitleDraft, setChatTitleDraft] = useState('');
  const chatMenuRef = useRef<HTMLDivElement>(null);
  // The orb reads this through a ref so its animation loop never re-runs on
  // a history append — only the final string matters to it.
  const historyRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    initializeChats();
  }, []);

  useEffect(() => {
    if (!chatMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!chatMenuRef.current?.contains(event.target as Node)) setChatMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [chatMenuOpen]);

  useEffect(() => {
    const messages = activeChat?.messages ?? [];
    setHistory(messages);
    historyRef.current = messages;
    setChatMode(messages.some((message) => message.role === 'assistant'));
  }, [activeId, activeChat?.messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [history, submitting, chatMode]);

  const speak = useCallback(async (text: string, messageId?: string) => {
    const api = window.electronAPI;
    if (!api?.synthesizeGroqSpeech || !text.trim()) return;
    const run = ++speechRunRef.current;
    currentAudioRef.current?.pause();
    currentAudioRef.current = null;
    if (currentAudioUrlRef.current) URL.revokeObjectURL(currentAudioUrlRef.current);
    currentAudioUrlRef.current = null;
    ttsPausedRef.current = false;
    setTtsPaused(false);
    setTtsActiveMessageId(messageId || '__voice__');
    if (messageId) setTtsErrors((current) => ({ ...current, [messageId]: '' }));
    setVoicePhase('speaking');
    try {
      const generatedParts = await Promise.all(speechChunks(text).map((chunk) => api.synthesizeGroqSpeech(chunk)));
      for (const result of generatedParts) {
        if (run !== speechRunRef.current) return;
        if (!result.success || !result.audio) throw new Error(result.error || 'Groq could not create speech audio.');
        const url = URL.createObjectURL(new Blob([result.audio], { type: 'audio/wav' }));
        currentAudioUrlRef.current = url;
        const audio = new Audio(url);
        currentAudioRef.current = audio;
        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onpause = () => { if (run !== speechRunRef.current) resolve(); };
          audio.onerror = () => reject(new Error('Could not play the generated speech audio.'));
          if (!ttsPausedRef.current) audio.play().catch(reject);
        });
        URL.revokeObjectURL(url);
        currentAudioUrlRef.current = null;
      }
      if (run === speechRunRef.current) { setVoicePhase('idle'); setTtsActiveMessageId(null); }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Text-to-speech failed.';
      if (messageId) setTtsErrors((current) => ({ ...current, [messageId]: message }));
      if (run === speechRunRef.current) {
        setVoicePhase('idle');
        currentAudioRef.current?.pause();
        currentAudioRef.current = null;
        if (currentAudioUrlRef.current) URL.revokeObjectURL(currentAudioUrlRef.current);
        currentAudioUrlRef.current = null;
        setTtsActiveMessageId(null);
      }
    }
  }, []);

  const toggleResponseSpeech = (text: string, messageId: string) => {
    if (ttsActiveMessageId !== messageId) {
      void speak(text, messageId);
      return;
    }
    const nextPaused = !ttsPausedRef.current;
    ttsPausedRef.current = nextPaused;
    setTtsPaused(nextPaused);
    if (nextPaused) currentAudioRef.current?.pause();
    else currentAudioRef.current?.play().catch(() => setTtsErrors((current) => ({ ...current, [messageId]: 'Could not resume speech playback.' })));
  };

  const handleSubmit = useCallback(async (text: string): Promise<string> => {
    const api = window.electronAPI;
    if (!api?.sendChatMessage) return t('chat.orb.offline');
    setSubmitting(true);
    const requestStartedAt = Date.now();
    const finishReply = (answer: string) => {
      setSubmitting(false);
      setVoiceStatus('');
      if (speakResponseRef.current) {
        speakResponseRef.current = false;
        speak(answer);
      }
      return answer;
    };

    const userMsg: ChatMessage = { id: newId(), role: 'user', content: text, timestamp: Date.now() };
    const prior = historyRef.current;
    const withUser = [...prior, userMsg];
    setHistory(withUser);
    historyRef.current = withUser;

    let res: { success: boolean; response?: string; error?: string };
    try {
      res = await api.sendChatMessage(
        text,
        prior.map(({ role, content }) => ({ role, content })),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const { title, detail } = friendlyErrorMessage(message, t);
      const errorText = `${title}${detail ? ` — ${detail}` : ''}`;
      const assistantMsg: ChatMessage = { id: newId(), role: 'assistant', content: errorText, timestamp: Date.now(), provider: activeProviderName, elapsedMs: Date.now() - requestStartedAt };
      const next = [...withUser, assistantMsg];
      setHistory(next);
      historyRef.current = next;
      setStoredMessages(next);
      return finishReply(errorText);
    }

    if (!res.success || !res.response) {
      const { title, detail } = friendlyErrorMessage(res.error || '', t);
      const errorText = `${title}${detail ? ` — ${detail}` : ''}`;
      const assistantMsg: ChatMessage = { id: newId(), role: 'assistant', content: errorText, timestamp: Date.now(), provider: activeProviderName, elapsedMs: Date.now() - requestStartedAt };
      const next = [...withUser, assistantMsg];
      setHistory(next);
      historyRef.current = next;
      setStoredMessages(next);
      return finishReply(errorText);
    }

    const assistantMsg: ChatMessage = { id: newId(), role: 'assistant', content: res.response, timestamp: Date.now(), provider: activeProviderName, elapsedMs: Date.now() - requestStartedAt };
    const next = [...withUser, assistantMsg];
    setHistory(next);
    historyRef.current = next;
    setStoredMessages(next);
    return finishReply(res.response);
  }, [speak, t, setStoredMessages, activeProviderName]);

  const submitStandardMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    await sendDraft();
  };

  const sendDraft = async () => {
    const text = draft.trim();
    if (!text || submitting) return;
    setDraft('');
    await handleSubmit(text);
  };

  const toggleVoice = useCallback(async () => {
    if (recording) {
      mediaRef.current?.stop();
      setRecording(false);
      setVoiceStatus('Transcribing…');
      setVoicePhase('processing');
      return;
    }
    try {
      if (!window.electronAPI?.transcribe) throw new Error('Voice input requires the Rivertide desktop app.');
      if (!(await window.electronAPI.whisperIsDownloaded())) {
        setShowWhisperDialog(true);
        setWhisperError('');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      mediaRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => setVoiceStatus('Microphone recording failed. Please try again.');
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        try {
          const audio = await recordedAudioToWav(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
          const result = await window.electronAPI!.transcribe(audio);
          if (!result.success || !result.text?.trim()) throw new Error(result.error || 'No speech detected.');
          setVoiceStatus('Sending transcript…');
          speakResponseRef.current = true;
          setVoicePhase('processing');
          await handleSubmit(result.text.trim());
          setChatMode(true);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Could not process speech.';
          if (message.toLowerCase().includes('model not downloaded')) {
            setShowWhisperDialog(true);
            setVoiceStatus('');
          } else setVoiceStatus(message);
        }
      };
      recorder.start();
      setRecording(true);
      setVoicePhase('listening');
      setVoiceStatus('Listening… Tap to finish.');
    } catch (error) {
      setVoiceStatus(error instanceof Error ? error.message : 'Microphone access was denied.');
    }
  }, [handleSubmit, recording]);

  useEffect(() => {
    return window.electronAPI?.onWhisperDownloadProgress((percent) => setWhisperProgress(percent));
  }, []);

  const downloadWhisper = async () => {
    const api = window.electronAPI;
    if (!api || downloadingWhisper) return;
    setDownloadingWhisper(true);
    setWhisperProgress(0);
    setWhisperError('');
    try {
      const result = await api.whisperStartDownload();
      if (!result.success) throw new Error(result.error || 'Whisper model download failed.');
      setShowWhisperDialog(false);
      setVoiceStatus('Whisper is ready. Tap “Speak to Rivertide” to start.');
    } catch (error) {
      setWhisperError(error instanceof Error ? error.message : 'Whisper model download failed.');
    } finally {
      setDownloadingWhisper(false);
    }
  };

  useEffect(() => () => {
    if (mediaRef.current?.state === 'recording') mediaRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    speechRunRef.current += 1;
    currentAudioRef.current?.pause();
    if (currentAudioUrlRef.current) URL.revokeObjectURL(currentAudioUrlRef.current);
    currentAudioUrlRef.current = null;
  }, []);

  const microphoneButton = (
    <button type="button" onClick={() => setVoiceOpen(true)} aria-label="Open voice mode" title="Voice mode"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-surface-200 bg-white text-surface-600 transition hover:border-brand-400 hover:text-brand-600 dark:border-surface-700 dark:bg-surface-850 dark:text-surface-300 dark:hover:text-brand-300">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>
      </svg>
    </button>
  );

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {showWhisperDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="whisper-dialog-title" className="w-full max-w-md rounded-2xl border border-surface-200 bg-white p-6 shadow-2xl dark:border-surface-700 dark:bg-surface-900">
            <h2 id="whisper-dialog-title" className="text-lg font-semibold text-surface-900 dark:text-surface-100">Download speech recognition?</h2>
            <p className="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">Voice chat needs Rivertide’s local Whisper model. It downloads once and stays on this device.</p>
            {downloadingWhisper && <div className="mt-4">
              <div className="mb-2 flex justify-between text-xs text-surface-500"><span>Downloading Whisper…</span><span>{Math.round(whisperProgress)}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700"><div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.max(0, Math.min(100, whisperProgress))}%` }} /></div>
            </div>}
            {whisperError && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{whisperError}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" disabled={downloadingWhisper} onClick={() => setShowWhisperDialog(false)} className="rounded-xl px-4 py-2 text-sm text-surface-600 hover:bg-surface-100 disabled:opacity-50 dark:text-surface-300 dark:hover:bg-surface-800">Not now</button>
              <button type="button" disabled={downloadingWhisper} onClick={downloadWhisper} className="rounded-xl bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50">{downloadingWhisper ? 'Downloading…' : 'Download Whisper'}</button>
            </div>
          </section>
        </div>
      )}
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-surface-200 dark:border-surface-800/60">
        <div ref={chatMenuRef} className="relative flex items-center gap-2">
          <button type="button" onClick={() => setChatMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={chatMenuOpen} className="flex items-center gap-2 text-[17px] font-semibold text-surface-900 dark:text-surface-100">
            <span>{activeChat?.title || t('chat.title')}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <button type="button" onClick={() => { createChat(); setChatMode(false); setChatMenuOpen(false); }} aria-label="New chat" title="New chat" className="grid h-7 w-7 place-items-center rounded-lg text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
          {chatMenuOpen && <div role="menu" className="absolute left-0 top-full z-30 mt-2 max-h-72 w-72 overflow-y-auto rounded-xl border border-surface-200 bg-white p-1.5 shadow-xl dark:border-surface-700 dark:bg-surface-900">
            {sessions.map((session) => <div key={session.id} className={`flex items-center gap-1 rounded-lg ${session.id === activeId ? 'bg-brand-50 dark:bg-brand-500/10' : ''}`}>
              {editingChatId === session.id ? <form className="flex min-w-0 flex-1 items-center gap-1 p-1" onSubmit={(event) => { event.preventDefault(); renameChat(session.id, chatTitleDraft); setEditingChatId(null); }}>
                <input autoFocus value={chatTitleDraft} onChange={(event) => setChatTitleDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setEditingChatId(null); }} aria-label="Chat name" className="min-w-0 flex-1 rounded-md border border-surface-200 bg-white px-2 py-1.5 text-sm text-surface-800 outline-none focus:border-surface-400 dark:border-surface-700 dark:bg-surface-850 dark:text-surface-100" />
                <button type="submit" aria-label="Save chat name" className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-brand-600 hover:bg-surface-100 dark:text-brand-300 dark:hover:bg-surface-800"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6"/></svg></button>
              </form> : <>
                <button type="button" role="menuitem" onClick={() => { selectChat(session.id); setChatMenuOpen(false); setEditingChatId(null); }} className={`min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-sm ${session.id === activeId ? 'text-brand-700 dark:text-brand-300' : 'text-surface-700 hover:bg-surface-50 dark:text-surface-200 dark:hover:bg-surface-800'}`}>{session.title}</button>
                <button type="button" onClick={() => { setEditingChatId(session.id); setChatTitleDraft(session.title); }} aria-label={`Rename ${session.title}`} title="Rename chat" className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-md text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg></button>
              </>}
            </div>)}
          </div>}
        </div>
      </div>

      {showAgentNote && (
        <div className="rt-card mx-6 mt-3 flex items-start justify-between gap-3 px-4 py-3 text-sm">
          <div className="flex min-w-0 items-start gap-3"><img src={ctcLogo} alt="" className="mt-0.5 h-6 w-6 shrink-0 object-contain"/><p className="text-surface-600 dark:text-surface-300"><span className="font-semibold text-surface-800 dark:text-surface-100">CodeTheCure AI Agents:</span> {t('chat.ctaDesc')} <a href="https://www.codethecure.app/login" target="_blank" rel="noopener noreferrer" className="ml-1 font-medium text-brand-600 underline dark:text-brand-300">{t('chat.ctaSignIn')}</a><span className="mt-1 block text-xs text-surface-400">AI responses may be inaccurate. Review important information.</span></p></div>
          <button type="button" onClick={() => setShowAgentNote(false)} aria-label="Dismiss note" className="shrink-0 rounded p-1 text-xl leading-none text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800"><span aria-hidden="true">×</span></button>
        </div>
      )}

      {/* Chat stage */}
      {chatMode ? (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
              {history.map((message) => (
                <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {message.role === 'user' ? (
                    <div className="max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap rt-chat-bubble-user">{message.content}</div>
                  ) : (
                    <div className="w-full max-w-[82%]">
                      <div className="rounded-2xl border border-surface-200 bg-white px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap text-surface-800 shadow-sm dark:border-surface-700 dark:bg-surface-850 dark:text-surface-100">{message.content}</div>
                      <div className="mt-1 px-1 text-xs font-medium text-surface-400">River Tide</div>
                      <div className="mt-2 flex items-center gap-2 px-1 text-surface-400">
                        <button type="button" onClick={() => void window.electronAPI?.writeClipboard(message.content)} aria-label="Copy response" title="Copy response" className="grid h-7 w-7 place-items-center rounded-md hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button>
                        <div className="group relative h-7 w-7">
                          <button type="button" onClick={() => toggleResponseSpeech(message.content, message.id)} aria-label="Read response aloud" title="Read aloud" className={`grid h-7 w-7 place-items-center rounded-md hover:bg-surface-100 hover:text-brand-600 dark:hover:bg-surface-800 dark:hover:text-brand-300 ${ttsActiveMessageId === message.id ? 'group-hover:opacity-0' : ''}`}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></svg></button>
                          {ttsActiveMessageId === message.id && <button type="button" onClick={() => toggleResponseSpeech(message.content, message.id)} aria-label={ttsPaused ? 'Resume speech' : 'Pause speech'} title={ttsPaused ? 'Resume speech' : 'Pause speech'} className="absolute inset-0 grid h-7 w-7 place-items-center rounded-md bg-white text-brand-600 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 dark:bg-surface-850 dark:text-brand-300">{ttsPaused ? <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z"/></svg> : <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>}</button>}
                        </div>
                        <span className="ml-auto text-[11px]">{message.elapsedMs == null ? '' : message.elapsedMs >= 60_000 ? `${Math.round(message.elapsedMs / 60_000)} min` : `${(message.elapsedMs / 1000).toFixed(1)} s`}</span>
                      </div>
                      {(ttsErrors[message.id] || groqKeyMissing) && <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                        <span>{ttsErrors[message.id] || 'No API key set in settings, please set at least one in the settings now.'}</span>
                        {groqKeyMissing && <button type="button" onClick={onOpenSettings} className="font-semibold underline underline-offset-2">Open Settings</button>}
                      </div>}
                    </div>
                  )}
                </div>
              ))}
              {submitting && <div className="flex justify-start"><div className="rounded-2xl bg-surface-100 px-4 py-3 text-sm text-surface-500 dark:bg-surface-800 dark:text-surface-400">Thinking…</div></div>}
              <div ref={messagesEndRef} />
            </div>
          </div>
          <form onSubmit={submitStandardMessage} className="shrink-0 border-t border-surface-200 px-6 py-4 dark:border-surface-800">
            <div className="mx-auto flex max-w-3xl items-end gap-3 rounded-2xl border border-surface-200 bg-white p-2 shadow-sm dark:border-surface-700 dark:bg-surface-850">
              <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendDraft(); } }} rows={1} disabled={submitting} placeholder={t('chat.orb.placeholder')} className="max-h-32 min-h-10 flex-1 resize-y bg-transparent px-3 py-2 text-sm text-surface-800 outline-none placeholder:text-surface-400 dark:text-surface-100" />
              {microphoneButton}
              <button type="submit" disabled={!draft.trim() || submitting} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white hover:bg-brand-600 disabled:opacity-40" aria-label={t('chat.orb.send')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>
            </div>
          </form>
          <p className="shrink-0 pb-2 text-center text-xs text-surface-400">AI responses may be inaccurate. Review important information.</p>
        </>
      ) : (
        <div className="flex-1 min-h-0">
          <MorphOrb onSubmit={handleSubmit} onAnswered={() => setChatMode(true)} strings={orbStrings} />
          <div className="absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3">
            {microphoneButton}
            {voiceStatus && <span role="status" className="text-xs text-surface-500">{voiceStatus}</span>}
          </div>
        </div>
      )}

      {voiceOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !recording) setVoiceOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-label="Voice chat" className="relative flex min-h-[360px] w-full max-w-sm flex-col items-center justify-center rounded-3xl border border-surface-200 bg-white/95 px-8 py-10 shadow-2xl dark:border-surface-700 dark:bg-surface-900/95">
            <button type="button" onClick={() => { if (recording) void toggleVoice(); setVoiceOpen(false); }} aria-label="Close voice mode" className="absolute right-4 top-4 rounded-full p-2 text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800">×</button>
            <button type="button" onClick={() => { if (voicePhase === 'speaking' || submitting) return; void toggleVoice(); }} disabled={submitting || voicePhase === 'speaking'} aria-label={recording ? 'Stop and send voice message' : 'Start voice message'} className={`rt-voice-sphere ${voicePhase}`}>
              <span className="rt-voice-sphere-core" />
            </button>
            <p className="mt-8 text-center text-sm font-medium text-surface-700 dark:text-surface-200">
              {voicePhase === 'listening' ? 'Listening… Tap the sphere when you’re done.' : voicePhase === 'processing' ? 'Transcribing and thinking…' : voicePhase === 'speaking' ? 'Rivertide is speaking…' : 'Tap the sphere to start speaking'}
            </p>
            {voiceStatus && <p role="status" className="mt-2 text-center text-xs text-surface-500">{voiceStatus}</p>}
          </section>
        </div>
      )}
    </div>
  );
}
