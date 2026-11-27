import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Порт 5173 указан в CORS_ORIGINS на бэкенде (backend/.env).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    host: "127.0.0.1",
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
