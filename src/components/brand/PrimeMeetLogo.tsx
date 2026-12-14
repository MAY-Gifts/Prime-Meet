interface PrimeMeetLogoProps {
  variant?: 'full' | 'mark';
  size?: 'sm' | 'md' | 'lg';
  showAttribution?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  sm: {
    box: 'h-8 w-8',
    title: 'text-base',
    sub: 'text-[10px]',
  },
  md: {
    box: 'h-9 w-9',
    title: 'text-lg',
    sub: 'text-[10px]',
  },
  lg: {
    box: 'h-11 w-11',
    title: 'text-xl',
    sub: 'text-[11px]',
  },
} as const;

export function PrimeMeetLogo({
  variant = 'full',
  size = 'sm',
  showAttribution = false,
  className = '',
}: PrimeMeetLogoProps) {
  const dims = SIZE_CLASSES[size];

  const mark = (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${dims.box} shrink-0 rounded-xl shadow-xs`}
    >
      <defs>
        <linearGradient id="pm-logo-bg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#1E1B4B" />
        </linearGradient>
        <linearGradient id="pm-logo-accent" x1="20" y1="26" x2="44" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#4F46E5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#pm-logo-bg)" />
      <rect x="13" y="16" width="38" height="35" rx="9" stroke="#F1F5F9" strokeWidth="3.2" />
      <path d="M22 11.5V19M42 11.5V19" stroke="#818CF8" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M14.5 26H49.5" stroke="#475569" strokeWidth="2.4" />
      <circle cx="32" cy="38.5" r="7.5" fill="url(#pm-logo-accent)" />
      <path
        d="M32 34.5V38.8L35 40.6"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (variant === 'mark') {
    return <span className={`inline-flex items-center ${className}`}>{mark}</span>;
  }

  return (
    <span className={`inline-flex items-center gap-2.5 overflow-hidden ${className}`}>
      {mark}
      <span className="min-w-0">
        <span
          className={`block truncate font-display font-bold tracking-tight text-slate-900 dark:text-white ${dims.title}`}
        >
          PrimeMeet
        </span>
        {showAttribution && (
          <span
            className={`block truncate font-medium text-slate-500 dark:text-slate-400 ${dims.sub}`}
          >
            by KOASTA Technologies
          </span>
        )}
      </span>
    </span>
  );
}
