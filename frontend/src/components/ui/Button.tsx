import type { ButtonHTMLAttributes } from 'react';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'yellow' | 'ghost' | 'light';
  size?: 'sm' | 'md' | 'lg';
}

/** Pill button. Primary = purple, yellow = CTA on purple surfaces, ghost = outline. */
export function Button({ variant = 'primary', size = 'md', className = '', type = 'button', ...rest }: Props) {
  const sizeClass = size === 'md' ? '' : ` btn-${size}`;
  return <button type={type} className={`btn btn-${variant}${sizeClass} ${className}`.trim()} {...rest} />;
}
