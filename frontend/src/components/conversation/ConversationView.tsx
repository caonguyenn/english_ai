import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getWordUnlocks } from '../../services/api';
import { Mascot, type MascotExpression } from '../mascot/Mascot';
import { Transcript } from './Transcript';
import { AudioControls } from './AudioControls';
import { LiveFeedback } from './LiveFeedback';
import type { Message, WordUnlock } from '../../types';

interface Props {
  studentId?: string;
  messages: Message[];
  wsReady: boolean;
  connectionLost: boolean;
  micActive: boolean;
  userSpeaking: boolean;
  aiSpeaking: boolean;
  onMicToggle: () => void;
  /** Wire to useAudioPlayback().setMuted. */
  onMuteChange: (muted: boolean) => void;
  /** Title + prompt shown with the mascot before the first message. */
  intro: { title: string; prompt?: ReactNode };
}

export function coachExpression(p: Pick<Props, 'wsReady' | 'connectionLost' | 'micActive' | 'userSpeaking' | 'aiSpeaking'>): MascotExpression {
  if (p.connectionLost) return 'encouraging';
  if (!p.wsReady) return 'thinking';
  if (p.aiSpeaking) return 'speaking';
  if (p.micActive || p.userSpeaking) return 'listening';
  return 'happy';
}

/** Dark AI-conversation surface shared by Playground sessions and the Class speaking stage. */
export function ConversationView(p: Props) {
  const [muted, setMuted] = useState(false);
  const [transcriptVisible, setTranscriptVisible] = useState(true);
  const expression = coachExpression(p);

  const { data: unlocks } = useQuery<WordUnlock[]>({
    queryKey: ['word-unlocks', p.studentId],
    queryFn: () => getWordUnlocks(p.studentId!) as Promise<WordUnlock[]>,
    enabled: !!p.studentId,
  });
  const targetWords = (unlocks ?? []).filter((u) => !u.used_at).map((u) => u.word).slice(0, 6);

  const hero = (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, textAlign: 'center' }}>
      <Mascot expression={expression} size={150} label={`Coach is ${expression}`} />
      <h2 className="display-sm">{p.intro.title}</h2>
      {p.intro.prompt && <p className="meta" style={{ maxWidth: 420, lineHeight: 1.6 }}>{p.intro.prompt}</p>}
    </div>
  );

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {transcriptVisible ? <Transcript messages={p.messages} empty={hero} /> : <div style={{ flex: 1 }}>{hero}</div>}
        <AudioControls
          wsReady={p.wsReady} connectionLost={p.connectionLost} micActive={p.micActive}
          userSpeaking={p.userSpeaking} aiSpeaking={p.aiSpeaking}
          muted={muted} transcriptVisible={transcriptVisible}
          onMicToggle={p.onMicToggle}
          onToggleMute={() => { setMuted(!muted); p.onMuteChange(!muted); }}
          onToggleTranscript={() => setTranscriptVisible(!transcriptVisible)}
        />
      </div>
      <div className="hide-narrow" style={{ display: "flex" }}><LiveFeedback messages={p.messages} targetWords={targetWords} /></div>
    </div>
  );
}
