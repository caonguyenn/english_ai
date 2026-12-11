import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioPlaybackManager } from '../src/services/audioPlaybackManager.ts';

const RATE = 24000;

/** Minimal AudioContext stand-in: records when each source is started/stopped. */
function fakeContext() {
  const started: { at: number; duration: number }[] = [];
  let stopped = 0;
  let created = 0;
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    gainNodes: [] as { gain: { value: number } }[],
    createGain() {
      const g = { gain: { value: 1 }, connect() {} };
      ctx.gainNodes.push(g);
      return g;
    },
    createBuffer: (_ch: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel() {} }),
    createBufferSource() {
      const src = {
        buffer: null as { duration: number } | null,
        onended: null,
        connect() {},
        start(at: number) { started.push({ at, duration: src.buffer!.duration }); },
        stop() { stopped++; },
      };
      return src;
    },
    resume: async () => {},
    close: async () => { ctx.state = 'closed'; },
  };
  const factory = () => { created++; return ctx as unknown as AudioContext; };
  return { ctx, started, factory, stopped: () => stopped, created: () => created };
}

const chunk = (sec: number) => new ArrayBuffer(Math.round(sec * RATE) * 2);

test('8. chunks play back-to-back on one AudioContext without gaps or overlap', () => {
  const f = fakeContext();
  const m = new AudioPlaybackManager(RATE, f.factory);
  const a = m.enqueue(chunk(0.5));
  const b = m.enqueue(chunk(0.25));
  const c = m.enqueue(chunk(1));
  assert.deepEqual([a, b, c], [{ start: 0, end: 0.5 }, { start: 0.5, end: 0.75 }, { start: 0.75, end: 1.75 }]);
  assert.equal(f.created(), 1, 'single AudioContext reused');
});

test('late chunk after an underrun starts at the current time, never in the past', () => {
  const f = fakeContext();
  const m = new AudioPlaybackManager(RATE, f.factory);
  m.enqueue(chunk(0.5));
  f.ctx.currentTime = 2;
  assert.deepEqual(m.enqueue(chunk(0.5)), { start: 2, end: 2.5 });
  assert.equal(m.now(), 2);
});

test('6. flush stops every scheduled source and resets the queue head', () => {
  const f = fakeContext();
  const m = new AudioPlaybackManager(RATE, f.factory);
  m.enqueue(chunk(1)); m.enqueue(chunk(1)); m.enqueue(chunk(1));
  f.ctx.currentTime = 0.4;
  assert.equal(m.isPlaying(), true);
  m.flush();
  assert.equal(f.stopped(), 3);
  assert.deepEqual(m.enqueue(chunk(1)), { start: 0.4, end: 1.4 }, 'next response starts now, not after flushed audio');
});

test('mute zeroes output gain but keeps back-to-back scheduling, and survives context re-creation', () => {
  const f = fakeContext();
  const m = new AudioPlaybackManager(RATE, f.factory);
  m.setMuted(true);
  const a = m.enqueue(chunk(0.5));
  const b = m.enqueue(chunk(0.5));
  assert.deepEqual([a, b], [{ start: 0, end: 0.5 }, { start: 0.5, end: 1 }]);
  assert.equal(f.ctx.gainNodes.at(-1)!.gain.value, 0);
  m.setMuted(false);
  assert.equal(f.ctx.gainNodes.at(-1)!.gain.value, 1);
  m.setMuted(true);
  m.close();
  f.ctx.state = 'running';
  m.enqueue(chunk(0.1)); // new context + gain inherits muted state
  assert.equal(f.ctx.gainNodes.at(-1)!.gain.value, 0);
  assert.equal(m.isMuted(), true);
});
