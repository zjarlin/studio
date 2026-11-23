// 测试专用：拿到 `compileVueSymbol` 需要内联的 Vue 全局构建原文。
//
// 浏览器侧由 Vite 的 `?raw` 加载器提供同一份字符串（`SymbolHtmlEditor.vue` 的
// `loadVueCompiler()`）。Node 侧没有加载器，只能用 `createRequire` 解析到真实文件
// 再读一遍 —— 两边拿到的是同一个 `vue.runtime.global.prod.js`，所以「单测过的产物」
// 与「浏览器里跑起来的产物」是同一份东西。
//
// 只在 `*.test.mjs` 里 import；生产代码不要引它（它会读文件系统）。
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/** `vue/dist/vue.runtime.global.prod.js` 的原文：定义 `globalThis.Vue` 的那份构建。 */
export const ARTIFACT_VUE_RUNTIME = readFileSync(
  require.resolve('vue/dist/vue.runtime.global.prod.js'),
  'utf8'
)
