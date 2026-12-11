import { useRef, useEffect } from 'react'
import gsap from 'gsap'

interface Props {
  title: string
  description?: string
  earned: boolean
  earnedAt?: string
}

export function AchievementBadge({ title, description, earned, earnedAt }: Props) {
  const badgeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!earned) return
    const ctx = gsap.context(() => {
      gsap.from(badgeRef.current, { scale: 0.6, opacity: 0, duration: 0.5, ease: 'back.out(1.7)' })
    })
    return () => ctx.revert()
  }, [earned])

  return (
    <div
      ref={badgeRef}
      className="achievement-badge"
      style={{
        opacity: earned ? 1 : 0.45,
        border: earned ? '1px solid var(--border-gold)' : '1px dashed var(--border-default)',
        borderRadius: 'var(--radius-md)',
        padding: '10px 14px',
        minWidth: 140,
        flex: '1 1 140px',
      }}
    >
      <div style={{ fontWeight: 500, fontSize: 'var(--text-sm)', color: earned ? 'var(--accent-gold)' : 'var(--text-primary)' }}>{title}</div>
      {description && <div className="meta" style={{ fontSize: 'var(--text-xs)' }}>{description}</div>}
      {earned && earnedAt && (
        <div style={{ fontSize: 10, opacity: 0.5, marginTop: 4 }}>
          Earned {new Date(earnedAt).toLocaleDateString()}
        </div>
      )}
    </div>
  )
}
