/**
 * TranscriptSyncManager — reveals Nova Sonic assistant text only while its audio plays.
 *
 * Nova emits, per assistant segment:  TEXT(SPECULATIVE) → AUDIO → TEXT(FINAL).
 * The speculative text arrives *before* its audio, so it is buffered here and revealed
 * against the AudioContext clock of the playback queue.
 *
 * Alignment is APPROXIMATE and sentence-level: sentence k appears once playback passes
 * (chars before k / total chars) of the segment's scheduled audio. Nova Sonic provides no
 * word timestamps, so there is no word-level sync.
 *
 * Segment states: RECEIVING (text, no audio) → BUFFERING (audio queued, not audible yet)
 *   → PLAYING → FINALIZING (all audio received, tail playing) → COMPLETED (FINAL committed)
 *   or → INTERRUPTED (barge-in / disconnect: spoken part kept, rest discarded).
 */
import type { NovaContentMeta } from '../types.ts';
import type { ScheduledChunk } from './audioPlaybackManager.ts';

export type SegmentState = 'RECEIVING' | 'BUFFERING' | 'PLAYING' | 'FINALIZING' | 'COMPLETED' | 'INTERRUPTED';
export type SyncState = 'IDLE' | SegmentState;

/** The subset of AudioPlaybackManager the sync needs (fakeable in tests). */
export interface SyncClock {
  enqueue(pcm: ArrayBuffer): ScheduledChunk;
  now(): number;
  flush(): void;
}

/** Create-or-update one transcript bubble. */
export type ShowMessage = (id: string, role: 'USER' | 'ASSISTANT', text: string, done: boolean) => void;

interface Segment {
  id: string;
  response: number;
  spec: string;
  final: string;
  hasFinalBlock: boolean;
  audioContentId: string | null; // null = no AUDIO block bound yet
  audioStart: number | null;
  audioEnd: number;
  audioDone: boolean;
  revealed: number; // sentences shown so far (never decreases)
  shown: string;
  state: SegmentState;
}

/** Char offsets where each sentence ends; the last one always covers the text tail. */
export function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  const re = /[.!?]+["')\]]*(?=\s|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) ends.push(m.index + m[0].length);
  if (!ends.length || ends[ends.length - 1] < text.trimEnd().length) ends.push(text.length);
  return ends;
}

const isLive = (s: Segment) => s.state === 'BUFFERING' || s.state === 'PLAYING' || s.state === 'FINALIZING';

export class TranscriptSyncManager {
  private readonly clock: SyncClock;
  private readonly show: ShowMessage;
  private segments: Segment[] = [];
  private response = 0;
  private responseInterrupted = false;
  private completionId: string | undefined;
  private textTarget: { seg: Segment; kind: 'spec' | 'final' } | null = null;
  private audioTarget: Segment | null = null;
  private user: { id: string; text: string } | null = null;
  private seq = 0;

  constructor(clock: SyncClock, show: ShowMessage) {
    this.clock = clock;
    this.show = show;
  }

  /** State of the most recent assistant segment. */
  get state(): SyncState {
    return this.segments[this.segments.length - 1]?.state ?? 'IDLE';
  }

  contentStart(meta: NovaContentMeta): void {
    if (meta.role === 'USER') {
      this.newResponse();
      if (meta.type === 'TEXT') {
        this.closeUser();
        this.user = { id: this.nextId('user'), text: '' };
      }
      return;
    }
    if (meta.role !== 'ASSISTANT') return;
    if (meta.completionId && this.completionId && meta.completionId !== this.completionId) this.newResponse();
    this.completionId = meta.completionId ?? this.completionId;

    if (meta.type === 'TEXT') {
      if (meta.stage === 'SPECULATIVE') {
        this.textTarget = this.responseInterrupted ? null : { seg: this.addSegment(), kind: 'spec' };
      } else {
        const seg = this.current().find((s) => !s.hasFinalBlock);
        if (seg) seg.hasFinalBlock = true;
        this.textTarget = seg ? { seg, kind: 'final' } : null;
      }
    } else if (meta.type === 'AUDIO') {
      if (this.responseInterrupted) {
        this.audioTarget = null;
        return;
      }
      const seg = this.current().find((s) => s.audioContentId === null) ?? this.addSegment();
      seg.audioContentId = meta.contentId ?? '';
      this.audioTarget = seg;
    }
  }

  textOutput(text: string, meta: NovaContentMeta): void {
    if (meta.role === 'USER') {
      if (!this.user) this.user = { id: this.nextId('user'), text: '' };
      this.user.text += text;
      this.show(this.user.id, 'USER', this.user.text, false);
      return;
    }
    const t = this.textTarget;
    if (!t) return;
    if (t.kind === 'spec') t.seg.spec += text;
    else t.seg.final += text;
  }

  audioOutput(pcm: ArrayBuffer, meta: NovaContentMeta): void {
    const seg = this.audioTarget;
    // Stale: no open AUDIO block, interrupted response, or a chunk from a different content block.
    if (!seg || seg.state === 'INTERRUPTED') return;
    if (meta.contentId && meta.contentId !== seg.audioContentId) return;
    const { start, end } = this.clock.enqueue(pcm);
    if (seg.audioStart === null) seg.audioStart = start;
    seg.audioEnd = end;
    if (seg.state === 'RECEIVING') seg.state = 'BUFFERING';
  }

  contentEnd(meta: NovaContentMeta): void {
    if (meta.role === 'ASSISTANT' && meta.stopReason === 'INTERRUPTED') this.interrupt();
    if (meta.role === 'USER') {
      this.closeUser();
      return;
    }
    if (meta.type === 'AUDIO') {
      if (this.audioTarget) this.audioTarget.audioDone = true;
      this.audioTarget = null;
    } else if (meta.type === 'TEXT') {
      const t = this.textTarget;
      this.textTarget = null;
      // FINAL landed after the segment finished playing: upgrade the committed text.
      if (t?.kind === 'final' && t.seg.state === 'COMPLETED') this.commit(t.seg);
    }
  }

  /** Advance reveal to the current playback position. Call once per animation frame. */
  tick(): void {
    const now = this.clock.now();
    for (const seg of this.segments) {
      if (!isLive(seg) || seg.audioStart === null || now < seg.audioStart) continue;
      if (seg.audioDone && now >= seg.audioEnd) {
        this.commit(seg);
        continue;
      }
      seg.state = seg.audioDone ? 'FINALIZING' : 'PLAYING';
      this.reveal(seg, (now - seg.audioStart) / Math.max(seg.audioEnd - seg.audioStart, 1e-6));
    }
  }

  /** Barge-in: stop audio now, keep only what was spoken, ignore the rest of this response. */
  interrupt(): void {
    if (this.responseInterrupted) return;
    this.tick(); // bring reveal up to the exact cut point
    this.clock.flush();
    this.audioTarget = null;
    // If the marker arrives after the user's turn already opened, there is nothing new to block.
    if (this.current().length) this.responseInterrupted = true;
    for (const seg of this.segments) {
      if (seg.state === 'COMPLETED' || seg.state === 'INTERRUPTED') continue;
      seg.state = 'INTERRUPTED';
      if (seg.shown) this.show(seg.id, 'ASSISTANT', seg.shown, true); // never-voiced segments stay hidden
    }
  }

  /** Connection lost/closed: stop audio and close every bubble so the UI is never stuck streaming. */
  reset(): void {
    this.responseInterrupted = false;
    this.interrupt();
    this.closeUser();
    this.newResponse();
    this.segments = [];
  }

  private reveal(seg: Segment, fraction: number): void {
    if (!seg.spec) return;
    const ends = sentenceEnds(seg.spec);
    let n = 0; // sentence k becomes visible once playback passes its starting char offset
    while (n < ends.length && (n === 0 ? 0 : ends[n - 1]) / seg.spec.length <= fraction) n++;
    seg.revealed = Math.max(seg.revealed, n);
    const text = seg.spec.slice(0, ends[Math.min(seg.revealed, ends.length) - 1]).trim();
    if (text && text !== seg.shown) {
      seg.shown = text;
      this.show(seg.id, 'ASSISTANT', text, false);
    }
  }

  /** FINAL is authoritative; fall back to speculative text if FINAL hasn't arrived yet. */
  private commit(seg: Segment): void {
    seg.state = 'COMPLETED';
    const text = seg.final.trim() || seg.spec.trim();
    if (!text) return;
    seg.shown = text;
    this.show(seg.id, 'ASSISTANT', text, true);
  }

  private newResponse(): void {
    // Drop finished segments and speculative text that will never be voiced.
    this.segments = this.segments.filter(isLive);
    this.response++;
    this.responseInterrupted = false;
    this.textTarget = null;
    this.audioTarget = null;
  }

  private closeUser(): void {
    if (this.user?.text) this.show(this.user.id, 'USER', this.user.text, true);
    this.user = null;
  }

  private current(): Segment[] {
    return this.segments.filter((s) => s.response === this.response);
  }

  private addSegment(): Segment {
    const seg: Segment = {
      id: this.nextId('ai'), response: this.response, spec: '', final: '', hasFinalBlock: false,
      audioContentId: null, audioStart: null, audioEnd: 0, audioDone: false, revealed: 0, shown: '',
      state: 'RECEIVING',
    };
    this.segments.push(seg);
    return seg;
  }

  private nextId(prefix: string): string {
    return `${prefix}-${++this.seq}`;
  }
}
