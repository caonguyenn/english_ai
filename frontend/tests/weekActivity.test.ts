import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekActivity } from '../src/utils/week-activity.ts';

test('weekActivity marks practised days across month boundaries, today last', () => {
  const today = new Date(2026, 11, 2, 10); // Dec 2
  const at = (m: number, d: number) => ({ started_at: new Date(2026, m, d, 9).toISOString() });
  const week = weekActivity([at(11, 2), at(10, 30), at(10, 26), at(10, 1)], today);
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((w) => w.done), [true, false, false, false, true, false, true]); // Nov 26..Dec 2
  assert.equal(week[6].isToday, true);
  assert.equal(week.filter((w) => w.isToday).length, 1);
});
