// Explicit .ts import so `node --test` can load this module without a bundler.
import { int16ToFloat32 } from '../utils/audio.ts';

export interface ScheduledChunk {
  /** AudioContext time at which this chunk starts playing. */
  start: number;
  /** AudioContext time at which this chunk finishes playing. */
  end: number;
}

/**
 * Single-AudioContext sequential PCM16 mono player.
 * Chunks are scheduled back-to-back on the context clock, so `now()` is the real playback position.
 */
export class AudioPlaybackManager {
  private ctx: AudioContext | null = null;
  private nextPlayAt = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private gain: GainNode | null = null;
  private muted = false;
  private readonly sampleRate: number;
  private readonly createContext: () => AudioContext;

  constructor(sampleRate: number, createContext?: () => AudioContext) {
    this.sampleRate = sampleRate;
    this.createContext = createContext ?? (() => new AudioContext({ sampleRate }));
  }

  private getCtx(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = this.createContext();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.muted ? 0 : 1;
      this.gain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Silence output without touching scheduling — the playback clock (and transcript sync) keep running. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.gain) this.gain.gain.value = muted ? 0 : 1;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Schedule one PCM16 chunk right after the previous one. */
  enqueue(pcm: ArrayBuffer): ScheduledChunk {
    const ctx = this.getCtx();
    if (ctx.state === 'suspended') void ctx.resume();

    const float32 = int16ToFloat32(new Int16Array(pcm));
    const audioBuffer = ctx.createBuffer(1, float32.length, this.sampleRate);
    audioBuffer.copyToChannel(float32 as Float32Array<ArrayBuffer>, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.gain ?? ctx.destination);

    const start = Math.max(ctx.currentTime, this.nextPlayAt);
    src.start(start);
    const end = start + audioBuffer.duration;
    this.nextPlayAt = end;

    this.sources.add(src);
    src.onended = () => { this.sources.delete(src); };
    return { start, end };
  }

  /** Current playback clock (AudioContext time); 0 before the first chunk. */
  now(): number {
    return this.ctx && this.ctx.state !== 'closed' ? this.ctx.currentTime : 0;
  }

  /** Stop the playing chunk and drop everything queued. */
  flush(): void {
    this.sources.forEach((src) => {
      try { src.stop(); } catch { /* already stopped */ }
    });
    this.sources.clear();
    this.nextPlayAt = 0;
  }

  isPlaying(): boolean {
    if (!this.ctx || this.ctx.state === 'closed') return false;
    return this.ctx.currentTime < this.nextPlayAt + 0.3;
  }

  close(): void {
    this.flush();
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close();
    this.ctx = null;
    this.gain = null;
  }
}
