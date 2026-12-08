// 生成可直接安装的 tarball：消费方用 bun add 安装同一个 .tgz。
//
// 源码工作区仍是 `private: true`（功能包门禁要求）；发布清单在 `.pack/` 里重建一次：
// `private: false`、exports 指向 dist、peer 只剩 `vue`（+ 可选 `vue-router`）。
//
// 页面不依赖任何 UI 框架，`element-plus` 因此不是 peer：装不装都能用。
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stage = path.join(root, '.pack')
const artifacts = path.join(root, '..', '..', '..', '..', '..', 'artifacts')

execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, stdio: 'inherit' })

const source = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
cpSync(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true })
for (const file of ['README.md', 'AGENTS.md']) {
  if (existsSync(path.join(root, file))) cpSync(path.join(root, file), path.join(stage, file))
}
// npm 包必须自带许可证正文；工作区里的包没有单独 LICENSE，沿用 Studio 根的那份。
const license = path.join(root, '..', '..', '..', '..', 'LICENSE')
if (existsSync(license)) cpSync(license, path.join(stage, 'LICENSE'))

const exportsMap = {
  '.': {
    types: './dist/frontend/standalone/index.d.ts',
    import: './dist/standalone.js'
  },
  './standalone': {
    types: './dist/frontend/standalone/index.d.ts',
    import: './dist/standalone.js'
  },
  './package.json': './package.json'
}
if (existsSync(path.join(root, 'dist/style.css'))) exportsMap['./style.css'] = './dist/style.css'

const manifest = {
  name: source.name,
  version: source.version,
  description: source.description,
  type: 'module',
  main: './dist/standalone.js',
  module: './dist/standalone.js',
  types: './dist/frontend/standalone/index.d.ts',
  sideEffects: ['**/*.css'],
  license: 'Apache-2.0',
  files: ['dist', 'README.md', 'AGENTS.md', 'LICENSE'],
  exports: exportsMap,
  peerDependencies: {
    vue: '^3.4.0',
    'vue-router': '^4.0.0 || ^5.0.0'
  },
  peerDependenciesMeta: {
    'vue-router': { optional: true }
  }
}
writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)

mkdirSync(artifacts, { recursive: true })
const filename = `${source.name.replace(/^@/, '').replace('/', '-')}-${source.version}.tgz`
execFileSync('bun', ['pm', 'pack', '--destination', artifacts], {
  cwd: stage,
  stdio: 'inherit'
})
console.log(`[iot-data] tarball: ${path.join(artifacts, filename)}`)
