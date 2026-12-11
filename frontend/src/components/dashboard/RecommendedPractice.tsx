import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, FileText, MessageCircle, PenLine } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { getGrammarWeaknesses } from '../../services/api'
import type { GrammarWeakness } from '../../types'

interface Props {
  studentId: string
  /** Weak areas from the learning profile / skill scores, most important first. */
  focusAreas?: string[]
}

interface Rec {
  key: string
  icon: LucideIcon
  title: string
  detail: string
  to: string
  primary?: boolean
}

const pretty = (s: string) => s.replace(/_/g, ' ')

/** "AI coach" recommendations: grammar focus, a speaking focus, and exam practice. */
export function RecommendedPractice({ studentId, focusAreas = [] }: Props) {
  const navigate = useNavigate()
  const { data: weaknesses } = useQuery<GrammarWeakness[]>({
    queryKey: ['grammar-weaknesses', studentId],
    queryFn: () => getGrammarWeaknesses(studentId) as Promise<GrammarWeakness[]>,
    enabled: !!studentId,
    staleTime: 5 * 60 * 1000,
  })

  const top = weaknesses?.[0]
  const recs: Rec[] = []
  if (top) {
    recs.push({
      key: 'grammar', icon: PenLine, primary: true, to: '/practice/grammar',
      title: `Practise ${pretty(top.category)}`,
      detail: `A recurring slip — seen in ${top.times_seen} session${top.times_seen !== 1 ? 's' : ''}. Five quick exercises.`,
    })
  }
  recs.push(focusAreas[0]
    ? {
      key: 'speak', icon: MessageCircle, to: '/playground',
      title: `Talk it through: ${pretty(focusAreas[0])}`,
      detail: 'A relaxed free-talk session is the fastest way to build this up.',
    }
    : {
      key: 'speak', icon: MessageCircle, to: '/playground',
      title: 'Warm up with free talk',
      detail: 'Pick any topic and speak for five minutes — no scoring pressure.',
    })
  recs.push({
    key: 'mock', icon: FileText, to: '/mock-test',
    title: 'Check your band with a mock test',
    detail: 'Full three-part IELTS speaking simulation with examiner-style feedback.',
  })

  return (
    <section>
      <div className="section-head">
        <h3 className="section-title">From your coach</h3>
        {!top && <span className="meta">Grammar picks unlock after a few sessions</span>}
      </div>
      <ul className="row-list">
        {recs.map(({ key, icon: Icon, title, detail, to, primary }) => (
          <li key={key}>
            <button className="row" onClick={() => navigate(to)}>
              <span className={`icon-tile${primary ? ' icon-tile-gold' : ''}`}><Icon size={18} strokeWidth={1.5} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--text-base)', fontWeight: 500, color: 'var(--text-primary)' }}>
                  {title}
                </span>
                <span className="meta" style={{ display: 'block', marginTop: 2 }}>{detail}</span>
              </span>
              <ArrowRight size={16} strokeWidth={1.5} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
