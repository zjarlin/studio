// 构建 npm 形态：先 Vite（JS + 内联 CSS），再 vue-tsc（只出 .d.ts）。
//
// 两段分开跑：Vite 的 `emptyOutDir` 会清 dist，所以必须先 JS 后声明。
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const viteBin = path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js')
const vueTscBin = path.join(path.dirname(require.resolve('vue-tsc/package.json')), 'bin/vue-tsc.js')

rmSync(path.join(root, 'dist'), { recursive: true, force: true })
execFileSync(process.execPath, [viteBin, 'build'], { cwd: root, stdio: 'inherit' })
execFileSync(process.execPath, [vueTscBin, '-p', 'tsconfig.build.json'], { cwd: root, stdio: 'inherit' })

// `rewriteRelativeImportExtensions` 只作用于 JS 输出，声明文件仍保留 `.ts`。
// 发布包里没有逐模块 `.js`，把声明里的相对 `.ts` 改成 `.js`：
// TypeScript 会按 `./x.js` 找到同目录的 `x.d.ts`，Node/打包器也不会去解析源码。
const rewriteDeclarations = (dir) => {
  for (const entry of readdirSync(dir)) {
    const file = path.join(dir, entry)
    if (statSync(file).isDirectory()) {
      rewriteDeclarations(file)
      continue
    }
    if (!file.endsWith('.d.ts')) continue
    const source = readFileSync(file, 'utf8')
    const next = source.replace(/(from\s+['"]\.[^'"]+?)\.ts(['"])/g, '$1.js$2')
    if (next !== source) writeFileSync(file, next)
  }
}
rewriteDeclarations(path.join(root, 'dist'))

// 同时产出一份可被 `<link>` / 构建工具消费的 CSS。
// 严格 CSP 或想自己控制样式顺序的项目可以 `styles: false` + 引这份文件；
// 缺省行为仍然是组件自己注入（一行 render 就能用）。
copyFileSync(path.join(root, 'frontend/standalone/page.css'), path.join(root, 'dist/style.css'))

// 独立产物只允许 runtime 依赖 `vue`。
//
// 三条都必须在构建期挡下，因为它们不是「报错」，而是消费方的静默故障：
// - `@zjarlin/*`：宿主被装回来了（独立消费方没装，运行期 `Cannot find module`）；
// - `element-plus`：页面又变回「必须先装 Element Plus」，与「不挑剔项目」冲突；
// - `vue-router`：只用 `render()` 的消费方没装它，结果整个库加载失败。
const bundle = readFileSync(path.join(root, 'dist/standalone.js'), 'utf8')
const imports = [...bundle.matchAll(/^\s*(?:import|export)[^'"]*?from\s+["']([^"']+)["']/gm)].map(
  (match) => match[1]
)
const leaked = [...new Set(imports.filter((id) => id.startsWith('@zjarlin/')))].sort()
if (leaked.length > 0) {
  throw new Error(`standalone 产物仍引用宿主包：${leaked.join('、')}`)
}
const forbidden = [...new Set(imports.filter((id) => id === 'element-plus' || id.startsWith('element-plus/')))].sort()
if (forbidden.length > 0) {
  throw new Error(`standalone 产物仍依赖 UI 框架：${forbidden.join('、')}（页面必须不依赖任何 UI 框架）`)
}
const router = [...new Set(imports.filter((id) => id === 'vue-router' || id.startsWith('vue-router/')))].sort()
if (router.length > 0) {
  throw new Error(`standalone 产物仍依赖 vue-router：${router.join('、')}（只用 render() 的消费方不该被迫安装）`)
}
const allowed = new Set(['vue'])
const unknown = [...new Set(imports.filter((id) => !allowed.has(id) && !id.startsWith('vue/')))].sort()
if (unknown.length > 0) {
  throw new Error(`standalone 产物出现未声明外链：${unknown.join('、')}（只允许 vue）`)
}
console.log('[iot-data] dist/ 已生成（standalone.js + .d.ts）')
