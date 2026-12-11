interface Props {
  /** 0–100 */
  value: number;
  /** Accessible name, e.g. "Module XP". */
  label: string;
  color?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function Progress({ value, label, color, size = 'md', className = '' }: Props) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`progress${size === 'sm' ? ' progress-sm' : ''} ${className}`.trim()}
      role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}
    >
      <div className="progress-fill" style={{ width: `${v}%`, ...(color ? { background: color } : {}) }} />
    </div>
  );
}
