import { Lightbulb } from 'lucide-react';
import { liveFeedback, type FeedbackTone } from '../../utils/live-feedback';
import type { Message } from '../../types';

const TONE_COLOR: Record<FeedbackTone, string> = {
  good: 'var(--status-success)', tip: 'var(--status-warning)', neutral: 'var(--text-secondary)',
};

interface Props {
  messages: Message[];
  targetWords: string[];
}

/** Side panel: live estimates from the student's transcript + target words + one key takeaway. */
export function LiveFeedback({ messages, targetWords }: Props) {
  const userTexts = messages.filter((m) => m.role === 'USER').map((m) => m.content);
  const fb = liveFeedback(userTexts, targetWords);

  return (
    <aside aria-label="Live feedback" style={{ width: 300, flexShrink: 0, borderLeft: 'var(--hairline)', padding: 24, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 className="section-title" style={{ marginBottom: 4 }}>Live feedback</h2>
        <p className="meta" style={{ fontSize: 'var(--text-xs)' }}>{fb.turns} turn{fb.turns === 1 ? '' : 's'} · {fb.words} words spoken</p>
      </div>
      <ul className="row-list">
        {fb.rows.map((r) => (
          <li key={r.skill} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', fontSize: 'var(--text-sm)' }}>
            <span>{r.skill}</span>
            <span style={{ color: TONE_COLOR[r.tone], fontWeight: 600 }}>{r.status}</span>
          </li>
        ))}
      </ul>

      {targetWords.length > 0 && (
        <div>
          <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 8 }}>Words to try</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {targetWords.map((w) => {
              const used = fb.used.has(w);
              return <span key={w} className={`badge${used ? ' badge-mint' : ''}`}>{used ? '✓ ' : ''}{w}</span>;
            })}
          </div>
        </div>
      )}

      <div style={{ border: '1px solid var(--yellow)', borderRadius: 'var(--radius-md)', padding: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--yellow)', marginBottom: 6 }}>
          <Lightbulb size={16} /> Key takeaway
        </div>
        <p className="meta" style={{ lineHeight: 1.5 }}>{fb.takeaway}</p>
      </div>
      <p className="meta" style={{ fontSize: 11, marginTop: 'auto' }}>Grammar and band scores arrive in your summary after the session.</p>
    </aside>
  );
}
