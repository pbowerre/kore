/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        kore: {
          dark: '#05070A',
          obsidian: '#0A0D14',
          panel: '#0E131E',
          card: '#121826',
          border: '#2A2215',
          gold: '#E6AA57',
          goldLight: '#FDE68A',
          goldBright: '#FBBF24',
          goldDark: '#B45309',
          amber: '#F59E0B',
          champagne: '#FEF08A',
          bronze: '#78350F',
          muted: '#A1A1AA',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
        display: ['Outfit', 'Inter', 'sans-serif'],
      },
      boxShadow: {
        'glow-gold': '0 0 40px rgba(230, 170, 87, 0.4)',
        'glow-gold-lg': '0 0 60px rgba(245, 158, 11, 0.5)',
        'glow-amber': '0 0 35px rgba(245, 158, 11, 0.35)',
        'glow-champagne': '0 0 35px rgba(254, 240, 138, 0.3)',
      },
    },
  },
  plugins: [],
};
