import { useEffect, useRef, useState } from 'react'
import { api } from '../../../services/api'
import { useSessionStore } from '../../../store/sessionStore'
import { useTranscript } from '../../../hooks/useTranscript'
import { useAudioCapture } from '../../../hooks/useAudioCapture'
import { useAudioPlayback } from '../../../hooks/useAudioPlayback'
import { useTranscriptSync } from '../../../hooks/useTranscriptSync'
import { ConversationView } from '../../conversation/ConversationView'
import { useAuthStore } from '../../../store/authStore'
import SessionBar from '../SessionBar'
import SessionSummary from '../SessionSummary'
import LevelUpOverlay from '../LevelUpOverlay'
import type { LevelUpData } from '../../../services/websocket'
import { SessionWebSocket } from '../../../services/websocket'

interface SessionCreateResponse {
  id: string
}

interface Props {
  classId: string
  studentId?: string
  className?: string
  classDescription?: string
  onComplete: (sessionId: string) => void
}

export function SpeakingStage({ classId, studentId: studentIdProp, className, classDescription, onComplete }: Props) {
  const sessionStore = useSessionStore()
  const { messages, upsertMessage } = useTranscript()
  const { startCapture, stopCapture, isSpeaking } = useAudioCapture()
  const { manager: playback, isPlaying, close, setMuted } = useAudioPlayback()
  const authStudentId = useAuthStore((st) => st.profile?.id)
  const studentId = studentIdProp ?? authStudentId
  const sync = useTranscriptSync(playback, upsertMessage)
  const wsRef = useRef<SessionWebSocket | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const [showSummary, setShowSummary] = useState(false)
  const [sessionCreated, setSessionCreated] = useState(false)
  const [levelUpData, setLevelUpData] = useState<LevelUpData | null>(null)
  const [micActive, setMicActive] = useState(false)
  const [connectionLost, setConnectionLost] = useState(false)
  const [aiSpeaking, setAiSpeaking] = useState(false)
  const [durationSeconds, setDurationSeconds] = useState(0)
  // Half-duplex gate — suppress mic while AI is speaking
  const aiSpeakingRef = useRef(false)

  // Create session then connect WebSocket
  useEffect(() => {
    if (!classId || sessionCreated) return
    let cancelled = false

    async function createSession() {
      try {
        const res = await api.post<SessionCreateResponse>('/sessions', {
          session_type: 'class',
          class_id: classId,
        })
        if (cancelled) return

        sessionIdRef.current = res.data.id
        sessionStore.setSession(res.data.id, 'class', classId)
        setSessionCreated(true)

        const ws = new SessionWebSocket({
          sessionType: 'class',
          refId: classId,
          ...sync.handlers,
          onAiSpeakingChange: (speaking) => {
            aiSpeakingRef.current = speaking
            setAiSpeaking(speaking)
          },
          onLevelUp: (data) => {
            if (data.to_module_id) setLevelUpData(data)
          },
          onClassComplete: (data) => {
            sessionStore.addXp(data.xp_awarded)
            openSummary()
          },
          onConnectionStatus: (status) => {
            if (status === 'authenticated') {
              sessionStore.setWsConnected(true)
            } else if (status === 'closed') {
              sync.reset()
              setConnectionLost(true)
            }
          },
          onError: (err) => console.error('[SpeakingStage WS]', err),
        })
        if (cancelled) return
        ws.connect(res.data.id)
        wsRef.current = ws
      } catch {
        // Session creation failed — UI still renders with disconnected state
      }
    }

    void createSession()

    return () => {
      cancelled = true
      wsRef.current?.close()
      wsRef.current = null
      stopCapture()
      close()
      sessionStore.endSession()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId])

  function handleMicToggle() {
    if (!sessionStore.wsConnected || connectionLost) return
    if (micActive) {
      stopCapture()
      setMicActive(false)
    } else {
      void startCapture(
        (pcm) => {
          // Half-duplex: drop frames while AI is speaking or playback queue is draining
          if (!aiSpeakingRef.current && !isPlaying()) {
            wsRef.current?.sendAudio(pcm)
          }
        },
        () => { /* VAD silence — no explicit stop needed */ },
      )
      setMicActive(true)
    }
  }

  function openSummary() {
    const startedAt = useSessionStore.getState().startedAt // fresh: also called from the WS callback closure
    const started = startedAt ? new Date(startedAt).getTime() : Date.now()
    setDurationSeconds(Math.round((Date.now() - started) / 1000))
    setShowSummary(true)
  }

  function handleExit() {
    openSummary()
  }

  function handleSummaryClose() {
    setShowSummary(false)
    const sid = sessionIdRef.current
    if (sid) {
      onComplete(sid)
    }
  }

  const wsReady = sessionStore.wsConnected

  return (
    <div data-theme="dark" style={{
      display: 'flex', flexDirection: 'column', height: '70vh', minHeight: 460,
      borderRadius: 'var(--radius-lg)', overflow: 'hidden', border: 'var(--hairline)',
    }}>
      <SessionBar
        title={className ?? 'Speaking Session'}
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
          title: wsReady ? (className ?? 'Ready when you are') : 'Getting your coach ready…',
          prompt: classDescription ?? 'Tap the mic and say hello to begin.',
        }}
      />

      {showSummary && (
        <SessionSummary
          durationSeconds={durationSeconds}
          xpEarned={sessionStore.xpEarned}
          ctaLabel="View Feedback"
          onClose={handleSummaryClose}
        />
      )}

      {levelUpData && (
        <LevelUpOverlay
          fromModule={levelUpData.from_module}
          toModuleId={levelUpData.to_module_id}
          toModuleTitle={levelUpData.to_module}
          sessionsCompleted={0}
          avgScore={0}
          onDismiss={() => setLevelUpData(null)}
        />
      )}
    </div>
  )
}
