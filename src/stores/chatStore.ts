import { create } from 'zustand';
import type { ChatMessage } from '../types/config';

export interface ChatSession { id: string; title: string; titleManual?: boolean; messages: ChatMessage[]; updatedAt: number }
interface ChatState { sessions: ChatSession[]; activeId: string; initialized: boolean; initialize: () => void; createSession: () => void; selectSession: (id: string) => void; renameSession: (id: string, title: string) => void; appendMessage: (message: ChatMessage) => void; setMessages: (messages: ChatMessage[]) => void; clearSessions: () => void }
const STORAGE_KEY = 'rivertide-chat-sessions-v1';
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function persist(sessions: ChatSession[]) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions)); } catch { /* storage is optional */ } }
function titleFromPrompt(messages: ChatMessage[]) {
  const prompt = messages.find((message) => message.role === 'user')?.content || '';
  const firstSentence = prompt.replace(/\s+/g, ' ').trim().split(/[.!?\n]/)[0];
  const words = firstSentence.split(' ').slice(0, 7).join(' ').trim();
  return words.length > 38 ? `${words.slice(0, 37).trimEnd()}…` : words || 'New chat';
}
export const useChatStore = create<ChatState>((set, get) => ({
  sessions: [], activeId: '', initialized: false,
  initialize: () => {
    if (get().initialized) return;
    let sessions: ChatSession[] = [];
    try { const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); if (Array.isArray(saved)) sessions = saved.filter((item) => item && typeof item.id === 'string' && Array.isArray(item.messages)); } catch { /* start fresh */ }
    const session: ChatSession = { id: id(), title: 'New chat', messages: [], updatedAt: Date.now() };
    sessions = [session, ...sessions]; persist(sessions);
    set({ sessions, activeId: session.id, initialized: true });
  },
  createSession: () => { const session = { id: id(), title: 'New chat', messages: [], updatedAt: Date.now() }; const sessions = [session, ...get().sessions]; persist(sessions); set({ sessions, activeId: session.id }); },
  selectSession: (activeId) => set({ activeId }),
  renameSession: (sessionId, title) => { const cleanTitle = title.trim(); if (!cleanTitle) return; const next = get().sessions.map((session) => session.id === sessionId ? { ...session, title: cleanTitle, titleManual: true, updatedAt: Date.now() } : session); persist(next); set({ sessions: next }); },
  appendMessage: (message) => { const { sessions, activeId } = get(); const next = sessions.map((session) => { if (session.id !== activeId) return session; const messages = [...session.messages, message]; return { ...session, messages, title: session.titleManual ? session.title : titleFromPrompt(messages), updatedAt: Date.now() }; }); persist(next); set({ sessions: next }); },
  setMessages: (messages) => { const { sessions, activeId } = get(); const next = sessions.map((session) => session.id === activeId ? { ...session, messages, title: session.titleManual ? session.title : titleFromPrompt(messages), updatedAt: Date.now() } : session); persist(next); set({ sessions: next }); },
  clearSessions: () => { const session = { id: id(), title: 'New chat', messages: [], updatedAt: Date.now() }; persist([session]); set({ sessions: [session], activeId: session.id, initialized: true }); },
}));
