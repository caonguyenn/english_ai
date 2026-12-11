import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, FileText, MessageCircle, PenLine } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { getGrammarWeaknesses } from '../../services/api'
import type { GrammarWeakness } from '../../types'
import { Card } from '../ui/Card'
import { Button } from '../ui/Button'
import { Mascot } from '../mascot/Mascot'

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
}

const pretty = (s: string) => s.replace(/_/g, ' ')

/** AI coach card: top recommendation as the coach's message, the rest as quick links. */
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
      key: 'grammar', icon: PenLine, to: '/practice/grammar',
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

  const [first, ...rest] = recs

  return (
    <Card tone="purple" as="section" style={{ padding: 24, height: '100%', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <Mascot expression="thinking" size={84} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="eyebrow eyebrow-accent" style={{ marginBottom: 4 }}>Your AI coach</div>
          <h3 className="display-sm" style={{ fontSize: '1.25rem', marginBottom: 6 }}>{first.title}</h3>
          <p className="meta">{first.detail}</p>
        </div>
      </div>
      <div><Button onClick={() => navigate(first.to)}>Practice now <ArrowRight size={16} /></Button></div>
      <ul className="row-list" style={{ marginTop: 'auto' }}>
        {rest.map(({ key, icon: Icon, title, to }) => (
          <li key={key}>
            <button className="row" style={{ padding: '10px 4px' }} onClick={() => navigate(to)}>
              <span className="icon-tile" style={{ width: 32, height: 32, borderRadius: 10, background: 'var(--bg-surface)' }}><Icon size={16} /></span>
              <span style={{ flex: 1, fontSize: 'var(--text-sm)', fontWeight: 500 }}>{title}</span>
              <ArrowRight size={14} style={{ color: 'var(--text-muted)' }} />
            </button>
          </li>
        ))}
      </ul>
      {!top && <p className="meta" style={{ fontSize: 'var(--text-xs)' }}>Grammar picks unlock after a few sessions.</p>}
    </Card>
  )
}
