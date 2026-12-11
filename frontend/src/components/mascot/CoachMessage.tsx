import type { ReactNode } from 'react';
import { Mascot, type MascotExpression } from './Mascot';

interface Props {
  expression?: MascotExpression;
  title?: string;
  children: ReactNode;
  /** Optional action rendered under the message (e.g. a Button). */
  action?: ReactNode;
  mascotSize?: number;
}

/** The coach "speaking": mascot + speech bubble. Use where the coach addresses the student. */
export function CoachMessage({ expression = 'happy', title, children, action, mascotSize = 72 }: Props) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
      <Mascot expression={expression} size={mascotSize} />
      <div style={{
        position: 'relative', flex: 1, minWidth: 0,
        background: 'var(--bg-surface)', border: 'var(--hairline)', boxShadow: 'var(--shadow-soft)',
        borderRadius: 'var(--radius-lg) var(--radius-lg) var(--radius-lg) 6px', padding: '14px 16px',
      }}>
        {title && <div style={{ fontWeight: 600, fontSize: 'var(--text-base)', color: 'var(--text-primary)', marginBottom: 4 }}>{title}</div>}
        <div className="meta" style={{ lineHeight: 1.55 }}>{children}</div>
        {action && <div style={{ marginTop: 12 }}>{action}</div>}
      </div>
    </div>
  );
}
