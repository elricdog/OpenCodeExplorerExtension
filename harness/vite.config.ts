import { defineConfig } from "vite"
import solid from "vite-plugin-solid"
import { fileURLToPath } from "node:url"
import path from "node:path"

const here = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  root: here,
  plugins: [solid()],
  resolve: {
    alias: {
      "@opencode/plugin/gui": path.resolve(here, "mock-gui.ts"),
    },
  },
  server: { port: 5199, strictPort: true },
})