/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f4f7fa',
          100: '#e7eef5',
          200: '#c9d9e7',
          300: '#9db9d0',
          400: '#6a93b3',
          500: '#48759b',
          600: '#385c7f',
          700: '#2d4a67',
          800: '#1f3a56',
          900: '#102a43',
          950: '#0a1c2e',
        },
        ink: '#172b4d',
        accent: '#38bdf8',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Manrope', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16, 42, 67, 0.05), 0 4px 14px rgba(16, 42, 67, 0.06)',
        lift: '0 2px 4px rgba(16, 42, 67, 0.06), 0 16px 36px rgba(16, 42, 67, 0.12)',
        float: '0 24px 60px -12px rgba(16, 42, 67, 0.28)',
      },
      keyframes: {
        'fade-up': { '0%': { opacity: '0', transform: 'translateY(14px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
        'ecg-scroll': { '0%': { strokeDashoffset: '600' }, '100%': { strokeDashoffset: '0' } },
        'dash-flow': { '0%': { strokeDashoffset: '24' }, '100%': { strokeDashoffset: '0' } },
        'ping-soft': { '0%': { transform: 'scale(1)', opacity: '0.6' }, '100%': { transform: 'scale(2.4)', opacity: '0' } },
      },
      animation: {
        'fade-up': 'fade-up 0.5s ease-out both',
        float: 'float 6s ease-in-out infinite',
        'float-slow': 'float 8s ease-in-out infinite',
        'ecg-scroll': 'ecg-scroll 3.2s linear infinite',
        'dash-flow': 'dash-flow 1.2s linear infinite',
        'ping-soft': 'ping-soft 2s ease-out infinite',
      },
    },
  },
  plugins: [],
};
