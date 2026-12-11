import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';

export type MascotExpression =
  | 'happy' | 'thinking' | 'listening' | 'speaking' | 'excited' | 'celebrating' | 'learning' | 'encouraging';

interface Props {
  expression?: MascotExpression;
  size?: number;
  /** Set when the mascot conveys state (e.g. "Coach is listening"); otherwise decorative. */
  label?: string;
  /** Gentle idle/state motion. Always off under prefers-reduced-motion. */
  animate?: boolean;
  className?: string;
}

const PURPLE = '#7650C9';
const PURPLE_DARK = '#5B3AAE';
const CREAM = '#FFF8EF';
const NAVY = '#202B50';
const PINK = '#F5B9DB';
const YELLOW = '#FFD45C';

/** A 4-point sparkle centred on (x, y). */
const sparkle = (x: number, y: number, r: number) =>
  `M${x} ${y - r} Q${x + r * 0.22} ${y - r * 0.22} ${x + r} ${y} Q${x + r * 0.22} ${y + r * 0.22} ${x} ${y + r} ` +
  `Q${x - r * 0.22} ${y + r * 0.22} ${x - r} ${y} Q${x - r * 0.22} ${y - r * 0.22} ${x} ${y - r}Z`;

function Eyes({ expression }: { expression: MascotExpression }) {
  const closed = (cx: number) => <path d={`M${cx - 7} 86 Q${cx} 77 ${cx + 7} 86`} stroke={NAVY} strokeWidth={3.2} fill="none" strokeLinecap="round" />;
  const open = (cx: number, dx = 0, dy = 0) => (
    <g>
      <ellipse cx={cx + dx} cy={84 + dy} rx={6.5} ry={8} fill={NAVY} />
      <circle cx={cx + dx + 2.2} cy={81 + dy} r={2.3} fill="#fff" />
    </g>
  );
  if (expression === 'celebrating') return <>{closed(66)}{closed(94)}</>;
  if (expression === 'encouraging') return <>{open(66)}{closed(94)}</>;
  if (expression === 'thinking') return <>{open(66, 2, -3)}{open(94, 2, -3)}</>;
  if (expression === 'learning') return <>{open(66, 0, 3)}{open(94, 0, 3)}</>;
  return <>{open(66)}{open(94)}</>;
}

function Mouth({ expression }: { expression: MascotExpression }) {
  switch (expression) {
    case 'speaking':
      return (
        <g data-part="mouth" style={{ transformOrigin: '80px 104px', transformBox: 'view-box' }}>
          <ellipse cx={80} cy={106} rx={6.5} ry={5.5} fill={NAVY} />
          <ellipse cx={80} cy={109} rx={3.8} ry={2.2} fill={PINK} />
        </g>
      );
    case 'excited':
    case 'celebrating':
      return (
        <g>
          <path d="M69 101 Q80 118 91 101 Z" fill={NAVY} />
          <path d="M74 108 Q80 113 86 108 Q80 106 74 108Z" fill={PINK} />
        </g>
      );
    case 'thinking':
      return <ellipse cx={84} cy={106} rx={3.4} ry={3} fill={NAVY} />;
    default:
      return <path d="M72 102 Q80 110 88 102" stroke={NAVY} strokeWidth={2.6} fill="none" strokeLinecap="round" />;
  }
}

function Extras({ expression }: { expression: MascotExpression }) {
  if (expression === 'thinking') {
    return (
      <g data-part="fx">
        <text x={138} y={44} fontFamily="Fraunces, Georgia, serif" fontWeight={700} fontSize={34} fill={PURPLE}>?</text>
      </g>
    );
  }
  if (expression === 'excited') {
    return <g data-part="fx" fill={YELLOW}><path d={sparkle(30, 44, 7)} /><path d={sparkle(140, 36, 6)} /></g>;
  }
  if (expression === 'celebrating') {
    return (
      <g data-part="fx" fill={YELLOW}>
        <path d={sparkle(22, 40, 9)} /><path d={sparkle(140, 46, 8)} />
        <path d={sparkle(26, 118, 6)} /><path d={sparkle(142, 108, 7)} />
      </g>
    );
  }
  if (expression === 'encouraging') {
    return <g data-part="fx" fill={YELLOW}><path d={sparkle(136, 40, 9)} /></g>;
  }
  return null;
}

/**
 * The EnglishAI coach. Original character: purple body, cream face mask, large pointed ears,
 * signature curled tuft. Geometry is fixed — expressions only swap eyes, mouth, ear tilt and props.
 */
export function Mascot({ expression = 'happy', size = 96, label, animate = true, className }: Props) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!animate || !ref.current) return;
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const q = gsap.utils.selector(ref);
      gsap.to(q('[data-part="body"]'), { y: -2.5, duration: 1.8, repeat: -1, yoyo: true, ease: 'sine.inOut' });
      if (expression === 'speaking') {
        gsap.fromTo(q('[data-part="mouth"]'), { scaleY: 0.45 }, { scaleY: 1, duration: 0.18, repeat: -1, yoyo: true, ease: 'sine.inOut' });
      }
      if (expression === 'listening') {
        gsap.fromTo(q('[data-part="waves"] path'), { opacity: 0.15 }, { opacity: 0.9, duration: 0.7, stagger: 0.2, repeat: -1, yoyo: true });
      }
      if (expression === 'excited') {
        gsap.fromTo(q('[data-part="wave"]'), { rotate: -8 }, { rotate: 10, duration: 0.35, repeat: -1, yoyo: true, ease: 'sine.inOut' });
      }
      if (expression === 'celebrating' || expression === 'encouraging' || expression === 'excited') {
        gsap.fromTo(q('[data-part="fx"] path'), { scale: 0.7, transformOrigin: 'center' }, { scale: 1.1, duration: 0.6, stagger: 0.15, repeat: -1, yoyo: true, ease: 'sine.inOut' });
      }
    }, ref);
    return () => mm.revert();
  }, [expression, animate]);

  const listening = expression === 'listening';

  return (
    <svg
      ref={ref}
      width={size} height={size} viewBox="0 0 160 160" className={className}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <g data-part="body">
        {/* tail */}
        <path d="M104 138 C132 140 144 116 130 100 C128 118 118 128 102 130 Z" fill={PURPLE} />
        <path d="M130 100 C142 108 140 124 132 130 C134 118 132 108 130 100Z" fill={CREAM} />
        {/* body + belly + paws */}
        <ellipse cx={80} cy={134} rx={31} ry={22} fill={PURPLE} />
        <ellipse cx={80} cy={139} rx={18} ry={14} fill={CREAM} />
        <ellipse cx={64} cy={153} rx={9} ry={5} fill={PURPLE_DARK} />
        <ellipse cx={96} cy={153} rx={9} ry={5} fill={PURPLE_DARK} />
        {/* ears (right one tilts when listening) */}
        <g>
          <path d="M44 74 C34 52 26 26 28 8 C46 18 66 34 76 50 Z" fill={PURPLE} />
          <path d="M48 64 C42 48 38 32 38 20 C50 30 60 40 66 50 Z" fill={PINK} />
        </g>
        <g transform={listening ? 'rotate(14 104 56)' : undefined}>
          <path d="M116 74 C126 52 134 26 132 8 C114 18 94 34 84 50 Z" fill={PURPLE} />
          <path d="M112 64 C118 48 122 32 122 20 C110 30 100 40 94 50 Z" fill={PINK} />
        </g>
        {/* head + face mask */}
        <ellipse cx={80} cy={80} rx={46} ry={40} fill={PURPLE} />
        <path d="M46 86 C46 64 70 60 80 72 C90 60 114 64 114 86 C114 106 98 118 80 118 C62 118 46 106 46 86 Z" fill={CREAM} />
        {/* signature tuft */}
        <path d="M78 44 C66 30 72 12 90 10 C82 16 82 24 90 30 C94 22 102 20 108 24 C98 26 96 36 90 42 C86 46 81 46 78 44 Z" fill={PURPLE_DARK} />
        {/* cheeks, nose */}
        <ellipse cx={57} cy={99} rx={6.5} ry={3.6} fill={PINK} opacity={0.85} />
        <ellipse cx={103} cy={99} rx={6.5} ry={3.6} fill={PINK} opacity={0.85} />
        <path d="M75.5 93.5 Q80 91 84.5 93.5 Q82.5 98.5 80 98.5 Q77.5 98.5 75.5 93.5 Z" fill={NAVY} />
        <Eyes expression={expression} />
        <Mouth expression={expression} />
        {expression === 'excited' && (
          <g data-part="wave" style={{ transformOrigin: '110px 128px', transformBox: 'view-box' }}>
            <path d="M106 124 C120 116 132 104 138 88" stroke={PURPLE} strokeWidth={12} strokeLinecap="round" fill="none" />
            <circle cx={139} cy={84} r={9.5} fill={PURPLE_DARK} />
          </g>
        )}
        {expression === 'learning' && (
          <g>
            <path d="M52 124 L80 130 L80 152 L52 146 Z" fill={YELLOW} stroke={NAVY} strokeWidth={2.5} strokeLinejoin="round" />
            <path d="M108 124 L80 130 L80 152 L108 146 Z" fill="#FFE79A" stroke={NAVY} strokeWidth={2.5} strokeLinejoin="round" />
            <ellipse cx={56} cy={140} rx={7} ry={6} fill={PURPLE_DARK} /><ellipse cx={104} cy={140} rx={7} ry={6} fill={PURPLE_DARK} />
          </g>
        )}
        {listening && (
          <>
            {/* headphones */}
            <path d="M38 82 Q80 -6 122 82" stroke={NAVY} strokeWidth={6} fill="none" strokeLinecap="round" />
            <rect x={28} y={72} width={16} height={26} rx={7} fill={YELLOW} stroke={NAVY} strokeWidth={3} />
            <rect x={116} y={72} width={16} height={26} rx={7} fill={YELLOW} stroke={NAVY} strokeWidth={3} />
            <g data-part="waves" stroke={PURPLE} strokeWidth={3} fill="none" strokeLinecap="round">
              <path d="M140 76 Q146 85 140 94" /><path d="M148 70 Q157 85 148 100" />
            </g>
          </>
        )}
      </g>
      <Extras expression={expression} />
    </svg>
  );
}
