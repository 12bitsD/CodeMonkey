import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    outDir: path.resolve(
      rootDir,
      "../backend/concepttree/render/assets",
    ),
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(rootDir, "src/render/renderEntry.jsx"),
      name: "ConceptTreeRender",
      formats: ["iife"],
      fileName: () => "render.js",
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        assetFileNames: "render.[ext]",
      },
    },
  },
});
