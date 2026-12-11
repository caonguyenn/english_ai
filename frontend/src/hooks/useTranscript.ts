import { useCallback, useState } from 'react';
import type { Message, MessageRole } from '../types';

export function useTranscript() {
  const [messages, setMessages] = useState<Message[]>([]);

  /** Create the bubble `id` or replace its content. `done` clears the streaming flag. */
  const upsertMessage = useCallback((id: string, role: MessageRole, content: string, done: boolean) => {
    setMessages((prev) => {
      const i = prev.findIndex((m) => m.id === id);
      if (i === -1) return [...prev, { id, role, content, isStreaming: !done, timestamp: Date.now() }];
      const next = prev.slice();
      next[i] = { ...prev[i], content, isStreaming: !done };
      return next;
    });
  }, []);

  const clearTranscript = useCallback(() => setMessages([]), []);

  return { messages, upsertMessage, clearTranscript };
}
