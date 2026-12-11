import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyPick, levelOf, viewOf } from '../src/pages/playground/topic-catalog.ts';
import type { PlaygroundTopic } from '../src/types.ts';

const topic = (slug: string, band: number | null = null, description: string | null = null) =>
  ({ id: slug, slug, title: slug, description, difficulty_band: band }) as unknown as PlaygroundTopic;

test('viewOf falls back to catalog when API fields are null, and prefers API values', () => {
  const fallback = viewOf(topic('current-events'));
  assert.equal(fallback.band, 7);
  assert.equal(fallback.theme, 'Ideas & issues');
  assert.ok(fallback.blurb.length > 0);

  const api = viewOf(topic('current-events', 4, 'From the API'));
  assert.equal(api.band, 4);
  assert.equal(api.blurb, 'From the API');
  assert.equal(api.minutes, 5);

  assert.equal(viewOf(topic('unknown-slug')).theme, 'More topics');
});

test('levelOf buckets bands into 3 levels', () => {
  assert.deepEqual([0, 4, 5, 5.5, 6, 9].map(levelOf), [1, 1, 2, 2, 3, 3]);
});

test('dailyPick is stable within a day and respects the student band', () => {
  const views = ['family-relationships', 'travel-places', 'current-events'].map((s) => viewOf(topic(s)));
  const day = new Date(2026, 11, 11, 9);
  assert.equal(dailyPick(views, 4, day), dailyPick(views, 4, new Date(2026, 11, 11, 23)));
  for (let d = 1; d <= 10; d++) {
    assert.equal(dailyPick(views, 4, new Date(2026, 0, d))?.topic.slug, 'family-relationships');
  }
  // No topic fits band 2 → falls back to the full pool instead of nothing.
  assert.ok(dailyPick(views, 2, day));
  assert.equal(dailyPick([], 5, day), undefined);
});
