import { useId } from 'react';
import { cn } from '../../lib/cn.js';

/**
 * 3D metallic obsidian/chrome digital folder icon inspired by brushed hardware UI.
 * Uses unique gradient IDs per instance so multiple folders render cleanly together.
 */
export function DigitalFolderIcon({ className, accent = '#ff4d2e', size = 'md', showDot = false }) {
  const uid = useId().replace(/:/g, '');
  const backBody = `folder-back-${uid}`;
  const backRim = `folder-back-rim-${uid}`;
  const frontBody = `folder-front-${uid}`;
  const frontRim = `folder-front-rim-${uid}`;
  const cavity = `folder-cavity-${uid}`;
  const sheen = `folder-sheen-${uid}`;
  const shadow = `folder-shadow-${uid}`;
  const dims = size === 'lg' ? 'h-24 w-28' : size === 'sm' ? 'h-12 w-14' : 'h-[76px] w-[88px]';

  return (
    <span className={cn('group/folder relative inline-flex select-none items-center justify-center', dims, className)} aria-hidden="true">
      <svg viewBox="0 0 120 100" fill="none" xmlns="http://www.w3.org/2000/svg" className="size-full overflow-visible drop-shadow-[0_12px_18px_rgba(0,0,0,0.68)]">
        <defs>
          <linearGradient id={backBody} x1="12" y1="8" x2="96" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b3d42" />
            <stop offset="45%" stopColor="#17181b" />
            <stop offset="100%" stopColor="#09090b" />
          </linearGradient>
          <linearGradient id={backRim} x1="8" y1="6" x2="104" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
            <stop offset="22%" stopColor="#9ca3af" stopOpacity="0.8" />
            <stop offset="48%" stopColor="#27272a" stopOpacity="0.7" />
            <stop offset="76%" stopColor="#f4f4f5" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#52525b" stopOpacity="0.6" />
          </linearGradient>
          <linearGradient id={cavity} x1="56" y1="22" x2="56" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#050506" />
            <stop offset="65%" stopColor="#141418" />
            <stop offset="100%" stopColor="#070709" />
          </linearGradient>
          <linearGradient id={frontBody} x1="18" y1="22" x2="112" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2d2f34" />
            <stop offset="28%" stopColor="#141518" />
            <stop offset="68%" stopColor="#1f2024" />
            <stop offset="100%" stopColor="#34363c" />
          </linearGradient>
          <linearGradient id={frontRim} x1="16" y1="18" x2="114" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
            <stop offset="18%" stopColor="#a1a1aa" stopOpacity="0.75" />
            <stop offset="46%" stopColor="#18181b" stopOpacity="0.6" />
            <stop offset="72%" stopColor="#e4e4e7" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#71717a" stopOpacity="0.7" />
          </linearGradient>
          <linearGradient id={sheen} x1="22" y1="30" x2="96" y2="84" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="28%" stopColor="#ffffff" stopOpacity="0.04" />
            <stop offset="62%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.16" />
          </linearGradient>
          <radialGradient id={shadow} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ground contact shadow */}
        <ellipse cx="62" cy="91" rx="46" ry="6" fill={`url(#${shadow})`} />

        {/* Back metallic folder shell with top-left raised tab */}
        <path
          d="M14 21C14 14.37 19.37 9 26 9H44.2C47.65 9 50.92 10.48 53.2 13.07L57.1 17.5C58.81 19.44 61.27 20.55 63.86 20.55H91C97.63 20.55 103 25.92 103 32.55V72.5C103 79.13 97.63 84.5 91 84.5H26C19.37 84.5 14 79.13 14 72.5V21Z"
          fill={`url(#${backBody})`}
          stroke={`url(#${backRim})`}
          strokeWidth="2.4"
        />

        {/* Inner dark metallic cavity & recessed file rim */}
        <path
          d="M20 31C20 26.58 23.58 23 28 23H91C95.42 23 99 26.58 99 31V70H20V31Z"
          fill={`url(#${cavity})`}
        />
        <path
          d="M26 27.5H88C91.59 27.5 94.5 30.41 94.5 34V36H23V30.5C23 28.84 24.34 27.5 26 27.5Z"
          fill="#d4d4d8"
          fillOpacity="0.16"
          stroke="#ffffff"
          strokeOpacity="0.18"
          strokeWidth="0.7"
        />

        {/* Angled front metallic plate — tilts subtly open on hover */}
        <g className="origin-[20px_84px] transition-transform duration-300 ease-out group-hover/folder:-rotate-[4deg] group-hover/folder:translate-y-[1px]">
          <path
            d="M24 34C24 27.92 28.92 23 35 23H57.5C60.7 23 63.76 24.34 65.94 26.7L68.45 29.42C70.16 31.27 72.56 32.33 75.08 32.33H100C106.08 32.33 111 37.25 111 43.33V72.8C111 79.43 105.63 84.8 99 84.8H30C24.48 84.8 20 80.32 20 74.8L24 34Z"
            fill={`url(#${frontBody})`}
            stroke={`url(#${frontRim})`}
            strokeWidth="2.5"
          />
          {/* Brushed diagonal specular sheen */}
          <path
            d="M27.5 35.5C27.5 30.8 31.3 27 36 27H56.6C59 27 61.2 28 62.8 29.7L65.4 32.5C67.5 34.8 70.5 36.1 73.7 36.1H98.5C103.2 36.1 107 39.9 107 44.6V72.2C107 76.9 103.2 80.7 98.5 80.7H31.5C27.4 80.7 24.1 77.2 24.5 73.1L27.5 35.5Z"
            fill={`url(#${sheen})`}
          />
          {/* Top chrome rim highlight */}
          <path
            d="M29 31.5C30.5 28.4 33.4 26.5 36.8 26.5H57.1C59.4 26.5 61.5 27.5 63.1 29.1L66.3 32.5C67.9 34.2 70.1 35.2 72.5 35.2H97.5"
            stroke="#ffffff"
            strokeOpacity="0.88"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          {/* Subtle hardware vent/index dots on front face */}
          <circle cx="38" cy="70" r="1.4" fill="#e4e4e7" fillOpacity="0.45" />
          <circle cx="44" cy="70" r="1.4" fill="#e4e4e7" fillOpacity="0.3" />
          <circle cx="50" cy="70" r="1.4" fill="#e4e4e7" fillOpacity="0.18" />
          {showDot && (
            <circle cx="96" cy="48" r="3.6" fill={accent} className="drop-shadow-[0_0_6px_rgba(255,77,46,0.9)]" />
          )}
        </g>
      </svg>
    </span>
  );
}
