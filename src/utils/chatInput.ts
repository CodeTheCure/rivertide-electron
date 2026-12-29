export interface ChatKeyEventLike {
  key: string;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/** Returns true only when Enter should submit a chat message (never Shift+Enter or IME composition). */
export function shouldSubmitChatOnKey(e: ChatKeyEventLike): boolean {
  if (e.key !== 'Enter') return false;
  if (e.shiftKey) return false;
  if (e.isComposing || e.keyCode === 229) return false;
  return true;
}
