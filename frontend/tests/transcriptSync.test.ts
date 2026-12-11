import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TranscriptSyncManager, sentenceEnds } from '../src/services/transcriptSync.ts';
import type { NovaContentMeta } from '../src/types.ts';

const RATE = 24000;
/** PCM16 mono chunk of `sec` seconds at 24 kHz. */
const pcm = (sec: number) => new ArrayBuffer(Math.round(sec * RATE) * 2);

/** Fake AudioContext-backed clock with the same back-to-back scheduling rule as AudioPlaybackManager. */
class FakeClock {
  t = 0;
  nextAt = 0;
  enqueued = 0;
  flushes = 0;
  enqueue(buf: ArrayBuffer) {
    const start = Math.max(this.t, this.nextAt);
    const end = start + buf.byteLength / 2 / RATE;
    this.nextAt = end;
    this.enqueued++;
    return { start, end };
  }
  now() { return this.t; }
  flush() { this.nextAt = 0; this.flushes++; }
}

function setup() {
  const clock = new FakeClock();
  const bubbles = new Map<string, { role: string; text: string; done: boolean }>();
  const sync = new TranscriptSyncManager(clock, (id, role, text, done) => bubbles.set(id, { role, text, done }));
  const at = (t: number) => { clock.t = t; sync.tick(); };
  const assistant = () => [...bubbles.values()].filter((b) => b.role === 'ASSISTANT');
  return { clock, sync, bubbles, at, assistant };
}

const A = (type: string, extra: Partial<NovaContentMeta> = {}): NovaContentMeta =>
  ({ role: 'ASSISTANT', type, completionId: 'c1', ...extra });

function speculative(sync: TranscriptSyncManager, text: string, contentId = 'spec') {
  const m = A('TEXT', { stage: 'SPECULATIVE', contentId });
  sync.contentStart(m); sync.textOutput(text, m); sync.contentEnd(m);
}
function final(sync: TranscriptSyncManager, text: string, contentId = 'final') {
  const m = A('TEXT', { stage: 'FINAL', contentId });
  sync.contentStart(m); sync.textOutput(text, m); sync.contentEnd(m);
}
/** Open an AUDIO block and push `chunks` of `sec` seconds; optionally close it. */
function audio(sync: TranscriptSyncManager, contentId: string, chunks: number, sec: number, end = true) {
  const m = A('AUDIO', { contentId });
  sync.contentStart(m);
  for (let i = 0; i < chunks; i++) sync.audioOutput(pcm(sec), m);
  if (end) sync.contentEnd(m);
}

const THREE = 'One two three. Four five six. Seven eight nine.'; // ~equal-length sentences

test('sentenceEnds splits on terminal punctuation and keeps the tail', () => {
  assert.deepEqual(sentenceEnds('Hi. How are you? Fine'), [3, 16, 21]);
  assert.deepEqual(sentenceEnds('No punctuation'), [14]);
  assert.deepEqual(sentenceEnds(''), [0]);
});

test('1. speculative text is hidden before its audio actually plays', () => {
  const { sync, at, assistant } = setup();
  speculative(sync, 'First segment.', 's1');
  audio(sync, 'a1', 1, 2); // plays 0..2
  speculative(sync, THREE, 's2');
  at(0.1);
  assert.equal(assistant().length, 1, 'only the first segment is audible');
  audio(sync, 'a2', 1, 3); // queued behind a1: plays 2..5
  at(1.9);
  assert.equal(assistant().length, 1, 'second segment still hidden while queued');
  assert.equal(sync.state, 'BUFFERING');
});

test('2+3. transcript appears at playback start and progresses with playback', () => {
  const { sync, at, assistant } = setup();
  speculative(sync, THREE);
  at(0);
  assert.equal(assistant().length, 0, 'no audio yet → nothing visible');
  audio(sync, 'a1', 3, 1); // 3 s total
  at(0);
  assert.equal(assistant()[0].text, 'One two three.');
  assert.equal(sync.state, 'FINALIZING'); // all audio received, still playing
  at(1.2);
  assert.equal(assistant()[0].text, 'One two three. Four five six.');
  at(2.5);
  assert.equal(assistant()[0].text, THREE);
  assert.equal(assistant()[0].done, false, 'still streaming until audio ends');
});

test('reveal never shrinks while more audio streams in', () => {
  const { sync, at, assistant } = setup();
  speculative(sync, THREE);
  const m = A('AUDIO', { contentId: 'a1' });
  sync.contentStart(m);
  sync.audioOutput(pcm(1), m); // only 1 s known
  at(0.9);
  const before = assistant()[0].text;
  sync.audioOutput(pcm(5), m); // total grows → fraction drops
  at(1.0);
  assert.ok(assistant()[0].text.length >= before.length);
  assert.equal(sync.state, 'PLAYING');
});

test('4. FINAL is authoritative but only committed after playback finishes', () => {
  const { sync, at, assistant } = setup();
  speculative(sync, 'Speculative words.');
  audio(sync, 'a1', 2, 1); // 0..2
  final(sync, 'Final words.');
  at(1);
  assert.equal(assistant()[0].text, 'Speculative words.', 'FINAL does not overwrite while playing');
  at(2);
  assert.deepEqual(assistant()[0], { role: 'ASSISTANT', text: 'Final words.', done: true });
  assert.equal(sync.state, 'COMPLETED');
});

test('4b. FINAL arriving after playback ended upgrades the committed text', () => {
  const { sync, at, assistant } = setup();
  speculative(sync, 'Spec.');
  audio(sync, 'a1', 1, 1);
  at(1.5);
  assert.deepEqual(assistant()[0], { role: 'ASSISTANT', text: 'Spec.', done: true });
  final(sync, 'Final.');
  assert.equal(assistant()[0].text, 'Final.');
});

test('5+6. barge-in stops audio, freezes spoken text, discards queued and late audio', () => {
  const { clock, sync, at, assistant } = setup();
  speculative(sync, THREE, 's1');
  audio(sync, 'a1', 3, 1); // 0..3
  speculative(sync, 'Never spoken.', 's2');
  const a2 = A('AUDIO', { contentId: 'a2' });
  sync.contentStart(a2);
  sync.audioOutput(pcm(1), a2); // queued 3..4
  at(1.2);
  sync.interrupt();
  assert.equal(clock.flushes, 1, 'playback flushed');
  assert.deepEqual(assistant(), [{ role: 'ASSISTANT', text: 'One two three. Four five six.', done: true }]);
  assert.equal(sync.state, 'INTERRUPTED');

  const enqueued = clock.enqueued;
  sync.audioOutput(pcm(1), a2); // late chunk for the cut block
  speculative(sync, 'Also stale.', 's3');
  audio(sync, 'a3', 1, 1);
  assert.equal(clock.enqueued, enqueued, 'no stale audio reaches the queue');
  at(10);
  assert.equal(assistant().length, 1, 'unspoken segments never appear');
  assert.equal(assistant()[0].text, 'One two three. Four five six.', 'progression stopped');
});

test('contentEnd stopReason INTERRUPTED also triggers barge-in', () => {
  const { clock, sync, at } = setup();
  speculative(sync, THREE);
  const m = A('AUDIO', { contentId: 'a1' });
  sync.contentStart(m);
  sync.audioOutput(pcm(3), m);
  at(0.5);
  sync.contentEnd({ ...m, stopReason: 'INTERRUPTED' });
  assert.equal(clock.flushes, 1);
  assert.equal(sync.state, 'INTERRUPTED');
});

test('7. events from an interrupted response cannot touch the next response', () => {
  const { clock, sync, at, assistant, bubbles } = setup();
  speculative(sync, 'Old answer.', 's1');
  const old = A('AUDIO', { contentId: 'old' });
  sync.contentStart(old);
  sync.audioOutput(pcm(2), old);
  at(0.5);
  sync.interrupt();

  const user: NovaContentMeta = { role: 'USER', type: 'TEXT', contentId: 'u1' };
  sync.contentStart(user); sync.textOutput('Wait, a question', user); sync.contentEnd(user);
  assert.ok([...bubbles.values()].some((b) => b.role === 'USER' && b.done));

  speculative(sync, 'New answer.', 's2');
  const fresh = A('AUDIO', { contentId: 'new' });
  sync.contentStart(fresh);
  const before = clock.enqueued;
  sync.audioOutput(pcm(1), { ...fresh, contentId: 'old' }); // stale chunk id
  assert.equal(clock.enqueued, before, 'chunk from another content block ignored');
  sync.audioOutput(pcm(1), fresh);
  sync.contentEnd(fresh);
  at(clock.t + 0.1);
  assert.equal(assistant().length, 2);
  assert.equal(assistant()[1].text, 'New answer.');
});

test('7b. a new completionId starts a fresh response even after an interrupt', () => {
  const { sync, at, assistant } = setup();
  speculative(sync, 'Cut.');
  audio(sync, 'a1', 1, 1, false);
  at(0.2);
  sync.interrupt();
  const m = A('TEXT', { stage: 'SPECULATIVE', completionId: 'c2' });
  sync.contentStart(m); sync.textOutput('Next.', m); sync.contentEnd(m);
  const a = A('AUDIO', { completionId: 'c2', contentId: 'a2' });
  sync.contentStart(a); sync.audioOutput(pcm(1), a); sync.contentEnd(a);
  at(0.3);
  assert.equal(assistant()[1]?.text, 'Next.');
});

test('9. connection loss never leaves a bubble streaming', () => {
  const { clock, sync, at, bubbles } = setup();
  const user: NovaContentMeta = { role: 'USER', type: 'TEXT' };
  sync.contentStart(user); sync.textOutput('Half a sent', user); // no contentEnd
  speculative(sync, THREE);
  audio(sync, 'a1', 1, 3, false);
  at(0.5);
  sync.reset();
  assert.equal(clock.flushes, 1);
  assert.ok([...bubbles.values()].every((b) => b.done), 'all bubbles finalized');
  assert.equal(sync.state, 'IDLE');
});
