import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const root = fileURLToPath(new URL(".", import.meta.url));
const defaultOutDir = fileURLToPath(new URL("./.dist", import.meta.url));
const vueRuntime = fileURLToPath(
  new URL("./node_modules/vue/dist/vue.runtime.esm-bundler.js", import.meta.url),
);
const elementPlusRuntime = fileURLToPath(
  new URL("./node_modules/element-plus/es/index.mjs", import.meta.url),
);

export default defineConfig({
  root,
  plugins: [vue()],
  resolve: {
    alias: [
      { find: /^vue$/, replacement: vueRuntime },
      { find: /^element-plus$/, replacement: elementPlusRuntime },
    ],
  },
  define: {
    __AXIOS_COMPONENT_SHA256__: JSON.stringify(
      process.env.AXIOS_COMPONENT_SHA256 ?? "missing-source-sha256",
    ),
  },
  build: {
    outDir: process.env.AXIOS_PROOF_DIST ?? defaultOutDir,
    emptyOutDir: true,
    manifest: true,
    assetsInlineLimit: 0,
  },
});
