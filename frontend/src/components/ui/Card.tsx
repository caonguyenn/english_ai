import type { HTMLAttributes } from 'react';

export type CardTone = 'default' | 'accent' | 'brand' | 'purple' | 'yellow' | 'mint' | 'pink' | 'blue' | 'orange';

interface Props extends HTMLAttributes<HTMLElement> {
  tone?: CardTone;
  as?: 'div' | 'section' | 'article';
}

const TONE_CLASS: Record<CardTone, string> = {
  default: 'card', accent: 'card card-accent', brand: 'card card-brand',
  purple: 'card card-tint tint-purple', yellow: 'card card-tint tint-yellow', mint: 'card card-tint tint-mint',
  pink: 'card card-tint tint-pink', blue: 'card card-tint tint-blue', orange: 'card card-tint tint-orange',
};

/** One surface level — do not nest Cards. */
export function Card({ tone = 'default', as: Tag = 'div', className = '', ...rest }: Props) {
  return <Tag className={`${TONE_CLASS[tone]} ${className}`.trim()} {...rest} />;
}
