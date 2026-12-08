import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Port 5174 so the old client's dev server (5173) can run side by side during
// the migration. The proxy mirrors apps/client/vite.config.js — the Express
// server binds 127.0.0.1 with no CORS, so dev is dead without it.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    proxy: {
      "/api": "http://127.0.0.1:8765",
      "/videos": "http://127.0.0.1:8765",
      "/subtitles": "http://127.0.0.1:8765",
    },
  },
  build: {
    outDir: "dist",
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test-setup.ts"],
  },
});
