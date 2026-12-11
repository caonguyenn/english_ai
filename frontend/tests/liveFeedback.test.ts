import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveFeedback, usedTargetWords } from '../src/utils/live-feedback.ts';

const row = (r: ReturnType<typeof liveFeedback>, skill: string) => r.rows.find((x) => x.skill === skill)!;

test('empty transcript is neutral and nudges to start', () => {
  const r = liveFeedback([]);
  assert.equal(r.turns, 0);
  assert.equal(row(r, 'Fluency').status, 'Say hello to start');
  assert.equal(row(r, 'Grammar').status, 'After session');
});

test('short answers get a fluency tip; long varied answers are good', () => {
  assert.equal(row(liveFeedback(['yes', 'ok fine', 'no']), 'Fluency').tone, 'tip');
  const long = 'Last weekend I went hiking with my friends near a beautiful lake and we cooked dinner outside';
  const r = liveFeedback([long, 'Then we watched the stars and talked about our plans for next summer holidays']);
  assert.equal(row(r, 'Fluency').status, 'Good');
  assert.equal(row(r, 'Vocabulary').status, 'Good range');
});

test('repetitive speech gets a vocabulary tip', () => {
  const r = liveFeedback(['it is good it is good it is good', 'it is good it is good it is very good']);
  assert.equal(row(r, 'Vocabulary').status, 'Try more variety');
});

test('target words: case-insensitive, multi-word, drives takeaway', () => {
  const said = ['I find it quite Fascinating, a real turning point'];
  assert.deepEqual([...usedTargetWords(['fascinating', 'turning point', 'scenic'], said)], ['fascinating', 'turning point']);
  assert.equal(liveFeedback(said, ['fascinating', 'scenic']).takeaway, 'Try using: scenic.');
});
