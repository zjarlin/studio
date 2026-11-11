// 构建 dist/：ESM（含 .d.ts）+ CJS。
//
// 为什么要在临时副本上编译：源码里的相对 import 带显式 `.ts` 扩展名
// （Vite 8 的 configLoader 与宿主直接引源码都要求），而 `allowImportingTsExtensions`
// 在要产出 JS 时不被允许。先复制一份把 `./x.ts` 改写成 `./x.js`，再编译副本，
// 产物里的路径就是 Node / 打包器能直接解析的形态。
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stage = path.join(packageRoot, '.build-src')
const tsc = path.join(packageRoot, 'node_modules', 'typescript', 'bin', 'tsc')

/** 源码里的相对 import 一律 `./x.ts`；编译前改写成 `./x.js`。 */
const rewrite = (source) => source.replace(/(from\s+['"]\.\/[^'"]+?)\.ts(['"])/g, '$1.js$2')

rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
for (const entry of readdirSync(path.join(packageRoot, 'src'))) {
  if (!entry.endsWith('.ts') || entry.endsWith('.test.ts')) continue
  const source = readFileSync(path.join(packageRoot, 'src', entry), 'utf8')
  writeFileSync(path.join(stage, entry), rewrite(source))
}

const entryPoints = ['index.ts', 'browser.ts', 'location.ts', 'vite.ts', 'editor-bridge.ts'].map(
  (name) => path.join(stage, name)
)

const run = (args) => execFileSync(process.execPath, [tsc, ...args], { cwd: packageRoot, stdio: 'inherit' })

// ESM + 类型声明
run([
  ...entryPoints,
  '--outDir', 'dist',
  '--target', 'es2022',
  '--lib', 'es2022,dom,dom.iterable',
  '--module', 'esnext',
  '--moduleResolution', 'bundler',
  '--declaration',
  '--strict',
  '--skipLibCheck'
])

// CJS（类型声明已由上一轮产出）
run([
  ...entryPoints,
  '--outDir', 'dist/cjs',
  '--target', 'es2022',
  '--lib', 'es2022,dom,dom.iterable',
  '--module', 'commonjs',
  '--moduleResolution', 'node',
  '--esModuleInterop',
  '--strict',
  '--skipLibCheck'
])

rmSync(stage, { recursive: true, force: true })
console.log('[element-picker] dist/ 已重建（ESM + CJS）')
