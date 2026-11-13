// Node 的测试发现排除 node_modules，先解析 file: 包的真实路径；flat/legacy 布局都适用。
import { readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ui = fileURLToPath(new URL('..', import.meta.url))
const collect = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) return collect(file)
    return entry.name.endsWith('.test.mjs') ? [file] : []
  })
const files = ['ui-kit', 'config-center', 'feature-login'].flatMap((name) =>
  collect(realpathSync(join(ui, 'node_modules/@zjarlin', name, 'src')))
)
if (!files.length) throw new Error('未找到共享包测试；请先安装模板依赖')
const result = spawnSync(process.execPath, ['--test', ...files.sort()], {
  cwd: ui,
  stdio: 'inherit'
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
