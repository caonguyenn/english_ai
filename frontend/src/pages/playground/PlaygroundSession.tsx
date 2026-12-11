import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { SessionWebSocket } from '../../services/websocket';
import { useSessionStore } from '../../store/sessionStore';
import { useTranscript } from '../../hooks/useTranscript';
import { useAudioCapture } from '../../hooks/useAudioCapture';
import { useAudioPlayback } from '../../hooks/useAudioPlayback';
import { useTranscriptSync } from '../../hooks/useTranscriptSync';
import AppShell from '../../components/layout/AppShell';
import { ConversationView } from '../../components/conversation/ConversationView';
import { useAuthStore } from '../../store/authStore';
import SessionBar from '../../components/session/SessionBar';
import SessionSummary from '../../components/session/SessionSummary';
import type { PlaygroundTopic } from '../../types';
import { viewOf } from './topic-catalog';

interface SessionCreateResponse {
  id: string;
}

export default function PlaygroundSession() {
  const { topic: slug } = useParams<{ topic: string }>();
  const navigate = useNavigate();
  const sessionStore = useSessionStore();
  const { messages, upsertMessage } = useTranscript();
  const { startCapture, stopCapture, isSpeaking } = useAudioCapture();
  const { manager: playback, isPlaying, close, setMuted } = useAudioPlayback();
  const studentId = useAuthStore((st) => st.profile?.id);
  const sync = useTranscriptSync(playback, upsertMessage);
  const wsRef = useRef<SessionWebSocket | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [sessionCreated, setSessionCreated] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  // Half-duplex gate — suppress mic while AI is speaking
  const aiSpeakingRef = useRef(false);

  const { data: topics } = useQuery<PlaygroundTopic[]>({
    queryKey: ['topics'],
    queryFn: async () => (await api.get<PlaygroundTopic[]>('/playground/topics')).data,
    staleTime: 10 * 60 * 1000,
  });

  const topic = topics?.find((t) => t.slug === slug);

  // Create session then connect WebSocket once topic id is available
  useEffect(() => {
    if (!topic || sessionCreated) return;
    let cancelled = false;

    async function createSession() {
      if (!topic) return;
      try {
        const res = await api.post<SessionCreateResponse>('/sessions', {
          session_type: 'playground',
          topic_id: topic.id,
        });
        if (cancelled) return;

        sessionStore.setSession(res.data.id, 'playground', topic.id);
        setSessionCreated(true);

        const ws = new SessionWebSocket({
          sessionType: 'playground',
          refId: topic.id,
          ...sync.handlers,
          onAiSpeakingChange: (speaking) => {
            aiSpeakingRef.current = speaking;
            setAiSpeaking(speaking);
          },
          onLevelUp: () => { /* playground sessions do not trigger level-up */ },
          onConnectionStatus: (status) => {
            if (status === 'authenticated') sessionStore.setWsConnected(true);
            else if (status === 'closed') { sync.reset(); setConnectionLost(true); }
          },
          onError: (err) => console.error('[PlaygroundSession WS]', err),
        });
        if (cancelled) return;
        ws.connect(res.data.id);
        wsRef.current = ws;
      } catch {
        // best-effort
      }
    }

    void createSession();

    return () => {
      cancelled = true;
      wsRef.current?.close();
      wsRef.current = null;
      stopCapture();
      close();
      sessionStore.endSession();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic]);

  function handleMicToggle() {
    if (!sessionStore.wsConnected || connectionLost) return;
    if (micActive) {
      stopCapture();
      setMicActive(false);
    } else {
      void startCapture(
        (pcm) => {
          // Half-duplex: drop frames while AI is speaking or playback queue is draining
          if (!aiSpeakingRef.current && !isPlaying()) {
            wsRef.current?.sendAudio(pcm);
          }
        },
        () => { /* VAD silence callback */ },
      );
      setMicActive(true);
    }
  }

  function handleExit() {
    const startedAt = useSessionStore.getState().startedAt;
    const started = startedAt ? new Date(startedAt).getTime() : Date.now();
    setDurationSeconds(Math.round((Date.now() - started) / 1000));
    setShowSummary(true);
  }

  function handleSummaryClose() {
    setShowSummary(false);
    navigate('/playground', { replace: true });
  }

  const wsReady = sessionStore.wsConnected;
  const view = topic ? viewOf(topic) : null;

  return (
    <AppShell pageTitle="AI Conversation" theme="dark" fullBleed>
      <SessionBar
        title={topic?.title ?? 'Speaking Playground'}
        xpEarned={sessionStore.xpEarned}
        onExit={handleExit}
      />
      <ConversationView
        studentId={studentId}
        messages={messages}
        wsReady={wsReady}
        connectionLost={connectionLost}
        micActive={micActive}
        userSpeaking={isSpeaking}
        aiSpeaking={aiSpeaking}
        onMicToggle={handleMicToggle}
        onMuteChange={setMuted}
        intro={{
          title: wsReady ? `Let's talk about ${topic?.title ?? 'anything'}` : 'Getting your coach ready…',
          prompt: view ? <>Tap the mic and say hello. Your coach might start with: “{view.starter}”</> : undefined,
        }}
      />

      {showSummary && (
        <SessionSummary
          durationSeconds={durationSeconds}
          xpEarned={sessionStore.xpEarned}
          ctaLabel="Back to Playground"
          onClose={handleSummaryClose}
          sessionId={sessionStore.sessionId ?? undefined}
          studentId={studentId}
        />
      )}
    </AppShell>
  );
}
