import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Compass } from 'lucide-react';
import { api } from '../../services/api';
import type { ClassResponse, ModuleWithProgress } from '../../types';

interface Props {
  module: ModuleWithProgress | undefined;
  isLoading: boolean;
}

/** The dashboard's focal point: the module in progress and the next class to take. */
export function ContinueLearningHero({ module, isLoading }: Props) {
  const navigate = useNavigate();

  // Same key as ModulePage, so the class list is shared from cache.
  const { data: classes } = useQuery<ClassResponse[]>({
    queryKey: ['classes', module?.id],
    queryFn: async () => (await api.get<ClassResponse[]>(`/modules/${module!.id}/classes`)).data,
    enabled: !!module,
  });

  if (isLoading) {
    return (
      <div className="panel" style={{ padding: 32 }}>
        <div className="skeleton" style={{ width: 140, height: 12 }} /><div style={{ height: 16 }} />
        <div className="skeleton" style={{ width: '55%', height: 32 }} /><div style={{ height: 16 }} />
        <div className="skeleton" style={{ width: '80%', height: 14 }} /><div style={{ height: 28 }} />
        <div className="skeleton" style={{ width: 180, height: 40, borderRadius: 999 }} />
      </div>
    );
  }

  if (!module) {
    return (
      <div className="panel" style={{ padding: 32, display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="icon-tile icon-tile-gold"><Compass size={20} strokeWidth={1.5} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="display-sm" style={{ marginBottom: 4 }}>Find your starting point</div>
          <p className="meta">No active module yet — a short spoken placement sets your level.</p>
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/placement')}>
          Start placement <ArrowRight size={16} strokeWidth={1.5} />
        </button>
      </div>
    );
  }

  const pct = module.xp_threshold > 0 ? Math.min((module.xp_earned / module.xp_threshold) * 100, 100) : 0;
  const sorted = [...(classes ?? [])].sort((a, b) => a.order_index - b.order_index);
  const done = sorted.filter((c) => c.completed).length;
  const next = sorted.find((c) => !c.completed);

  return (
    <section className="panel panel-current hero-continue" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', overflow: 'hidden' }}>
      <div style={{ padding: 32 }}>
        <div className="eyebrow eyebrow-gold" style={{ marginBottom: 12 }}>
          Continue learning · Module {module.order_index}
        </div>
        <h2 className="display-md" style={{ marginBottom: 10 }}>{module.title}</h2>
        <p className="body" style={{ maxWidth: 520, marginBottom: 24 }}>{module.description}</p>

        <div style={{ maxWidth: 420, marginBottom: 24 }}>
          <div className="meta" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span>
              <span className="num" style={{ color: 'var(--text-primary)' }}>{module.xp_earned}</span> / {module.xp_threshold} XP to level up
            </span>
            <span className="num">{Math.round(pct)}%</span>
          </div>
          <div className="progress"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
          {sorted.length > 0 && (
            <div className="meta" style={{ marginTop: 8 }}>{done} of {sorted.length} classes complete</div>
          )}
        </div>

        <button className="btn btn-primary" onClick={() => navigate(`/modules/${module.id}`)}>
          Continue learning <ArrowRight size={16} strokeWidth={1.5} />
        </button>
      </div>

      {next && (
        <div className="hero-next" style={{
          width: 260, padding: 32, borderLeft: 'var(--hairline)', background: 'var(--bg-base)',
          display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 20,
        }}>
          <div>
            <div className="eyebrow" style={{ marginBottom: 12 }}>Up next</div>
            <div className="display-sm" style={{ marginBottom: 8 }}>{next.title}</div>
            <div className="meta" style={{ textTransform: 'capitalize' }}>
              {next.skill_type} · <span className="num">+{next.xp_reward}</span> XP
            </div>
          </div>
          <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => navigate(`/class/${next.id}`)}>
            Start class <ArrowRight size={14} strokeWidth={1.5} />
          </button>
        </div>
      )}
      <style>{`@media (max-width: 760px) {
        .hero-continue { grid-template-columns: 1fr !important; }
        .hero-next { width: auto !important; border-left: none !important; border-top: var(--hairline); }
      }`}</style>
    </section>
  );
}
