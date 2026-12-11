import { BookOpen, Compass, FileText, MessageCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { SessionResponse } from '../../types';
import { Card } from '../ui/Card';

const TYPES: Record<string, { label: string; icon: LucideIcon }> = {
  class: { label: 'Class session', icon: BookOpen },
  playground: { label: 'Free talk', icon: MessageCircle },
  mock_test: { label: 'IELTS mock test', icon: FileText },
  placement: { label: 'Placement', icon: Compass },
};

function minutes(s: SessionResponse): number | null {
  if (!s.ended_at) return null;
  return Math.max(1, Math.round((new Date(s.ended_at).getTime() - new Date(s.started_at).getTime()) / 60000));
}

interface Props {
  history: SessionResponse[] | undefined;
  isLoading: boolean;
}

export function RecentActivityList({ history, isLoading }: Props) {
  const rows = (history ?? []).slice(0, 5);

  return (
    <Card as="section" style={{ padding: 24 }}>
      <div className="section-head"><h3 className="section-title">Recent activity</h3></div>
      {isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 40 }} />)}
        </div>
      ) : rows.length === 0 ? (
        <p className="meta">No sessions yet — your first conversation will show up here.</p>
      ) : (
        <ul className="row-list">
          {rows.map((s) => {
            const t = TYPES[s.session_type] ?? TYPES.class;
            const Icon = t.icon;
            const mins = minutes(s);
            return (
              <li key={s.id} className="row">
                <span className="icon-tile" style={{ width: 32, height: 32 }}><Icon size={16} strokeWidth={1.5} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-primary)' }}>{t.label}</div>
                  <div className="meta" style={{ fontSize: 'var(--text-xs)' }}>
                    {new Date(s.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    {mins !== null && ` · ${mins} min`}
                  </div>
                </div>
                {s.xp_awarded !== null && s.xp_awarded > 0 && (
                  <span className="badge badge-yellow num">+{s.xp_awarded} XP</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
