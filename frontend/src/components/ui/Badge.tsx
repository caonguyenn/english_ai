import type { HTMLAttributes } from 'react';

interface Props extends HTMLAttributes<HTMLSpanElement> {
  tone?: 'neutral' | 'accent' | 'yellow' | 'mint';
}

export function Badge({ tone = 'neutral', className = '', ...rest }: Props) {
  return <span className={`badge${tone === 'neutral' ? '' : ` badge-${tone}`} ${className}`.trim()} {...rest} />;
}
