import type { Config } from "tailwindcss";

const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: token("background"),
        surface: token("surface"),
        raised: token("raised"),
        border: token("border"),
        foreground: token("foreground"),
        muted: token("muted"),
        primary: token("primary"),
        success: token("success"),
        warning: token("warning"),
        danger: token("danger"),
      },
      fontFamily: { sans: ["Geist Variable", "system-ui", "sans-serif"], mono: ["Geist Mono Variable", "ui-monospace", "monospace"] },
    },
  },
  plugins: [],
} satisfies Config;
