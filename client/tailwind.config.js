/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Roboto', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Arial', 'sans-serif'],
        display: ['Roboto', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      aspectRatio: {
        '9-16': '9 / 16',
      },
      spacing: {
        touch: '44px',
      },
      minWidth: {
        touch: '44px',
      },
      minHeight: {
        touch: '44px',
      },
      colors: {
        editor: {
          bg: '#050805',
          panel: '#090d09',
          surface: '#10160f',
          border: '#24301f',
          hover: '#182416',
        },
        ink: {
          DEFAULT: '#f0f6e8',
          muted: '#a9bda0',
          subtle: '#76886c',
        },
        glass: {
          DEFAULT: 'rgba(190,230,160,0.035)',
          panel: 'rgba(190,230,160,0.04)',
          strong: 'rgba(190,230,160,0.075)',
          border: 'rgba(170,220,140,0.11)',
          'border-strong': 'rgba(170,220,140,0.19)',
          hover: 'rgba(190,230,160,0.085)',
          active: 'rgba(163,230,53,0.14)',
        },
        accent: {
          DEFAULT: '#a3e635',
          hover: '#bef264',
          dim: '#65a30d',
          deep: '#3f6212',
          bg: 'rgba(163,230,53,0.12)',
          glow: 'rgba(163,230,53,0.35)',
        },
        signal: {
          DEFAULT: '#4ade80',
          soft: '#86efac',
          deep: '#16a34a',
        },
        flare: {
          DEFAULT: '#ff4d5e',
          soft: '#ff8595',
          deep: '#d92b3a',
        },
      },
      backdropBlur: {
        xs: '2px',
        '4xl': '72px',
      },
      boxShadow: {
        'glow-accent': '0 0 24px -4px rgba(163,230,53,0.38)',
        'glow-accent-lg': '0 0 48px -8px rgba(163,230,53,0.42)',
        'glow-accent-sm': '0 0 12px -2px rgba(163,230,53,0.3)',
        'inset-glass': 'inset 0 1px 0 0 rgba(220, 245, 190, 0.07)',
        'panel': '0 8px 32px -8px rgba(2, 6, 2, 0.68)',
        'panel-lg': '0 24px 64px -16px rgba(2, 6, 2, 0.78)',
        'card': '0 4px 24px -8px rgba(2, 6, 2, 0.58), inset 0 1px 0 0 rgba(220, 245, 190, 0.05)',
        'card-hover': '0 12px 32px -8px rgba(2, 6, 2, 0.68), inset 0 1px 0 0 rgba(220, 245, 190, 0.08)',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { transform: 'translateY(8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideDown: {
          '0%': { transform: 'translateY(-8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        slideInLeft: {
          '0%': { transform: 'translateX(-100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideInBottom: {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        scaleIn: {
          '0%': { transform: 'scale(0.96)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '0.5' },
          '50%': { opacity: '1' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        toastIn: {
          '0%': { transform: 'translateX(120%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        'slide-up': 'slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-down': 'slideDown 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-left': 'slideInLeft 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-right': 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        'slide-in-bottom': 'slideInBottom 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
        'scale-in': 'scaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
        'pulse-soft': 'pulseSoft 2s ease-in-out infinite',
        'shimmer': 'shimmer 2s linear infinite',
        'toast-in': 'toastIn 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(circle at center, var(--tw-gradient-stops))',
        'gradient-accent': 'linear-gradient(135deg, #65a30d 0%, #a3e635 55%, #4ade80 100%)',
        'gradient-accent-soft': 'linear-gradient(135deg, rgba(101,163,13,0.22) 0%, rgba(74,222,128,0.12) 100%)',
        'grid-pattern': "linear-gradient(rgba(150,200,110,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(150,200,110,0.035) 1px, transparent 1px)",
      },
      backgroundSize: {
        'grid-sm': '16px 16px',
        'grid-md': '24px 24px',
      },
      transitionTimingFunction: {
        'bounce-out': 'cubic-bezier(0.34, 1.56, 0.64, 1)',
        'smooth': 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  plugins: [],
};
