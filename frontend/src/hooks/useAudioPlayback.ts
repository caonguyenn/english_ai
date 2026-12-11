import { useMemo, useRef } from 'react';
import { OUTPUT_SAMPLE_RATE } from '../constants';
import { AudioPlaybackManager } from '../services/audioPlaybackManager';
import { base64ToArrayBuffer } from '../utils/base64Audio';

export function useAudioPlayback() {
  const managerRef = useRef<AudioPlaybackManager | null>(null);
  if (!managerRef.current) managerRef.current = new AudioPlaybackManager(OUTPUT_SAMPLE_RATE);
  const manager = managerRef.current;

  return useMemo(() => ({
    manager,
    enqueueAudio: (buf: ArrayBuffer) => manager.enqueue(buf),
    enqueueBase64Audio: (b64: string) => manager.enqueue(base64ToArrayBuffer(b64)),
    clearQueue: () => manager.flush(),
    isPlaying: () => manager.isPlaying(),
    close: () => manager.close(),
    setMuted: (muted: boolean) => manager.setMuted(muted),
  }), [manager]);
}
