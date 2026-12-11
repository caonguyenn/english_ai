import { ArrowRight, Check, Lock } from 'lucide-react';
import { Progress } from '../ui/Progress';
import type { ModuleWithProgress } from '../../types';

export type ModuleState = 'done' | 'current' | 'open' | 'locked';

interface Props {
  module: ModuleWithProgress;
  state: ModuleState;
  isLast: boolean;
  onOpen: () => void;
}

const NODE = 34;

/** One step of the learning path: rail node + connector + row. */
export function ModuleProgress({ module, state, isLast, onOpen }: Props) {
  const locked = state === 'locked';
  const current = state === 'current';
  const pct = module.xp_threshold > 0 ? Math.min((module.xp_earned / module.xp_threshold) * 100, 100) : 0;

  const node = {
    done: { bg: 'var(--mint)', fg: 'var(--navy)', border: 'var(--mint)', content: <Check size={16} strokeWidth={3} /> },
    current: { bg: 'var(--yellow)', fg: 'var(--navy)', border: 'var(--yellow)', content: module.order_index },
    open: { bg: 'var(--bg-surface)', fg: 'var(--text-primary)', border: 'var(--border-default)', content: module.order_index },
    locked: { bg: 'var(--bg-elevated)', fg: 'var(--text-muted)', border: 'var(--bg-elevated)', content: <Lock size={14} strokeWidth={2} /> },
  }[state];

  const status = state === 'done' ? 'Completed' : current ? 'In progress' : locked ? 'Locked' : 'Available';

  return (
    <li data-animate style={{ display: 'grid', gridTemplateColumns: `${NODE}px minmax(0, 1fr)`, columnGap: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span aria-hidden style={{
          width: NODE, height: NODE, borderRadius: '50%', flexShrink: 0, marginTop: 14,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: node.bg, color: node.fg, border: `2px solid ${node.border}`,
          fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 600,
        }}>
          {node.content}
        </span>
        {!isLast && (
          <span aria-hidden style={{
            flex: 1, width: 0, minHeight: 12,
            borderLeft: `2px ${state === 'done' ? 'solid var(--mint)' : 'dashed var(--border-default)'}`,
          }} />
        )}
      </div>

      <div style={{ paddingBottom: isLast ? 0 : 8 }}>
        <button
          className="row"
          onClick={locked ? undefined : onOpen}
          disabled={locked}
          style={{
            padding: '12px 16px', alignItems: 'center', cursor: locked ? 'default' : 'pointer',
            ...(current ? { background: 'var(--tint-yellow)', border: '1px solid var(--yellow)' } : {}),
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', marginBottom: 2 }}>
              IELTS {module.band_min}–{module.band_max} · {status}
            </div>
            <div style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: locked ? 'var(--text-muted)' : 'var(--text-primary)' }}>
              {module.title}
            </div>
            {current && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, maxWidth: 360 }}>
                <Progress value={pct} label={`${module.title} XP`} className="grow" />
                <span className="num" style={{ fontSize: 12 }}>{Math.round(pct)}%</span>
              </div>
            )}
          </div>
          {!locked && !current && (
            <span className="meta" style={{ display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', fontWeight: 500 }}>
              {state === 'done' ? 'Review' : 'Open'} <ArrowRight size={14} />
            </span>
          )}
          {current && <ArrowRight size={16} style={{ color: 'var(--text-primary)', flexShrink: 0 }} />}
        </button>
      </div>
    </li>
  );
}
