import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Por defecto compila a KHAI-DEV/public (se versiona, para que el servidor funcione sin Node de desarrollo).
// Para Vercel: VITE_OUT_DIR=dist npm run build.
export default defineConfig({
  plugins: [react()],
  build: { outDir: process.env.VITE_OUT_DIR || "../KHAI-DEV/public", emptyOutDir: true },
  server: { proxy: { "/api": process.env.KHAI_API || "http://localhost:3000" } },
  preview: { proxy: { "/api": process.env.KHAI_API || "http://localhost:3000" } },
});
