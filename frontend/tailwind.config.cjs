module.exports = {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      fontFamily: {
        serif: ['Libre Baskerville', 'serif'],
        sans: ['Inter', 'sans-serif'],
      },
      colors: {
        canvas: '#EBEAF0',
        ink: '#111111',
        muted: '#6B6B76',
        surface: '#FFFFFF',
      },
      borderRadius: {
        '3xl': '1.75rem',
      },
    },
  },
  plugins: [],
}
