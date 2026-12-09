/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#0a0f1e", surface: "#0f1830", raised: "#16213d", line: "#233252",
        ink: "#e8eefc", dim: "#93a3c4", faint: "#5d6f93",
        brand: "#7aa7ff", violet: "#a592ff", ok: "#34d399", warn: "#fbbf24", bad: "#fb7185",
      },
      fontFamily: {
        sans: ["Manrope", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
