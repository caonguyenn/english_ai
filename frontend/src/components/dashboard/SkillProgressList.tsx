import type { LearningProfile } from '../../types';

const SKILLS = [
  { key: 'fluency_band', label: 'Fluency', color: 'var(--skill-speaking)' },
  { key: 'grammar_band', label: 'Grammar', color: 'var(--skill-grammar)' },
  { key: 'vocabulary_band', label: 'Vocabulary', color: 'var(--skill-listening)' },
] as const;

interface Props {
  profile: LearningProfile | undefined;
}

/** IELTS band estimates (0–9) from the post-session learning profile. */
export function SkillProgressList({ profile }: Props) {
  const ready = profile?.status === 'ready';

  return (
    <section>
      <div className="section-head">
        <h3 className="section-title">Skill progress</h3>
        {ready && profile.overall_band != null && (
          <span className="meta">Overall <span className="num" style={{ color: 'var(--accent-gold)' }}>{profile.overall_band.toFixed(1)}</span></span>
        )}
      </div>

      {!ready ? (
        <p className="meta">Band estimates appear after your first analysed session.</p>
      ) : (
        <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {SKILLS.map(({ key, label, color }) => {
            const band = profile[key] ?? 0;
            return (
              <li key={key}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span className="meta" style={{ color: 'var(--text-primary)' }}>{label}</span>
                  <span className="meta num">{band.toFixed(1)} <span style={{ color: 'var(--text-muted)' }}>/ 9</span></span>
                </div>
                <div className="progress">
                  <div className="progress-fill score-bar-fill" style={{ width: `${(band / 9) * 100}%`, background: color }} />
                </div>
              </li>
            );
          })}
          <li className="meta" style={{ color: 'var(--text-muted)' }}>
            Pronunciation scoring is coming soon · based on {profile.sessions_analyzed} session{profile.sessions_analyzed !== 1 ? 's' : ''}
          </li>
        </ul>
      )}
    </section>
  );
}
