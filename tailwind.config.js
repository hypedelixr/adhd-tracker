/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./*.{js,ts,jsx,tsx}"
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'zen-blue': '#dbeafe',
        'zen-emerald': '#d1fae5',
        'zen-purple': '#f3e8ff',
        'zen-amber': '#fef3c7',
        'zen-rose': '#ffe4e6',
        
        'zen-dark-blue': '#172554',
        'zen-dark-emerald': '#022c22',
        'zen-dark-purple': '#3b0764',
        'zen-dark-amber': '#451a03',
        'zen-dark-rose': '#4c0519',
      }
    },
  },
  plugins: [],
}
