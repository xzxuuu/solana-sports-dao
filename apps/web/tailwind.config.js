const path = require("path");

/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

module.exports = {
  content: ["app", "components", "lib"].map((dir) => path.join(__dirname, dir, "**/*.{ts,tsx}")),
  theme: {
    extend: {
      colors: {
        night: token("night"),
        surface: token("surface"),
        raised: token("raised"),
        line: token("line"),
        ink: token("ink"),
        mute: token("mute"),
        volt: token("volt"),
        flare: token("flare"),
        ice: token("ice"),
        gold: token("gold"),
        loss: token("loss"),
      },
      fontFamily: {
        display: ["var(--font-display)", "Impact", "sans-serif"],
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgb(var(--volt) / 0.5), 0 0 32px -4px rgb(var(--volt) / 0.55)",
        card: "0 1px 0 0 rgb(255 255 255 / 0.04) inset, 0 24px 48px -24px rgb(0 0 0 / 0.8)",
      },
      keyframes: {
        rise: {
          from: { opacity: "0", transform: "translateY(14px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        pop: {
          "0%": { transform: "scale(1)" },
          "40%": { transform: "scale(1.18)" },
          "100%": { transform: "scale(1)" },
        },
        pulseGlow: {
          "0%, 100%": { boxShadow: "0 0 0 0 rgb(var(--volt) / 0.55)" },
          "50%": { boxShadow: "0 0 0 10px rgb(var(--volt) / 0)" },
        },
        float: {
          "0%, 100%": { transform: "translateY(0) rotate(var(--tilt, 0deg))" },
          "50%": { transform: "translateY(-10px) rotate(var(--tilt, 0deg))" },
        },
        shimmer: {
          from: { backgroundPosition: "-200% 0" },
          to: { backgroundPosition: "200% 0" },
        },
        stamp: {
          "0%": { opacity: "0", transform: "scale(2.2) rotate(-14deg)" },
          "60%": { opacity: "1", transform: "scale(0.94) rotate(-14deg)" },
          "100%": { opacity: "1", transform: "scale(1) rotate(-14deg)" },
        },
        blink: {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.25" },
        },
        marquee: {
          from: { transform: "translateX(0)" },
          to: { transform: "translateX(-50%)" },
        },
      },
      animation: {
        rise: "rise 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both",
        pop: "pop 0.35s cubic-bezier(0.3, 1.6, 0.5, 1)",
        "pulse-glow": "pulseGlow 2s ease-out infinite",
        float: "float 6s ease-in-out infinite",
        shimmer: "shimmer 3.5s linear infinite",
        stamp: "stamp 0.5s cubic-bezier(0.3, 1.4, 0.5, 1) both",
        blink: "blink 1.4s ease-in-out infinite",
        marquee: "marquee 40s linear infinite",
      },
    },
  },
  plugins: [],
};
