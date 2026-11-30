// 包管理器守卫的回归测试。
//
// 这条判据是「整仓只有一棵依赖树」的唯一硬保障，而它的输入是 `npm_config_user_agent`
// 这个**字符串**：一旦有人为了「别让 npm 用户太难」放宽某个分支，症状不会立刻出现，
// 而是在下次有人绕过它装依赖（npm ci / pnpm install）之后才以 TS2307 / 两份 Vue 的形式爆出来。
// 所以这里钉住三件事：
//   1. 四种安装器各自的结论（npm / pnpm / yarn / bun）；
//   2. bun 的版本下限（低于 `engines.bun` 要响亮失败，不能「版本未知就放行」）；
//   3. 四个入口（仓库根 / ui / backend-ts / studio）**结论完全一致** —— 判据只有一份实现，
//      入口只是三行薄壳，任何一个入口漂移都说明有人复制了第二份。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MINIMUM_BUN, checkPackageManager, compareVersions, installerName } from '../lib/package-manager.mjs'

const here = dirname(fileURLToPath(import.meta.url))
/** studio 单独检出时 `studio/` 就是根；宿主里它多一层。两种形态都要能定位。 */
const studioRoot = resolve(here, '../..')
const repoRoot = existsSync(join(studioRoot, 'ui/package.json')) ? dirname(studioRoot) : studioRoot

const ua = (value) => (value === '' ? {} : { npm_config_user_agent: value })
const bun = (version) => `bun/${version} npm/? node/v22.23.5 linux x64`

test('installerName：取 UA 的第一段，没有 UA 时为空串', () => {
  assert.equal(installerName(ua('bun/1.4.2 npm/? node/v22.23.5')), 'bun')
  assert.equal(installerName(ua('npm/10.9.9 node/v22.23.5 workspaces/false')), 'npm')
  assert.equal(installerName(ua('')), '')
})

test('compareVersions：按数字比较前三段，忽略 +<sha> 后缀', () => {
  assert.equal(compareVersions('1.4.2', '1.4.2'), 0)
  assert.equal(compareVersions('1.4.2+abc1234', '1.4.2'), 0)
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1)
  assert.equal(compareVersions('1.4.1', '1.4.2'), -1)
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1)
})

test('npm / pnpm / yarn 一律拒绝，且报告里给的是 bun 的安装路径', () => {
  for (const name of ['npm', 'pnpm', 'yarn']) {
    const result = checkPackageManager(ua(`${name}/9.0.0 node/v22.23.5 linux x64`))
    assert.equal(result.ok, false, `${name} 必须被拒`)
    assert.match(result.report, new RegExp(`当前是 ${name}`))
    // 修复路径必须是 bun，不能残留 npm / pnpm 的命令。
    assert.match(result.report, /bun install/)
    assert.doesNotMatch(result.report, new RegExp(`\\b${name} (ci|install|run)\\b`))
  }
})

test('bun 低于下限拒绝，恰好等于下限放行（下限来自包清单，不另写一份）', () => {
  const manifest = JSON.parse(readFileSync(join(studioRoot, 'package.json'), 'utf8'))
  const declared = /^bun@(.+)$/.exec(manifest.packageManager ?? '')?.[1]
  const engineFloor = (manifest.engines?.bun ?? '').replace(/^>=\s*/, '')
  // 三方一致：实现里的常量、package.json 的 packageManager、engines.bun。
  assert.equal(MINIMUM_BUN, declared, 'studio/package.json 的 packageManager 与 MINIMUM_BUN 必须一致')
  if (engineFloor) assert.equal(MINIMUM_BUN, engineFloor, 'engines.bun 与 MINIMUM_BUN 必须一致')

  assert.equal(checkPackageManager(ua(bun(MINIMUM_BUN))).ok, true)
  const older = checkPackageManager(ua(bun('0.8.0')))
  assert.equal(older.ok, false)
  assert.match(older.report, /bun 版本过低/)
})

test('没有 UA（手动调用 / CI 直接调用）放行，不制造假失败', () => {
  assert.deepEqual(checkPackageManager(ua('')), { ok: true })
})

test('四个入口的结论逐条一致（判据只有一份实现）', () => {
  const entries = [
    'scripts/assert-package-manager.mjs',
    'ui/scripts/assert-package-manager.mjs',
    'backend-ts/scripts/assert-package-manager.mjs',
    join(studioRoot, 'scripts/assert-package-manager.mjs')
  ].map((rel) => (rel.startsWith('/') ? rel : join(repoRoot, rel)))

  const agents = [
    'npm/10.9.9 node/v22.23.5 linux x64 workspaces/false',
    'pnpm/9.12.0 npm/? node/v22.23.5 linux x64',
    'yarn/1.22.22 npm/? node/v22.23.5 linux x64',
    bun('0.8.0'),
    bun('1.4.1'),
    bun(MINIMUM_BUN),
    ''
  ]

  const results = new Map()
  for (const entry of entries) {
    // 宿主里 studio 是 submodule，单独检出时没有 ui/ 与 backend-ts/ —— 只跑存在的入口。
    if (!existsSync(entry)) continue
    const codes = agents.map((agent) => {
      try {
        execFileSync(process.execPath, [entry], {
          env: agent === '' ? { PATH: process.env.PATH } : { PATH: process.env.PATH, npm_config_user_agent: agent },
          stdio: 'ignore'
        })
        return 0
      } catch (error) {
        return error.status ?? 1
      }
    })
    results.set(entry, codes.join(','))
  }

  assert.ok(results.size >= 1, '一个入口都没找到，说明路径推导坏了')
  const distinct = new Set(results.values())
  assert.equal(
    distinct.size,
    1,
    `入口结论不一致：\n${[...results].map(([file, codes]) => `  ${codes}  ${file}`).join('\n')}`
  )
  // 期望形状：前三个安装器红、两个旧 bun 红、当前 bun 与「无 UA」绿。
  assert.equal([...distinct][0], '1,1,1,1,1,0,0')
})
