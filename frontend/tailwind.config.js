export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0c0c10",
        panel: "#14141a",
        raised: "#1b1b24",
        line: "#2a2a37",
        mute: "#8c8ca3",
        violet: { 400: "#a78bfa", 500: "#8b5cf6", 600: "#7c3aed" },
        azure: { 400: "#6b9bff", 500: "#4f7cff" },
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', "system-ui", "sans-serif"],
        sans: ['"DM Sans"', "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
