import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { gsap } from 'gsap';
import { ArrowRight, Clock, Mic } from 'lucide-react';
import { api } from '../../services/api';
import { useAuthStore } from '../../store/authStore';
import AppShell from '../../components/layout/AppShell';
import type { PlaygroundTopic } from '../../types';
import { THEMES, LEVEL_NAMES, dailyPick, levelOf, viewOf, type TopicView } from './topic-catalog';

export default function PlaygroundHome() {
  const navigate = useNavigate();
  const studentBand = useAuthStore((s) => s.profile?.placement_band ?? null);
  const containerRef = useRef<HTMLDivElement>(null);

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
  const open = (v: TopicView) => navigate(`/playground/${v.topic.slug}`);

  return (
    <AppShell pageTitle="Speaking Playground">
      <div ref={containerRef}>
        <header data-animate style={{ marginBottom: 32 }}>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Free conversation · no scores</div>
          <h1 className="display-lg" style={{ marginBottom: 8 }}>Speaking Playground</h1>
          <p className="lead">Pick something you'd actually talk about with a friend. Your coach follows your lead.</p>
        </header>

        {isLoading ? (
          <>
            <div className="skeleton" style={{ height: 220, borderRadius: 'var(--radius-lg)', marginBottom: 48 }} />
            <div className="grid-auto">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ height: 160 }} />)}</div>
          </>
        ) : (
          <>
            {pick && <DailyTopic view={pick} onStart={() => open(pick)} />}

            {THEMES.map((theme) => {
              const items = views.filter((v) => v.theme === theme);
              if (items.length === 0) return null;
              return (
                <section key={theme} data-animate className="section">
                  <div className="section-head">
                    <h2 className="section-title">{theme}</h2>
                    <span className="meta">{items.length} topic{items.length !== 1 ? 's' : ''}</span>
                  </div>
                  <div className="grid-auto">
                    {items.map((v) => (
                      <TopicTile key={v.topic.id} view={v} fits={studentBand == null || v.band <= studentBand} onSelect={() => open(v)} />
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </div>
    </AppShell>
  );
}

function LevelMeter({ band, full = false }: { band: number; full?: boolean }) {
  const level = levelOf(band);
  return (
    <span className="meta" title={LEVEL_NAMES[level]} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-xs)', whiteSpace: 'nowrap' }}>
      <span aria-hidden style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2 }}>
        {[1, 2, 3].map((n) => (
          <span key={n} style={{
            width: 3, height: 4 + n * 3, borderRadius: 1,
            background: n <= level ? 'var(--text-primary)' : 'var(--border-strong)',
          }} />
        ))}
      </span>
      {full || band <= 0 ? LEVEL_NAMES[level] : null}
      {band > 0 && `${full ? ' · ' : ''}Band ${band}+`}
    </span>
  );
}

function Duration({ minutes }: { minutes: number }) {
  return (
    <span className="meta" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-xs)', whiteSpace: 'nowrap' }}>
      <Clock size={12} strokeWidth={1.75} /> ~{minutes} min
    </span>
  );
}

function DailyTopic({ view, onStart }: { view: TopicView; onStart: () => void }) {
  const Icon = view.icon;
  return (
    <section data-animate className="panel panel-current daily-topic" style={{
      display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 0.9fr)', overflow: 'hidden', marginBottom: 48,
    }}>
      <div style={{ padding: 32 }}>
        <div className="eyebrow eyebrow-gold" style={{ marginBottom: 12 }}>Today's topic</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12 }}>
          <span className="icon-tile icon-tile-gold"><Icon size={20} strokeWidth={1.5} /></span>
          <h2 className="display-md">{view.topic.title}</h2>
        </div>
        <p className="body" style={{ marginBottom: 20, maxWidth: 460 }}>{view.blurb}</p>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 24 }}>
          <LevelMeter band={view.band} full />
          <Duration minutes={view.minutes} />
        </div>
        <button className="btn btn-primary" onClick={onStart}>
          <Mic size={16} strokeWidth={1.5} /> Start talking
        </button>
      </div>
      <div className="daily-starter" style={{
        padding: 32, borderLeft: 'var(--hairline)', background: 'var(--bg-base)',
        display: 'flex', flexDirection: 'column', justifyContent: 'center',
      }}>
        <div className="eyebrow" style={{ marginBottom: 12 }}>Your coach might open with</div>
        <blockquote className="display-sm" style={{ fontStyle: 'italic', fontWeight: 400, lineHeight: 1.4 }}>
          “{view.starter}”
        </blockquote>
      </div>
      <style>{`@media (max-width: 760px) {
        .daily-topic { grid-template-columns: 1fr !important; }
        .daily-starter { border-left: none !important; border-top: var(--hairline); }
      }`}</style>
    </section>
  );
}

function TopicTile({ view, fits, onSelect }: { view: TopicView; fits: boolean; onSelect: () => void }) {
  const Icon = view.icon;
  return (
    <button className="tile" onClick={onSelect} style={{ justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', width: '100%' }}>
        <span className="icon-tile"><Icon size={18} strokeWidth={1.5} /></span>
        {!fits && <span className="eyebrow" style={{ fontSize: 10, color: 'var(--text-muted)' }}>Stretch</span>}
      </div>
      <div>
        <h3 className="display-sm" style={{ fontSize: '1.1875rem', marginBottom: 6 }}>{view.topic.title}</h3>
        <p className="meta" style={{
          lineHeight: 1.5, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
        }}>
          {view.blurb}
        </p>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%' }}>
        <LevelMeter band={view.band} />
        <Duration minutes={view.minutes} />
        <ArrowRight className="tile-arrow" size={16} strokeWidth={1.5} style={{ marginLeft: 'auto' }} />
      </div>
    </button>
  );
}
