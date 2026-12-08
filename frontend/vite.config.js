import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En desarrollo, /api y /agent se redirigen al servidor KHAI-DEV (puerto 3000).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": process.env.KHAI_API || "http://localhost:3000" } },
  preview: { proxy: { "/api": process.env.KHAI_API || "http://localhost:3000" } },
});
