import type { SessionResponse } from '../types';

/** Local-calendar day key. */
export const dayKey = (d: Date): string => d.toDateString();

/** Last 7 days (oldest first, today last) with whether the student practised that day. */
export function weekActivity(history: Pick<SessionResponse, 'started_at'>[], today = new Date()) {
  const active = new Set(history.map((s) => dayKey(new Date(s.started_at))));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (6 - i));
    return { label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), done: active.has(dayKey(d)), isToday: i === 6 };
  });
}
