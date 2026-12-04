import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";

export default defineConfig({
  plugins: [
    react(),
    electron({
      main: {
        entry: "electron/main.ts",
        vite: {
          // ffmpeg-static finds its program relative to its own folder, so it must load from node_modules, not be bundled.
          build: { rolldownOptions: { external: ["ffmpeg-static"] } },
        },
      },
      preload: { input: "electron/preload.ts" },
    }),
  ],
});
