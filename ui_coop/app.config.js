import { defineConfig } from "@solidjs/start/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  server: {
    preset: "node-server", // Ideal for Docker / Google Cloud Run
  },
  vite: {
    plugins: [tailwindcss()],
  },
});