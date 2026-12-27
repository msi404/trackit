import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "data-runtime",
              test: /[\\/]node_modules[\\/](@tanstack|zod)[\\/]/,
            },
            {
              name: "platform-runtime",
              test: /[\\/]node_modules[\\/](@statsig|@atlaskit[\\/](feature-gate-js-client|platform-feature-flags))[\\/]/,
            },
            {
              name: "react-runtime",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
          ],
        },
      },
    },
  },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // Allow time for both the first lazy import and the user interactions.
    testTimeout: 20_000,
  },
});
