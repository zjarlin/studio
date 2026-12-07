// 构建 npm 形态：先 Vite（JS + 内联 CSS），再 vue-tsc（只出 .d.ts）。
//
// 两段分开跑：Vite 的 `emptyOutDir` 会清 dist，所以必须先 JS 后声明。
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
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

// 独立产物不允许再拖任何 `@zjarlin/*` 运行时依赖；出现就是又把宿主装回来了。
const bundle = readFileSync(path.join(root, 'dist/standalone.js'), 'utf8')
const leaked = [...bundle.matchAll(/from\s+["'](@zjarlin\/[^"']+)["']/g)].map((match) => match[1])
if (leaked.length > 0) {
  throw new Error(`standalone 产物仍引用宿主包：${[...new Set(leaked)].join('、')}`)
}
console.log('[iot-data] dist/ 已生成（standalone.js + .d.ts）')
