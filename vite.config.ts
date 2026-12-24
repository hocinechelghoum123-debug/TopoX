import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// TOPOX standalone build. Heavy screens (DXF/DWG, calculators, reports,
// settings) are lazy-loaded from App.tsx, so Vite code-splits them into
// separate chunks automatically — keep it that way for phone startup.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // The DXF screen chunk is legitimately large; warn only past 1.5 MB.
    chunkSizeWarningLimit: 1500,
  },
});
