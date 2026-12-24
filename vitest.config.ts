import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts"],
  },
  // 元件測試(renderToStaticMarkup)用自動 JSX runtime;tsconfig 的 jsx: preserve 是給 Next 用的
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
