import defaultTheme from 'tailwindcss/defaultTheme.js';

export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F5F5F7',
        ink: '#0B0F19',
        civic: '#0066FF',
        'signal-emerald': '#10B981',
        'traffic-amber': '#F59E0B',
        'hazard-crimson': '#EF4444',
        'agnes-cyan': '#06B6D4',
        'agnes-indigo': '#6366F1',
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', ...defaultTheme.fontFamily.sans],
        mono: ['JetBrains Mono', ...defaultTheme.fontFamily.mono],
      },
    },
  },
};
