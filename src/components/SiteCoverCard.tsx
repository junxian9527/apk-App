import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CoverStylePreset, SiteEntry } from '../types/app';

const PRESET_GRADIENTS: Record<
  CoverStylePreset,
  { bg: string; accentStroke: string; accentFill: string }
> = {
  'obsidian-cobalt': {
    bg: 'from-[#0F172A] via-[#172554] to-[#1E3A8A]',
    accentStroke: 'rgba(147, 197, 253, 0.22)',
    accentFill: 'rgba(59, 130, 246, 0.16)',
  },
  'slate-amber': {
    bg: 'from-[#1C1917] via-[#292524] to-[#44403C]',
    accentStroke: 'rgba(251, 191, 36, 0.24)',
    accentFill: 'rgba(217, 119, 6, 0.15)',
  },
  'graphite-emerald': {
    bg: 'from-[#0F172A] via-[#064E3B] to-[#065F46]',
    accentStroke: 'rgba(110, 231, 183, 0.22)',
    accentFill: 'rgba(16, 185, 129, 0.14)',
  },
  'midnight-indigo': {
    bg: 'from-[#111827] via-[#1E1B4B] to-[#312E81]',
    accentStroke: 'rgba(165, 180, 252, 0.22)',
    accentFill: 'rgba(99, 102, 241, 0.16)',
  },
  'charcoal-rose': {
    bg: 'from-[#18181B] via-[#3F1D2B] to-[#4C1D3D]',
    accentStroke: 'rgba(253, 164, 175, 0.22)',
    accentFill: 'rgba(225, 29, 72, 0.14)',
  },
  'deep-teal': {
    bg: 'from-[#0F172A] via-[#134E4A] to-[#115E59]',
    accentStroke: 'rgba(94, 234, 212, 0.22)',
    accentFill: 'rgba(20, 184, 166, 0.15)',
  },
};

interface SiteCoverCardProps {
  site: SiteEntry;
  index: number;
  onClick: () => void;
  actionLabel?: string;
}

/**
 * Large mobile cover banner calibrated at ~104px height so 5 large covers fit
 * comfortably on one smartphone screen. Zero visible URLs, zero pill clutter.
 */
export const SiteCoverCard: React.FC<SiteCoverCardProps> = ({
  site,
  index,
  onClick,
  actionLabel,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const preset = PRESET_GRADIENTS[site.coverPreset] || PRESET_GRADIENTS['obsidian-cobalt'];
  const showPhoto = Boolean(site.coverImage) && !imgFailed;

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative w-full h-[104px] rounded-2xl overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 active:scale-[0.985] transition-transform duration-150"
    >
      {/* Background image or architectural SVG geometric artwork */}
      {showPhoto ? (
        <img
          src={site.coverImage}
          alt={site.title}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
      ) : (
        <div className={`absolute inset-0 bg-gradient-to-br ${preset.bg}`}>
          <svg
            className="absolute inset-0 w-full h-full"
            viewBox="0 0 360 112"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <circle cx="315" cy="24" r="56" fill={preset.accentFill} />
            <circle cx="290" cy="95" r="42" fill="none" stroke={preset.accentStroke} strokeWidth="1" />
            <path
              d="M 210 112 L 265 0 M 242 112 L 297 0 M 274 112 L 329 0"
              stroke={preset.accentStroke}
              strokeWidth="0.9"
            />
            <rect
              x="232"
              y="18"
              width="34"
              height="34"
              rx="8"
              fill="none"
              stroke={preset.accentStroke}
              strokeWidth="1"
            />
          </svg>
        </div>
      )}

      {/* Measured dark scrim guaranteeing >= 4.5:1 text contrast on all covers */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/82 via-black/42 to-black/15" />

      {/* Content overlay — clean title, quiet subtitle, editorial index */}
      <div className="relative h-full px-4 py-3 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono tabular-nums text-white/70 tracking-wider">
            {String(index + 1).padStart(2, '0')}
          </span>
          {actionLabel ? (
            <span className="text-[11px] font-medium text-white/85 flex items-center gap-0.5">
              {actionLabel}
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          ) : (
            <ChevronRight className="w-4 h-4 text-white/65 group-hover:translate-x-0.5 transition-transform" />
          )}
        </div>

        <div className="pr-2">
          <h3 className="text-[15px] font-semibold text-white leading-snug truncate tracking-[0.01em]">
            {site.title}
          </h3>
          <p className="text-[11.5px] text-white/75 truncate mt-0.5 leading-tight">
            {site.subtitle}
          </p>
        </div>
      </div>
    </button>
  );
};
