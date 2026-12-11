import { useRef, useEffect } from 'react'
import gsap from 'gsap'

interface Props {
  totalWords: number
  masteredWords: number
}

export function VocabularyGrowthWidget({ totalWords, masteredWords }: Props) {
  const countRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const el = countRef.current
    if (!el) return
    // Tween a proxy, not el.textContent: reverting a textContent tween wrote the stale value back over React's.
    const counter = { v: 0 }
    const ctx = gsap.context(() => {
      gsap.to(counter, {
        v: totalWords, duration: 1.2, ease: 'power2.out',
        onUpdate: () => { el.textContent = String(Math.round(counter.v)) },
      })
    })
    return () => ctx.revert()
  }, [totalWords])

  const masteryPct = totalWords > 0 ? Math.round((masteredWords / totalWords) * 100) : 0

  return (
    <section>
      <div className="eyebrow" style={{ marginBottom: 12 }}>Vocabulary</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span ref={countRef} className="display-md num">{totalWords}</span>
        <span className="meta">words in use</span>
      </div>
      <div className="progress" style={{ marginTop: 12 }}>
        <div className="progress-fill" style={{ width: `${masteryPct}%`, background: 'var(--skill-vocabulary)' }} />
      </div>
      <div className="meta" style={{ marginTop: 8, fontSize: 'var(--text-xs)' }}>
        {masteredWords} mastered · {masteryPct}%
      </div>
    </section>
  )
}
