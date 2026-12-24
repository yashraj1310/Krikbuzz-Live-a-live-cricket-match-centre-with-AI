import { memo } from 'react';
import type { PlayerRole } from '@krikbuzz/shared';

interface PlayerVisualProps {
  name: string;
  teamShortName: string;
  teamColorHex: string;
  role: PlayerRole;
  jerseyNumber: number | null;
  battingOrder: number;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayerVisualProps['size']>, string> = {
  sm: 'h-10 w-10 rounded-xl text-xs',
  md: 'h-14 w-14 rounded-2xl text-sm',
  lg: 'h-20 w-20 rounded-2xl text-lg',
  hero: 'h-32 w-32 rounded-3xl text-2xl sm:h-40 sm:w-40',
};

const TEAM_ACCENT: Record<string, { secondary: string; badge: string }> = {
  IND: { secondary: '#f97316', badge: '#38bdf8' },
  AUS: { secondary: '#facc15', badge: '#15803d' },
  ENG: { secondary: '#ef4444', badge: '#1d4ed8' },
  SA: { secondary: '#facc15', badge: '#047857' },
};

function getInitials(name: string): string {
  const parts = name.split(/[\s.]+/).filter(Boolean);
  if (parts.length === 0) return 'KB';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function getRoleCode(role: PlayerRole): string {
  switch (role) {
    case 'batter':
      return 'BAT';
    case 'bowler':
      return 'BWL';
    case 'allrounder':
      return 'ALL';
    case 'keeper':
      return 'WK';
  }
}

export const PlayerVisual = memo(function PlayerVisual({
  name,
  teamShortName,
  teamColorHex,
  role,
  jerseyNumber,
  battingOrder,
  size = 'md',
  className = '',
}: PlayerVisualProps) {
  const accent = TEAM_ACCENT[teamShortName.toUpperCase()] ?? {
    secondary: '#10b981',
    badge: '#0f172a',
  };
  const numberLabel = jerseyNumber ?? battingOrder;
  const initials = getInitials(name);
  const roleCode = getRoleCode(role);

  return (
    <div
      className={`relative shrink-0 overflow-hidden border border-white/20 shadow-md select-none ${SIZE_CLASSES[size]} ${className}`}
      style={{
        background: `linear-gradient(145deg, ${teamColorHex} 0%, #0b1623 100%)`,
      }}
      aria-hidden="true"
    >
      {/* Jersey diagonal sash + silhouette SVG rendered cleanly with zero network requests */}
      <svg
        viewBox="0 0 120 120"
        className="h-full w-full"
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <polygon points="0,120 75,0 105,0 32,120" fill={accent.secondary} fillOpacity="0.2" />
        <polygon points="10,120 82,0 88,0 16,120" fill="#ffffff" fillOpacity="0.12" />

        {/* Stylized cricketer bust silhouette */}
        <circle cx="60" cy="40" r="18" fill="#ffffff" fillOpacity="0.22" />
        <path
          d="M24 114 C26 84 42 72 60 72 C78 72 94 84 96 114 Z"
          fill="#ffffff"
          fillOpacity="0.18"
        />

        {/* Collar trim */}
        <path
          d="M46 74 L60 85 L74 74"
          fill="none"
          stroke={accent.secondary}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <span className="tabular-nums absolute top-1.5 left-2 font-mono text-[10px] font-black tracking-tight text-white/85 drop-shadow">
        #{numberLabel}
      </span>

      <span className="absolute right-1.5 bottom-1.5 rounded bg-black/50 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wider text-white">
        {size === 'sm' ? initials : roleCode}
      </span>

      {size !== 'sm' && (
        <span className="absolute inset-0 flex items-center justify-center font-black tracking-tight text-white drop-shadow-md">
          {initials}
        </span>
      )}
    </div>
  );
});
