import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { gsap } from 'gsap';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import AppShell from '../../components/layout/AppShell';
import type { ModuleWithProgress } from '../../types';
import { ModuleProgress, type ModuleState } from '../../components/modules/ModuleProgress';
import { ModuleDetailCard } from '../../components/modules/ModuleDetailCard';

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
  const current = sorted.find((m) => m.id === profile?.current_module_id);
  const currentOrder = current?.order_index ?? 0;
  // Progression rules unchanged: before current = done, after = locked, none set = open.
  const stateOf = (m: ModuleWithProgress): ModuleState =>
    m.id === profile?.current_module_id ? 'current'
      : currentOrder > 0 && m.order_index < currentOrder ? 'done'
        : currentOrder > 0 && m.order_index > currentOrder ? 'locked'
          : 'open';
  const doneCount = sorted.filter((m) => stateOf(m) === 'done').length;

  return (
    <AppShell pageTitle="My Modules">
      <div ref={containerRef}>
        <header data-animate style={{ marginBottom: 28 }}>
          <div className="eyebrow" style={{ marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 12 }}>
            {sorted.length > 0 ? `${doneCount} of ${sorted.length} modules complete` : 'Your learning path'}
          </div>
          <h1 className="display-lg" style={{ marginBottom: 6 }}>Learning Path</h1>
          <p className="lead">Each module builds your English step by step toward a higher IELTS band.</p>
        </header>

        {isLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 64 }} />)}
          </div>
        ) : (
          <div className="layout-main-aside">
            <ol style={{ listStyle: 'none' }} aria-label="Modules">
              {sorted.map((m, i) => (
                <ModuleProgress
                  key={m.id}
                  module={m}
                  state={stateOf(m)}
                  isLast={i === sorted.length - 1}
                  onOpen={() => navigate(`/modules/${m.id}`)}
                />
              ))}
            </ol>
            {current && <div data-animate><ModuleDetailCard module={current} onContinue={() => navigate(`/modules/${current.id}`)} /></div>}
          </div>
        )}
      </div>
    </AppShell>
  );
}
