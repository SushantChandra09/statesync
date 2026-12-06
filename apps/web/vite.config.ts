import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const proxy = { "/api": "http://localhost:4000", "/socket.io": { target: "http://localhost:4000", ws: true } };

export default defineConfig({
  envDir: "../../",
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: { rollupOptions: { input: { main: fileURLToPath(new URL("./index.html", import.meta.url)), shop: fileURLToPath(new URL("./shop-demo/index.html", import.meta.url)) }, output: { manualChunks: { charts: ["recharts"], motion: ["framer-motion"] } } } },
  plugins: [
    react(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
      injectRegister: false,
      manifest: {
        name: "StateSync",
        short_name: "StateSync",
        description: "Websites that resume themselves",
        theme_color: "#0b0c0f",
        background_color: "#0b0c0f",
        display: "standalone",
        start_url: "/app",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      },
      injectManifest: { globPatterns: ["**/*.{js,css,html,svg,woff2}"] },
    }),
  ],
});
