import { defineConfig } from "vitest/config"
import solid from "vite-plugin-solid"
import path from "node:path"

export default defineConfig({
  // Same JSX pipeline as the GUI build (babel-preset-solid → solid-js/web).
  plugins: [solid()],
  resolve: {
    // The sources import each other with ".js" specifiers (NodeNext style);
    // map them to the ".ts"/".tsx" files for the test runner.
    extensionAlias: { ".js": [".ts", ".tsx"] },
    // Under the "node" condition solid-js resolves to its non-reactive server
    // build; component tests need the browser builds (reactive + client render).
    alias: [
      { find: /^solid-js$/, replacement: path.resolve(__dirname, "node_modules/solid-js/dist/solid.js") },
      { find: /^solid-js\/web$/, replacement: path.resolve(__dirname, "node_modules/solid-js/web/dist/web.js") },
      // Component tests render against a mocked GUI SDK.
      { find: /^@opencode\/plugin\/gui$/, replacement: path.resolve(__dirname, "test/mocks/plugin-gui.ts") },
    ],
  },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx"],
    environment: "happy-dom",
    // Transform solid-js (and its internal imports) so the aliases above apply.
    server: { deps: { inline: [/solid-js/] } },
  },
})
