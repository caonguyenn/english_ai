import { ArrowRight, Clock } from 'lucide-react';
import { TopicIllustration } from '../illustrations/Illustrations';
import type { Theme, TopicView } from '../../pages/playground/topic-catalog';

/** Tint (card) + solid (illustration blob) per theme — one colour system for topic discovery. */
export const THEME_COLORS: Record<Theme, { tint: string; solid: string }> = {
  'Daily life': { tint: 'var(--tint-yellow)', solid: 'var(--yellow)' },
  Interests: { tint: 'var(--tint-pink)', solid: 'var(--pink)' },
  Society: { tint: 'var(--tint-mint)', solid: 'var(--mint)' },
  Travel: { tint: 'var(--tint-blue)', solid: 'var(--blue)' },
  'More topics': { tint: 'var(--tint-purple)', solid: '#B9A2F3' },
};

export function TopicMeta({ view }: { view: TopicView }) {
  return (
    <span className="meta" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-xs)', whiteSpace: 'nowrap' }}>
      {view.band > 0 ? `Band ${view.band}+` : 'All levels'}
      <span aria-hidden>·</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Clock size={12} /> ~{view.minutes} min</span>
    </span>
  );
}

interface Props {
  view: TopicView;
  forYou: boolean;
  onSelect: () => void;
}

export function TopicCard({ view, forYou, onSelect }: Props) {
  const c = THEME_COLORS[view.theme];
  return (
    <button className="tile" onClick={onSelect} style={{ background: c.tint, border: 'none', boxShadow: 'none', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', width: '100%' }}>
        <TopicIllustration icon={view.icon} color={c.solid} size={72} />
        {forYou && <span className="badge badge-accent">For you</span>}
      </div>
      <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>{view.topic.title}</h3>
      <p className="meta" style={{ lineHeight: 1.5, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
        {view.blurb}
      </p>
      <div style={{ display: 'flex', alignItems: 'center', width: '100%', marginTop: 'auto' }}>
        <TopicMeta view={view} />
        <ArrowRight className="tile-arrow" size={16} style={{ marginLeft: 'auto' }} />
      </div>
    </button>
  );
}
