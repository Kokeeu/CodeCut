/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      aspectRatio: {
        '9-16': '9 / 16',
      },
      borderRadius: {
        DEFAULT: '4px', md: '5px', lg: '6px', xl: '8px', '2xl': '10px', '3xl': '12px',
      },
      colors: {
        editor: {
          bg: '#090909', panel: '#111111', surface: '#191919', border: '#303030', hover: '#242424',
        },
        ink: { DEFAULT: '#f2f2f2', muted: '#b8b8b8', subtle: '#999999' },
        glass: {
          DEFAULT: 'rgba(255,255,255,0.025)',
          panel: 'rgba(255,255,255,0.035)',
          strong: 'rgba(255,255,255,0.075)',
          border: '#303030',
          'border-strong': '#494949',
          hover: 'rgba(255,255,255,0.085)',
          active: 'rgba(22,136,255,0.14)',
        },
        accent: {
          DEFAULT: '#1688ff', hover: '#49a4ff', dim: '#0965c3', deep: '#074f9e',
          bg: 'rgba(22,136,255,0.12)', glow: 'rgba(22,136,255,0.25)',
        },
        signal: { DEFAULT: '#77baff', soft: '#aad6ff', deep: '#2377c7' },
        flare: { DEFAULT: '#ff5252', soft: '#ff8787', deep: '#ba3030' },
        success: '#4ade80',
      },
      backdropBlur: {
        xs: '2px',
        '4xl': '72px',
      },
      boxShadow: {
        'glow-accent': 'none', 'glow-accent-lg': 'none', 'glow-accent-sm': 'none',
        'inset-glass': 'none', card: 'none', 'card-hover': 'none',
        panel: '0 4px 14px rgb(0 0 0 / 28%)',
        'panel-lg': '0 12px 32px rgb(0 0 0 / 38%)',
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
        'gradient-accent': 'linear-gradient(#0965c3, #0965c3)',
        'gradient-accent-soft': 'linear-gradient(#142335, #142335)',
        'grid-pattern': 'radial-gradient(circle, #292929 1px, transparent 1px)',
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
