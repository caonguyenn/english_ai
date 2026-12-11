import type { LucideIcon } from 'lucide-react';
import { Mascot } from '../mascot/Mascot';

/** Flat decorative spot illustrations in the brand palette. All aria-hidden. */

export function BookStack({ size = 120 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden>
      <rect x={18} y={78} width={84} height={18} rx={4} fill="#F6A54A" />
      <rect x={18} y={78} width={10} height={18} rx={2} fill="#FFF8EF" opacity={0.6} />
      <rect x={26} y={58} width={74} height={20} rx={4} fill="#8BD6AE" transform="rotate(-4 63 68)" />
      <rect x={22} y={38} width={78} height={20} rx={4} fill="#FFD45C" transform="rotate(3 61 48)" />
      <rect x={30} y={44} width={40} height={4} rx={2} fill="#202B50" opacity={0.25} transform="rotate(3 61 48)" />
      <path d="M60 14 Q66 26 78 28 Q66 30 60 42 Q54 30 42 28 Q54 26 60 14Z" fill="#FFF8EF" />
    </svg>
  );
}

/** Mascot on a summit with a flag — "your learning path". */
export function SummitMascot({ size = 180 }: { size?: number }) {
  return (
    <div aria-hidden style={{ position: 'relative', width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 180 180" style={{ position: 'absolute', inset: 0 }}>
        <path d="M0 180 L70 70 L104 112 L124 90 L180 180 Z" fill="#B9A2F3" />
        <path d="M70 70 L84 92 L74 88 L64 98 L58 88 Z" fill="#FFF8EF" />
        <path d="M30 180 L96 108 L150 180 Z" fill="#7650C9" />
        <line x1={128} y1={30} x2={128} y2={92} stroke="#202B50" strokeWidth={3} strokeLinecap="round" />
        <path d="M129 32 L156 40 L129 50 Z" fill="#F6A54A" />
      </svg>
      <div style={{ position: 'absolute', left: size * 0.14, top: -size * 0.05 }}>
        <Mascot expression="celebrating" size={size * 0.5} />
      </div>
    </div>
  );
}

const BLOB = 'M60 6 C88 6 112 26 112 56 C112 88 90 112 58 112 C28 112 8 92 8 62 C8 30 30 6 60 6Z';

/** Topic spot: soft blob in the topic colour + large line icon + sparkle. */
export function TopicIllustration({ icon: Icon, color, size = 96 }: { icon: LucideIcon; color: string; size?: number }) {
  return (
    <div aria-hidden style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox="0 0 120 120" style={{ position: 'absolute', inset: 0 }}>
        <path d={BLOB} fill={color} opacity={0.55} />
        <circle cx={96} cy={22} r={7} fill="#FFD45C" />
        <circle cx={18} cy={98} r={4} fill="#7650C9" opacity={0.5} />
      </svg>
      <Icon size={size * 0.46} strokeWidth={1.6} color="#202B50"
        style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }} />
    </div>
  );
}
