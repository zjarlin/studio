// 构建 npm 发布产物：tsc 出 JS + `.d.ts` 到 `dist/`，再把声明里的相对 `.ts` 改成 `.js`。
//
// 源码仍以 `.ts` 直出给工作区消费；`dist/` 只服务 npm 消费者（Node / 打包器都不解析 TS）。
import { execFile } from 'node:child_process'
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 用 `typescript` 包自带的编译器：宿主仓与独立发布仓都能解析到。
const tscBin = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin/tsc')

await rm(path.join(root, 'dist'), { recursive: true, force: true })
await execFileAsync(process.execPath, [tscBin, '-p', 'tsconfig.build.json'], { cwd: root })

// `rewriteRelativeImportExtensions` 只改 JS，声明文件仍写 `.ts`；发布包里没有源码，
// 统一改成 `.js`（TypeScript 会按 `./x.js` 找到同目录的 `x.d.ts`）。
const walk = async (dir) => {
  for (const entry of await readdir(dir)) {
    const file = path.join(dir, entry)
    if ((await stat(file)).isDirectory()) {
      await walk(file)
      continue
    }
    if (!file.endsWith('.d.ts')) continue
    const source = await readFile(file, 'utf8')
    const next = source.replace(/(['"])(\.\.?\/[^'"]+?)\.ts\1/g, '$1$2.js$1')
    if (next !== source) await writeFile(file, next)
  }
}
await walk(path.join(root, 'dist'))

// 发布产物只允许 Node 内置模块：外链依赖会让消费方在没有本仓 workspace 时 `Cannot find module`。
const jsFiles = []
const collect = async (dir) => {
  for (const entry of await readdir(dir)) {
    const file = path.join(dir, entry)
    if ((await stat(file)).isDirectory()) await collect(file)
    else if (file.endsWith('.js')) jsFiles.push(file)
  }
}
await collect(path.join(root, 'dist'))
const leaked = new Set()
for (const file of jsFiles) {
  const source = await readFile(file, 'utf8')
  for (const match of source.matchAll(/^\s*(?:import|export)[^'"]*?from\s+["']([^"']+)["']/gm)) {
    const id = match[1]
    if (id.startsWith('.') || id.startsWith('node:')) continue
    leaked.add(id)
  }
}
if (leaked.size > 0) {
  throw new Error(`dist/ 出现未声明的外链依赖：${[...leaked].sort().join('、')}`)
}
console.log(`[aspectt] dist/ 已生成（${jsFiles.length} 个 JS 文件，声明已改写为 .js）`)
