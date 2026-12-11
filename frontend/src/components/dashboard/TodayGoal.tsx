import { StreakFlame } from '../gamification/StreakFlame';
import type { SessionResponse, Streak } from '../../types';

// Daily target shown to students; matches the original "earn 80 XP" goal copy.
const DAILY_XP_GOAL = 80;
const RING_R = 34;
const RING_C = 2 * Math.PI * RING_R;

interface Props {
  history: SessionResponse[] | undefined;
  streak: Streak | undefined;
}

function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString();
}

/** Today's XP progress against the daily goal, plus the streak. */
export function TodayGoal({ history, streak }: Props) {
  const today = (history ?? []).filter((s) => isToday(s.started_at));
  const xp = today.reduce((sum, s) => sum + (s.xp_awarded ?? 0), 0);
  const pct = Math.min(xp / DAILY_XP_GOAL, 1);
  const met = pct >= 1;

  return (
    <section>
      <div className="eyebrow" style={{ marginBottom: 16 }}>Today's goal</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <svg width={80} height={80} viewBox="0 0 80 80" role="img" aria-label={`${xp} of ${DAILY_XP_GOAL} XP today`}>
          <circle cx={40} cy={40} r={RING_R} fill="none" stroke="var(--border-default)" strokeWidth={5} />
          <circle
            cx={40} cy={40} r={RING_R} fill="none"
            stroke="var(--accent-gold)" strokeWidth={5} strokeLinecap="round"
            strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - pct)}
            transform="rotate(-90 40 40)" style={{ transition: 'stroke-dashoffset 800ms var(--ease-out-expo)' }}
          />
          <text x={40} y={45} textAnchor="middle" fill="var(--text-primary)"
            style={{ font: '500 15px var(--font-mono)' }}>{Math.round(pct * 100)}%</text>
        </svg>
        <div>
          <div className="display-sm">
            <span className="num">{xp}</span>
            <span style={{ color: 'var(--text-secondary)', fontSize: '1rem' }}> / {DAILY_XP_GOAL} XP</span>
          </div>
          <p className="meta" style={{ marginTop: 4 }}>
            {met
              ? 'Goal reached — anything more is a bonus.'
              : today.length === 0
                ? 'One class gets you most of the way.'
                : `${today.length} session${today.length > 1 ? 's' : ''} today. Keep going.`}
          </p>
        </div>
      </div>
      {streak && (
        <div style={{ marginTop: 20, paddingTop: 16, borderTop: 'var(--hairline)' }}>
          <StreakFlame currentLen={streak.current_len} longestLen={streak.longest_len} />
        </div>
      )}
    </section>
  );
}
