import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    // The sources import each other with ".js" specifiers (NodeNext style);
    // map them to the ".ts"/".tsx" files for the test runner.
    extensionAlias: { ".js": [".ts", ".tsx"] },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
})