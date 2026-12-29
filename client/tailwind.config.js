import defaultTheme from 'tailwindcss/defaultTheme.js';
import colors from 'tailwindcss/colors.js';

// The light fallbacks are Tailwind's original RGB values, including for alpha modifiers.
const adaptiveShades = {
  slate: [50, 100, 200, 300, 500, 600, 700],
  blue: [50, 100, 200, 700, 800, 900],
  indigo: [50, 100, 200, 700, 800, 900],
  amber: [50, 100, 200, 700, 800, 900],
  rose: [50, 100, 200, 700, 800, 900],
  emerald: [50, 100, 200, 300, 700, 800, 900],
  cyan: [50, 100, 900],
};

const adaptiveColors = Object.fromEntries(Object.entries(adaptiveShades).map(([family, shades]) => [
  family,
  Object.fromEntries(shades.map((shade) => {
    const rgb = colors[family][shade].slice(1).match(/../g).map((value) => parseInt(value, 16)).join(' ');
    return [shade, 'rgb(var(--' + family + '-' + shade + ', ' + rgb + ') / <alpha-value>)'];
  })),
]));

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#0b0b0d',
        surface: '#141417',
        'surface-border': '#26262b',
        accent: '#ff4a1c',
        'off-white': '#f2f2f2',
        'muted-grey': '#8a8a93',
        ...adaptiveColors,
        ink: 'rgb(var(--tarmac-ink, 11 15 25) / <alpha-value>)',
        civic: 'rgb(var(--tarmac-civic, 255 74 28) / <alpha-value>)',
        'signal-emerald': '#10B981',
        'traffic-amber': '#F59E0B',
        'hazard-crimson': '#EF4444',
        'agnes-cyan': '#06B6D4',
        'agnes-indigo': '#6366F1',
      },
      fontFamily: {
        sans: ['JetBrains Mono', 'Plus Jakarta Sans', ...defaultTheme.fontFamily.sans],
        display: ['DotGothic16', 'JetBrains Mono', 'monospace'],
        mono: ['JetBrains Mono', ...defaultTheme.fontFamily.mono],
      },
    },
  },
};
