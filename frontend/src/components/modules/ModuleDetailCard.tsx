import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { api } from '../../services/api';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Progress } from '../ui/Progress';
import { SummitMascot } from '../illustrations/Illustrations';
import type { ClassResponse, ModuleWithProgress } from '../../types';

interface Props {
  module: ModuleWithProgress;
  onContinue: () => void;
}

/** Current module: lesson progress, objectives (its classes), XP, and Continue. */
export function ModuleDetailCard({ module, onContinue }: Props) {
  // Same key as ModulePage / dashboard hero — shared cache.
  const { data: classes } = useQuery<ClassResponse[]>({
    queryKey: ['classes', module.id],
    queryFn: async () => (await api.get<ClassResponse[]>(`/modules/${module.id}/classes`)).data,
  });
  const sorted = [...(classes ?? [])].sort((a, b) => a.order_index - b.order_index);
  const done = sorted.filter((c) => c.completed).length;
  const xpPct = module.xp_threshold > 0 ? Math.min((module.xp_earned / module.xp_threshold) * 100, 100) : 0;

  return (
    <Card as="section" aria-label="Current module" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 8 }}><SummitMascot size={170} /></div>
      <div>
        <div className="eyebrow" style={{ marginBottom: 2 }}>Module {module.order_index} · IELTS {module.band_min}–{module.band_max}</div>
        <h2 className="display-sm">{module.title}</h2>
        {module.description && <p className="meta" style={{ marginTop: 6 }}>{module.description}</p>}
      </div>

      <div>
        <div className="meta" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
          <span>Lessons</span><span className="num">{done} / {sorted.length || '–'}</span>
        </div>
        <Progress value={sorted.length ? (done / sorted.length) * 100 : 0} label="Lessons completed" color="var(--mint)" />
        <div className="meta" style={{ display: 'flex', justifyContent: 'space-between', margin: '12px 0 6px' }}>
          <span>XP to level up</span><span className="num">{module.xp_earned} / {module.xp_threshold}</span>
        </div>
        <Progress value={xpPct} label="Module XP" />
      </div>

      {sorted.length > 0 && (
        <div>
          <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)', marginBottom: 8 }}>What you'll practise</div>
          <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sorted.map((c) => (
              <li key={c.id} className="meta" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', color: 'var(--text-primary)' }}>
                {c.completed
                  ? <CheckCircle2 size={16} color="var(--status-success)" style={{ flexShrink: 0, marginTop: 1 }} aria-label="Done" />
                  : <Circle size={16} color="var(--text-muted)" style={{ flexShrink: 0, marginTop: 1 }} aria-label="To do" />}
                <span>{c.title} <span style={{ color: 'var(--text-muted)', textTransform: 'capitalize' }}>· {c.skill_type}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Button size="lg" onClick={onContinue} style={{ width: '100%' }}>Continue <ArrowRight size={16} /></Button>
    </Card>
  );
}
