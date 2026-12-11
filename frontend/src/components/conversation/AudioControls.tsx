import { Captions, CaptionsOff, Volume2, VolumeX } from 'lucide-react';
import { MicButton } from '../MicButton';

interface Props {
  wsReady: boolean;
  connectionLost: boolean;
  micActive: boolean;
  userSpeaking: boolean;
  aiSpeaking: boolean;
  muted: boolean;
  transcriptVisible: boolean;
  onMicToggle: () => void;
  onToggleMute: () => void;
  onToggleTranscript: () => void;
}

function RoundButton({ label, pressed, onClick, children }: { label: string; pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" aria-label={label} aria-pressed={pressed} onClick={onClick} title={label}
      style={{
        width: 48, height: 48, borderRadius: '50%', cursor: 'pointer',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-default)',
      }}
    >
      {children}
    </button>
  );
}

/** Mic (center) + transcript toggle + coach-voice mute. Status label reflects listening/speaking state. */
export function AudioControls(p: Props) {
  const status = p.connectionLost ? 'Session ended — connection lost'
    : !p.wsReady ? 'Connecting…'
      : p.aiSpeaking ? 'Coach is speaking…'
        : p.micActive ? (p.userSpeaking ? 'Listening…' : 'Mic on — go ahead')
          : 'Tap to speak';

  return (
    <div style={{ flexShrink: 0, borderTop: 'var(--hairline)', padding: '16px 24px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
        <RoundButton label={p.transcriptVisible ? 'Hide transcript' : 'Show transcript'} pressed={!p.transcriptVisible} onClick={p.onToggleTranscript}>
          {p.transcriptVisible ? <Captions size={20} /> : <CaptionsOff size={20} />}
        </RoundButton>
        {p.connectionLost ? <div style={{ width: 72, height: 72 }} /> : (
          <MicButton phase={p.micActive ? 'listening' : 'idle'} isConnecting={!p.wsReady} onClick={p.onMicToggle} />
        )}
        <RoundButton label={p.muted ? 'Unmute coach voice' : 'Mute coach voice'} pressed={p.muted} onClick={p.onToggleMute}>
          {p.muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </RoundButton>
      </div>
      <div role="status" className="meta" style={{ fontWeight: 500 }}>{status}</div>
    </div>
  );
}
