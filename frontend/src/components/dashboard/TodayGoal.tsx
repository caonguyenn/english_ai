import { Check, Flame, Target } from 'lucide-react';
import { Card } from '../ui/Card';
import { Progress } from '../ui/Progress';
import type { SessionResponse, Streak } from '../../types';
import { dayKey, weekActivity } from '../../utils/week-activity';

// Daily target shown to students; matches the original "earn 80 XP" goal copy.
const DAILY_XP_GOAL = 80;

interface Props {
  history: SessionResponse[] | undefined;
  streak: Streak | undefined;
}

/** Today's XP against the daily goal, the week at a glance, and the streak. */
export function TodayGoal({ history, streak }: Props) {
  const all = history ?? [];
  const todayKey = dayKey(new Date());
  const xp = all.filter((s) => dayKey(new Date(s.started_at)) === todayKey).reduce((sum, s) => sum + (s.xp_awarded ?? 0), 0);
  const met = xp >= DAILY_XP_GOAL;
  const week = weekActivity(all);

  return (
    <Card tone="yellow" as="section" style={{ padding: 24, height: '100%', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Target size={18} color="var(--navy)" />
        <span style={{ fontWeight: 600, fontSize: 'var(--text-base)' }}>Today's goal</span>
      </div>
      <div className="display-md">
        <span className="num" style={{ fontFamily: 'var(--font-display)' }}>{xp}</span> of {DAILY_XP_GOAL} XP
      </div>
      <Progress value={(xp / DAILY_XP_GOAL) * 100} label="Today's XP goal" />
      <p className="meta">{met ? 'Goal reached — anything more is a bonus!' : 'One class gets you most of the way.'}</p>

      <ol aria-label="Last 7 days" style={{ listStyle: 'none', display: 'flex', gap: 6, marginTop: 'auto' }}>
        {week.map((d, i) => (
          <li key={i} style={{ flex: 1, textAlign: 'center' }}>
            <span
              aria-label={d.done ? 'Practised' : 'No practice'}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', height: 28, borderRadius: 8,
                background: d.done ? 'var(--mint)' : 'var(--bg-surface)',
                border: d.isToday ? '2px solid var(--navy)' : '1px solid var(--border-default)',
              }}
            >
              {d.done && <Check size={14} strokeWidth={3} color="var(--navy)" />}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{d.label}</span>
          </li>
        ))}
      </ol>
      {streak && (
        <div className="meta" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)' }}>
          <Flame size={16} color="var(--orange)" />
          <span><strong className="num">{streak.current_len}</strong>-day streak</span>
          {streak.longest_len > 0 && <span style={{ color: 'var(--text-secondary)' }}>· best {streak.longest_len}</span>}
        </div>
      )}
    </Card>
  );
}
