import { AudioLines, BookA, Mic, PenLine } from 'lucide-react';
import { Card } from '../ui/Card';
import { Progress } from '../ui/Progress';
import type { LearningProfile } from '../../types';

const SKILLS = [
  { key: 'fluency_band', label: 'Fluency', icon: Mic, color: 'var(--skill-speaking)' },
  { key: 'grammar_band', label: 'Grammar', icon: PenLine, color: 'var(--skill-grammar)' },
  { key: 'vocabulary_band', label: 'Vocabulary', icon: BookA, color: 'var(--skill-vocabulary)' },
] as const;

/** IELTS band estimates (0–9) from the post-session learning profile. */
export function SkillProgressList({ profile }: { profile: LearningProfile | undefined }) {
  const ready = profile?.status === 'ready';

  return (
    <Card as="section" style={{ padding: 24 }}>
      <div className="section-head">
        <h3 className="section-title">Skill progress</h3>
        {ready && profile.overall_band != null && (
          <span className="badge badge-accent">Overall <span className="num">{profile.overall_band.toFixed(1)}</span></span>
        )}
      </div>
      {!ready ? (
        <p className="meta">Band estimates appear after your first analysed session.</p>
      ) : (
        <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {SKILLS.map(({ key, label, icon: Icon, color }) => {
            const band = profile[key] ?? 0;
            return (
              <li key={key} style={{ display: 'grid', gridTemplateColumns: '32px 92px 1fr 44px', alignItems: 'center', gap: 10 }}>
                <span className="icon-tile" style={{ width: 32, height: 32, borderRadius: 10 }}><Icon size={16} /></span>
                <span style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>{label}</span>
                <Progress value={(band / 9) * 100} label={`${label} band`} color={color} />
                <span className="num" style={{ fontSize: 13, textAlign: 'right' }}>{band.toFixed(1)}</span>
              </li>
            );
          })}
          <li style={{ display: 'grid', gridTemplateColumns: '32px 1fr', alignItems: 'center', gap: 10 }}>
            <span className="icon-tile" style={{ width: 32, height: 32, borderRadius: 10 }}><AudioLines size={16} /></span>
            <span className="meta">Pronunciation scoring is coming soon · from {profile.sessions_analyzed} sessions</span>
          </li>
        </ul>
      )}
    </Card>
  );
}
