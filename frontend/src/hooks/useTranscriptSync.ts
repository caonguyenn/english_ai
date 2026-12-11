import { useEffect, useMemo, useRef } from 'react';
import type { NovaContentMeta } from '../types';
import { TranscriptSyncManager, type ShowMessage, type SyncClock } from '../services/transcriptSync';

/**
 * Wires SessionWebSocket content events through TranscriptSyncManager so assistant text
 * follows actual audio playback. Spread `handlers` into the SessionWebSocket config.
 */
export function useTranscriptSync(clock: SyncClock, show: ShowMessage) {
  const syncRef = useRef<TranscriptSyncManager | null>(null);
  if (!syncRef.current) syncRef.current = new TranscriptSyncManager(clock, show);
  const sync = syncRef.current;

  // Poll the AudioContext clock once per frame — reveal timing comes from playback, not timers.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      sync.tick();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sync]);

  return useMemo(() => ({
    handlers: {
      onContentStart: (meta: NovaContentMeta) => sync.contentStart(meta),
      onTextOutput: (text: string, meta: NovaContentMeta) => sync.textOutput(text, meta),
      onAudioOutput: (pcm: ArrayBuffer, meta: NovaContentMeta) => sync.audioOutput(pcm, meta),
      onContentEnd: (meta: NovaContentMeta) => sync.contentEnd(meta),
      onInterrupted: () => sync.interrupt(),
    },
    reset: () => sync.reset(),
  }), [sync]);
}
