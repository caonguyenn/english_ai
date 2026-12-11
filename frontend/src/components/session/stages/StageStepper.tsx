interface Props {
  stage: 1 | 2 | 3 | 4
}

const STAGES = ['Vocabulary', 'Grammar', 'Speaking', 'Feedback']

export function StageStepper({ stage }: Props) {
  return (
    <div style={{ display: 'flex', gap: 0, borderRadius: 8, overflow: 'hidden', marginBottom: 20 }}>
      {STAGES.map((label, i) => {
        const stageNum = i + 1
        const isActive = stageNum === stage
        const isDone = stageNum < stage
        return (
          <div
            key={label}
            style={{
              flex: 1,
              padding: '10px 4px',
              textAlign: 'center',
              fontSize: 13,
              fontWeight: isActive ? 700 : 400,
              background: isActive ? 'var(--accent)' : isDone ? 'var(--accent-soft)' : 'var(--bg-elevated)',
              color: isActive ? 'var(--on-accent)' : isDone ? 'var(--accent)' : 'var(--text-muted)',
            }}
          >
            {isDone ? '✓ ' : ''}{label}
          </div>
        )
      })}
    </div>
  )
}
