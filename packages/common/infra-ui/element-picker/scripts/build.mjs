// 构建 dist/：ESM（含 .d.ts）+ CJS。
//
// 为什么要在临时副本上编译：源码里的相对 import 带显式 `.ts` 扩展名
// （Vite 8 的 configLoader 与宿主直接引源码都要求），而 `allowImportingTsExtensions`
// 在要产出 JS 时不被允许。先复制一份把 `./x.ts` 改写成 `./x.js`，再编译副本，
// 产物里的路径就是 Node / 打包器能直接解析的形态。
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 输出目录可被 `check-dist.mjs` 换成临时目录：那样能在不碰仓库 dist/ 的前提下
// 重建一次，再与仓库里跟踪的产物逐字节比对。
const outRoot = path.resolve(packageRoot, process.argv[2] ?? 'dist')
const stage = path.join(packageRoot, '.build-src')
// 按包名解析，不写死包内 `node_modules`：宿主是 hoisted 布局（依赖在仓库根），
// 独立检出时才是包内安装。两处都要能跑。
const tsc = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc')

/** 源码里的相对 import 一律 `./x.ts`；编译前改写成 `./x.js`。 */
const rewrite = (source) => source.replace(/(from\s+['"]\.\/[^'"]+?)\.ts(['"])/g, '$1.js$2')

rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
for (const entry of readdirSync(path.join(packageRoot, 'frontend'))) {
  if (!entry.endsWith('.ts') || entry.endsWith('.test.ts')) continue
  const source = readFileSync(path.join(packageRoot, 'frontend', entry), 'utf8')
  writeFileSync(path.join(stage, entry), rewrite(source))
}

const entryPoints = ['index.ts', 'browser.ts', 'location.ts', 'vite.ts', 'editor-bridge.ts'].map(
  (name) => path.join(stage, name)
)

const run = (args) => execFileSync(process.execPath, [tsc, ...args], { cwd: packageRoot, stdio: 'inherit' })

// ESM + 类型声明
// TS 7 起：命令行给了文件列表时，同目录的 tsconfig.json 会被拒绝加载（TS5112）。
// 这里本来就走 CLI 参数而非 tsconfig，显式跳过配置。
run([
  ...entryPoints,
  '--ignoreConfig',
  '--types', 'node',
  '--outDir', outRoot,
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
  '--ignoreConfig',
  '--types', 'node',
  '--outDir', path.join(outRoot, 'cjs'),
  '--target', 'es2022',
  '--lib', 'es2022,dom,dom.iterable',
  '--module', 'commonjs',
  // TS 6 起 `node` 解析模式要写 `node10`；TS 7 会移除它，先用 ignoreDeprecations 过渡。
  '--moduleResolution', 'node10',
  '--ignoreDeprecations', '6.0',
  '--esModuleInterop',
  '--strict',
  '--skipLibCheck'
])

// tsc 只会输出 `.js`，没法直接给 CommonJS 产物换扩展名。
// 在 `dist/cjs/` 下放一个 {"type":"commonjs"}，Node 就按 CJS 解析该目录里的 `.js`。
// 缺了它不会报错：`require('dist/cjs/vite.js')` 会把这个 `.js` 当 ESM 解析，
// 返回一个**空对象** —— Vite 5 的 CJS 配置加载器拿到的 `sourceLocatorPlugin` 就是
// `undefined`，构建期的源码标记被静默跳过（实测：`Object.keys()` 为空数组）。
const cjsDir = path.join(outRoot, 'cjs')
mkdirSync(cjsDir, { recursive: true })
writeFileSync(path.join(cjsDir, 'package.json'), `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`)

rmSync(stage, { recursive: true, force: true })
const shownOut = path.relative(packageRoot, outRoot)
const label = shownOut.startsWith('..') ? outRoot : shownOut
console.log(`[element-picker] ${label}/ 已重建（ESM + CJS）`)
