import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { gsap } from 'gsap';
import { Mic } from 'lucide-react';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import AppShell from '../../components/layout/AppShell';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Mascot } from '../../components/mascot/Mascot';
import { TopicIllustration } from '../../components/illustrations/Illustrations';
import { THEME_COLORS, TopicCard, TopicMeta } from '../../components/playground/TopicCard';
import type { PlaygroundTopic } from '../../types';
import { THEMES, dailyPick, viewOf, type Theme, type TopicView } from './topic-catalog';

type Filter = 'All' | Theme;

export default function PlaygroundHome() {
  const navigate = useNavigate();
  const studentBand = useAuthStore((s) => s.profile?.placement_band ?? null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState<Filter>('All');

  const { data: topics, isLoading } = useQuery<PlaygroundTopic[]>({
    queryKey: ['topics'],
    queryFn: async () => (await api.get<PlaygroundTopic[]>('/playground/topics')).data,
    staleTime: 10 * 60 * 1000,
  });

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('[data-animate]', { duration: 0.3, opacity: 0, y: 12, ease: 'expo.out', stagger: 0.06 });
    }, containerRef);
    return () => ctx.revert();
  }, [topics]);

  const views = (topics ?? []).map(viewOf);
  const pick = dailyPick(views, studentBand);
  const fits = (v: TopicView) => studentBand != null && v.band <= studentBand;
  const filters: Filter[] = ['All', ...THEMES.filter((t) => views.some((v) => v.theme === t))];
  const shown = views
    .filter((v) => filter === 'All' || v.theme === filter)
    .sort((a, b) => Number(fits(b)) - Number(fits(a)) || a.band - b.band);
  const open = (v: TopicView) => navigate(`/playground/${v.topic.slug}`);

  return (
    <AppShell pageTitle="Speaking Playground">
      <div ref={containerRef}>
        <header data-animate style={{ marginBottom: 24 }}>
          <h1 className="display-lg" style={{ marginBottom: 6 }}>Speaking Playground</h1>
          <p className="lead">Pick something you'd actually talk about with a friend. Your coach follows your lead.</p>
        </header>

        {isLoading ? (
          <>
            <div className="skeleton" style={{ height: 240, borderRadius: 'var(--radius-lg)', marginBottom: 40 }} />
            <div className="grid-auto">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ height: 190 }} />)}</div>
          </>
        ) : (
          <>
            {pick && <DailyTopic view={pick} onStart={() => open(pick)} />}

            <section data-animate style={{ marginTop: 40 }}>
              <div className="section-head" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <h2 className="section-title">Explore topics</h2>
                <div role="group" aria-label="Filter topics" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {filters.map((f) => (
                    <button
                      key={f}
                      className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-ghost'}`}
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid-auto">
                {shown.map((v) => <TopicCard key={v.topic.id} view={v} forYou={fits(v)} onSelect={() => open(v)} />)}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

function DailyTopic({ view, onStart }: { view: TopicView; onStart: () => void }) {
  return (
    <Card tone="purple" as="section" data-animate className="daily-topic" style={{
      padding: 32, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 24, alignItems: 'center',
    }}>
      <div>
        <Badge tone="yellow">Today's topic</Badge>
        <h2 className="display-md" style={{ margin: '12px 0 8px' }}>{view.topic.title}</h2>
        <p className="body" style={{ maxWidth: 480, marginBottom: 12 }}>{view.blurb}</p>
        <TopicMeta view={view} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 20, flexWrap: 'wrap' }}>
          <Button variant="yellow" size="lg" onClick={onStart}><Mic size={16} /> Start talking</Button>
          <span className="meta" style={{ fontStyle: 'italic', maxWidth: 320 }}>Coach opens with: “{view.starter}”</span>
        </div>
      </div>
      <div className="hide-mobile" style={{ position: 'relative' }}>
        <TopicIllustration icon={view.icon} color={THEME_COLORS[view.theme].solid} size={190} />
        <div style={{ position: 'absolute', right: -12, bottom: -18 }}><Mascot expression="excited" size={92} /></div>
      </div>
    </Card>
  );
}
