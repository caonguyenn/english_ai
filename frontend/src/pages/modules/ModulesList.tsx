import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { gsap } from 'gsap';
import { ArrowRight, Lock, Check } from 'lucide-react';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import AppShell from '../../components/layout/AppShell';
import type { ModuleWithProgress } from '../../types';

type ModuleState = 'done' | 'current' | 'open' | 'locked';

export default function ModulesList() {
  const navigate = useNavigate();
  const profile = useAuthStore((s) => s.profile);
  const containerRef = useRef<HTMLDivElement>(null);

  const { data: modules, isLoading } = useQuery<ModuleWithProgress[]>({
    queryKey: ['modules'],
    queryFn: async () => (await api.get<ModuleWithProgress[]>('/modules')).data,
    enabled: !!profile,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('[data-animate]', { duration: 0.3, opacity: 0, y: 12, ease: 'expo.out', stagger: 0.06 });
    }, containerRef);
    return () => ctx.revert();
  }, [modules]);

  const sorted = [...(modules ?? [])].sort((a, b) => a.order_index - b.order_index);
  const currentOrder = sorted.find((m) => m.id === profile?.current_module_id)?.order_index ?? 0;
  const stateOf = (m: ModuleWithProgress): ModuleState =>
    m.id === profile?.current_module_id ? 'current'
      : currentOrder > 0 && m.order_index < currentOrder ? 'done'
        : currentOrder > 0 && m.order_index > currentOrder ? 'locked'
          : 'open';
  const doneCount = sorted.filter((m) => stateOf(m) === 'done').length;

  return (
    <AppShell pageTitle="My Modules">
      <div ref={containerRef} style={{ maxWidth: 820 }}>
        <header data-animate style={{ marginBottom: 40 }}>
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            {sorted.length > 0 ? `${doneCount} of ${sorted.length} modules complete` : 'Your learning path'}
          </div>
          <h1 className="display-lg" style={{ marginBottom: 8 }}>Learning Path</h1>
          <p className="lead">Each module is a step up the IELTS band scale. Level up by showing what you can do in conversation.</p>
        </header>

        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 88 }} />)}
          </div>
        ) : (
          <ol style={{ listStyle: 'none' }}>
            {sorted.map((m, i) => (
              <PathStep
                key={m.id}
                module={m}
                state={stateOf(m)}
                isLast={i === sorted.length - 1}
                onOpen={() => navigate(`/modules/${m.id}`)}
              />
            ))}
          </ol>
        )}
      </div>
    </AppShell>
  );
}

interface StepProps {
  module: ModuleWithProgress;
  state: ModuleState;
  isLast: boolean;
  onOpen: () => void;
}

const NODE = 32;

function PathStep({ module, state, isLast, onOpen }: StepProps) {
  const locked = state === 'locked';
  const current = state === 'current';
  const pct = module.xp_threshold > 0 ? Math.min((module.xp_earned / module.xp_threshold) * 100, 100) : 0;

  const node = {
    done: { bg: 'var(--bg-elevated)', fg: 'var(--status-success)', border: 'var(--border-default)', content: <Check size={16} strokeWidth={2} /> },
    current: { bg: 'var(--accent-gold)', fg: 'var(--text-inverse)', border: 'var(--accent-gold)', content: module.order_index },
    open: { bg: 'var(--bg-elevated)', fg: 'var(--text-primary)', border: 'var(--border-default)', content: module.order_index },
    locked: { bg: 'var(--bg-base)', fg: 'var(--text-muted)', border: 'var(--border-subtle)', content: <Lock size={14} strokeWidth={1.75} /> },
  }[state];

  return (
    <li data-animate style={{ display: 'grid', gridTemplateColumns: `${NODE}px minmax(0, 1fr)`, columnGap: 20 }}>
      {/* Rail: node + connector. Connector is solid up to the current module, dashed after. */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span aria-hidden style={{
          width: NODE, height: NODE, borderRadius: '50%', flexShrink: 0, marginTop: current ? 28 : 18,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: node.bg, color: node.fg, border: `1px solid ${node.border}`,
          fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 500,
        }}>
          {node.content}
        </span>
        {!isLast && (
          <span aria-hidden style={{
            flex: 1, width: 0, minHeight: 16,
            borderLeft: `1px ${state === 'done' || current ? 'solid' : 'dashed'} ${state === 'done' ? 'var(--border-strong)' : 'var(--border-default)'}`,
          }} />
        )}
      </div>

      <div style={{ paddingBottom: isLast ? 0 : 12 }}>
        {current ? (
          <button className="tile panel-current" onClick={onOpen} style={{ padding: 28, gap: 0, background: 'var(--bg-surface)' }}>
            <div className="eyebrow eyebrow-gold" style={{ marginBottom: 10 }}>
              In progress · IELTS {module.band_min}–{module.band_max}
            </div>
            <h2 className="display-md" style={{ marginBottom: 8 }}>{module.title}</h2>
            {module.description && <p className="body" style={{ marginBottom: 20 }}>{module.description}</p>}
            <div className="meta" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, width: '100%' }}>
              <span><span className="num" style={{ color: 'var(--text-primary)' }}>{module.xp_earned}</span> / {module.xp_threshold} XP</span>
              <span className="num">{Math.round(pct)}%</span>
            </div>
            <div className="progress" style={{ width: '100%', marginBottom: 20 }}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>Continue <ArrowRight size={16} strokeWidth={1.5} /></span>
          </button>
        ) : (
          <button
            className="row"
            onClick={locked ? undefined : onOpen}
            disabled={locked}
            aria-disabled={locked}
            style={{ padding: '16px 12px', borderRadius: 'var(--radius-md)', cursor: locked ? 'default' : 'pointer', alignItems: 'flex-start' }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="eyebrow" style={{ marginBottom: 4, color: locked ? 'var(--text-muted)' : undefined }}>
                IELTS {module.band_min}–{module.band_max}
                {state === 'done' && ' · Completed'}
              </div>
              <div className="display-sm" style={{ color: locked ? 'var(--text-muted)' : 'var(--text-primary)', marginBottom: 4 }}>
                {module.title}
              </div>
              <div className="meta" style={{ color: locked ? 'var(--text-muted)' : undefined }}>
                {locked ? 'Unlocks when you level up from the module before it.' : module.description}
              </div>
            </div>
            {!locked && (
              <span className="meta" style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', marginTop: 20 }}>
                {state === 'done' ? 'Review' : 'Open'} <ArrowRight size={14} strokeWidth={1.5} />
              </span>
            )}
          </button>
        )}
      </div>
    </li>
  );
}
