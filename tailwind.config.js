/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"Cascadia Mono"', 'Consolas', '"SFMono-Regular"', 'monospace']
      },
      colors: {
        moya: {
          bg: '#060a12',
          panel: '#0b1220',
          line: '#1e293b',
          accent: '#38bdf8',
          accent2: '#818cf8'
        }
      },
      boxShadow: {
        glow: '0 0 24px rgba(56, 189, 248, 0.25)'
      }
    }
  },
  plugins: []
}
