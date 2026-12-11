import { Flame } from 'lucide-react'

interface Props {
  currentLen: number
  longestLen?: number
}

export function StreakFlame({ currentLen, longestLen }: Props) {
  const active = currentLen > 0
  return (
    <div className="streak-flame" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span className={`icon-tile${active ? ' icon-tile-gold' : ''}`} style={{ width: 36, height: 36 }}>
        <Flame size={18} strokeWidth={1.75} />
      </span>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--text-primary)' }}>
          <span className="num">{currentLen}</span>-day streak
        </div>
        <div className="meta" style={{ fontSize: 'var(--text-xs)' }}>
          {active ? 'Practise today to keep it going' : 'Speak today to start a new streak'}
        </div>
      </div>
      {longestLen !== undefined && longestLen > 0 && (
        <div className="meta" style={{ fontSize: 'var(--text-xs)', textAlign: 'right' }}>
          Best<br /><span className="num" style={{ color: 'var(--text-primary)' }}>{longestLen}</span>
        </div>
      )}
    </div>
  )
}
