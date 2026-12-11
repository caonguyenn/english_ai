import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Compass } from 'lucide-react';
import { api } from '../../services/api';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Progress } from '../ui/Progress';
import type { ClassResponse, ModuleWithProgress } from '../../types';
import { BookStack } from '../illustrations/Illustrations';

interface Props {
  module: ModuleWithProgress | undefined;
  totalModules: number;
  isLoading: boolean;
}

/** LearningCard — the dashboard's focal point: the module in progress and the next class. */
export function ContinueLearningHero({ module, totalModules, isLoading }: Props) {
  const navigate = useNavigate();

  // Same key as ModulePage, so the class list is shared from cache.
  const { data: classes } = useQuery<ClassResponse[]>({
    queryKey: ['classes', module?.id],
    queryFn: async () => (await api.get<ClassResponse[]>(`/modules/${module!.id}/classes`)).data,
    enabled: !!module,
  });

  if (isLoading) return <div className="skeleton" style={{ height: 240, borderRadius: 'var(--radius-lg)' }} />;

  if (!module) {
    return (
      <Card tone="brand" style={{ padding: 28, display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="icon-tile" style={{ background: 'var(--yellow)', color: 'var(--navy)' }}><Compass size={20} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div className="display-sm" style={{ marginBottom: 4 }}>Find your starting point</div>
          <p className="meta">A short spoken placement sets your level.</p>
        </div>
        <Button variant="yellow" onClick={() => navigate('/placement')}>Start placement <ArrowRight size={16} /></Button>
      </Card>
    );
  }

  const pct = module.xp_threshold > 0 ? Math.min((module.xp_earned / module.xp_threshold) * 100, 100) : 0;
  const sorted = [...(classes ?? [])].sort((a, b) => a.order_index - b.order_index);
  const done = sorted.filter((c) => c.completed).length;
  const next = sorted.find((c) => !c.completed);

  return (
    <Card tone="brand" as="section" style={{ padding: 28, display: 'flex', flexDirection: 'column', gap: 18, height: '100%', position: 'relative', overflow: 'hidden' }}>
      <div className="hide-mobile" style={{ position: 'absolute', right: 20, top: 24 }}><BookStack size={130} /></div>
      <div><Badge tone="yellow">Continue learning</Badge></div>
      <div>
        <h2 className="display-md" style={{ marginBottom: 6, maxWidth: 'calc(100% - 150px)' }}>{module.title}</h2>
        <p className="meta">
          IELTS {module.band_min}–{module.band_max} · Module {module.order_index} of {totalModules}
          {sorted.length > 0 && ` · ${done} of ${sorted.length} classes done`}
        </p>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, maxWidth: 440 }}>
        <Progress value={pct} label="Module XP" color="var(--yellow)" className="grow" />
        <span className="num" style={{ fontSize: 13, color: '#fff' }}>{Math.round(pct)}%</span>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 'auto' }}>
        <Button variant="yellow" onClick={() => navigate(`/modules/${module.id}`)}>
          Continue learning <ArrowRight size={16} />
        </Button>
        {next && (
          <button
            className="btn btn-sm"
            style={{ background: 'rgba(255,255,255,.14)', color: '#fff' }}
            onClick={() => navigate(`/class/${next.id}`)}
          >
            Up next: {next.title} <ArrowRight size={14} />
          </button>
        )}
      </div>
    </Card>
  );
}
