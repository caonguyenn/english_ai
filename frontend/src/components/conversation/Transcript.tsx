import { useEffect, useRef, type ReactNode } from 'react';
import { Mascot } from '../mascot/Mascot';
import type { Message } from '../../types';

interface Props {
  messages: Message[];
  /** Shown before the first message. */
  empty: ReactNode;
}

/** Live, audio-synced transcript (text arrives via useTranscriptSync). Coach left with avatar, student right. */
export function Transcript({ messages, empty }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [messages]);

  return (
    <div ref={ref} aria-live="polite" aria-label="Conversation transcript" style={{ flex: 1, overflowY: 'auto', padding: '24px clamp(16px, 4vw, 40px)', scrollBehavior: 'smooth' }}>
      {messages.length === 0 ? empty : messages.map((m, i) => {
        const isAI = m.role === 'ASSISTANT';
        const showAvatar = isAI && messages[i - 1]?.role !== 'ASSISTANT';
        return (
          <div key={m.id} className="msg-in" style={{ display: 'flex', justifyContent: isAI ? 'flex-start' : 'flex-end', gap: 10, marginBottom: 14, alignItems: 'flex-end' }}>
            {isAI && (
              <div style={{ width: 44, flexShrink: 0 }}>
                {showAvatar && <Mascot expression={m.isStreaming ? 'speaking' : 'happy'} size={44} animate={!!m.isStreaming} />}
              </div>
            )}
            <div style={{
              maxWidth: 'min(68%, 560px)', padding: '12px 16px', fontSize: 'var(--text-base)', lineHeight: 1.55,
              background: isAI ? 'var(--bg-surface)' : 'var(--accent)',
              color: isAI ? 'var(--text-primary)' : 'var(--on-accent)',
              border: isAI ? 'var(--hairline)' : 'none',
              borderRadius: isAI ? '18px 18px 18px 6px' : '18px 18px 6px 18px',
            }}>
              {m.content}
              {m.isStreaming && <span className="blink" aria-hidden style={{ marginLeft: 2 }}>▍</span>}
              <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4, textAlign: isAI ? 'left' : 'right' }}>
                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
