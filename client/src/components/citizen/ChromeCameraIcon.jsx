import { useId } from 'react';
import { cn } from '../../lib/cn.js';

/**
 * 3D liquid-chrome tubular outline camera icon inspired by sculpted metallic hardware.
 * Uses unique gradient IDs per instance so it renders crisply at any size.
 */
export function ChromeCameraIcon({ className, size = 'md' }) {
  const uid = useId().replace(/:/g, '');
  const chromeMain = `cam-chrome-${uid}`;
  const chromeInner = `cam-inner-${uid}`;
  const sphere = `cam-sphere-${uid}`;
  const lensRim = `cam-lens-${uid}`;
  const dims = size === 'lg' ? 'h-12 w-14' : size === 'sm' ? 'h-5 w-6' : 'h-8 w-9';

  return (
    <span className={cn('inline-flex shrink-0 select-none items-center justify-center', dims, className)} aria-hidden="true">
      <svg viewBox="0 0 120 96" fill="none" xmlns="http://www.w3.org/2000/svg" className="size-full overflow-visible drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]">
        <defs>
          <linearGradient id={chromeMain} x1="12" y1="8" x2="108" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="16%" stopColor="#9ca3af" />
            <stop offset="32%" stopColor="#1f2024" />
            <stop offset="48%" stopColor="#f4f4f5" />
            <stop offset="66%" stopColor="#52525b" />
            <stop offset="82%" stopColor="#e4e4e7" />
            <stop offset="100%" stopColor="#71717a" />
          </linearGradient>
          <linearGradient id={chromeInner} x1="20" y1="16" x2="100" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#111114" />
            <stop offset="35%" stopColor="#f4f4f5" stopOpacity="0.9" />
            <stop offset="65%" stopColor="#27272a" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.95" />
          </linearGradient>
          <linearGradient id={lensRim} x1="36" y1="30" x2="84" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="22%" stopColor="#52525b" />
            <stop offset="45%" stopColor="#f4f4f5" />
            <stop offset="68%" stopColor="#18181b" />
            <stop offset="88%" stopColor="#e4e4e7" />
            <stop offset="100%" stopColor="#71717a" />
          </linearGradient>
          <radialGradient id={sphere} cx="36%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor="#d4d4d8" />
            <stop offset="70%" stopColor="#3f3f46" />
            <stop offset="100%" stopColor="#09090b" />
          </radialGradient>
        </defs>

        {/* Shutter button nub on top-left */}
        <rect x="20" y="18" width="18" height="8" rx="4" fill={`url(#${chromeMain})`} />
        <path d="M23 20.5H35" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.9" />

        {/* Outer sculpted chrome body tube */}
        <path
          d="M24 27H33C36.8 27 40.3 25.1 42.4 22L44.2 19.2C46.5 15.6 50.4 13.5 54.6 13.5H65.4C69.6 13.5 73.5 15.6 75.8 19.2L77.6 22C79.7 25.1 83.2 27 87 27H96C104.28 27 111 33.72 111 42V72C111 80.28 104.28 87 96 87H24C15.72 87 9 80.28 9 72V42C9 33.72 15.72 27 24 27Z"
          stroke={`url(#${chromeMain})`}
          strokeWidth="8.5"
          strokeLinejoin="round"
        />
        {/* Inner dark metallic bevel groove for 3D tubular depth */}
        <path
          d="M24 27H33C36.8 27 40.3 25.1 42.4 22L44.2 19.2C46.5 15.6 50.4 13.5 54.6 13.5H65.4C69.6 13.5 73.5 15.6 75.8 19.2L77.6 22C79.7 25.1 83.2 27 87 27H96C104.28 27 111 33.72 111 42V72C111 80.28 104.28 87 96 87H24C15.72 87 9 80.28 9 72V42C9 33.72 15.72 27 24 27Z"
          stroke={`url(#${chromeInner})`}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Top specular highlight arc */}
        <path
          d="M47 18.2C48.8 15.7 51.6 14.3 54.6 14.3H65.4C68.4 14.3 71.2 15.7 73 18.2"
          stroke="#ffffff"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeOpacity="0.95"
        />
        <path
          d="M17 31C19 29.2 21.4 28.2 24 28.2H33"
          stroke="#ffffff"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeOpacity="0.88"
        />
        <path
          d="M87 28.2H96C98.8 28.2 101.4 29.2 103.5 31"
          stroke="#ffffff"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeOpacity="0.88"
        />

        {/* Sculpted liquid-chrome lens ring */}
        <circle cx="60" cy="56" r="21.5" stroke={`url(#${lensRim})`} strokeWidth="8.5" />
        <circle cx="60" cy="56" r="21.5" stroke="#09090b" strokeOpacity="0.55" strokeWidth="1.4" />
        <path d="M44.5 42.5A20 20 0 0 1 73 40.5" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.92" />
        <path d="M46 70A20 20 0 0 0 74.5 68.5" stroke="#e4e4e7" strokeWidth="1.3" strokeLinecap="round" strokeOpacity="0.72" />

        {/* Gleaming metallic flash sphere on top-right */}
        <circle cx="93" cy="40" r="6" fill={`url(#${sphere})`} />
        <circle cx="91" cy="38" r="1.4" fill="#ffffff" fillOpacity="0.92" />
      </svg>
    </span>
  );
}
