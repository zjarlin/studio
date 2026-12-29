import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createSourceAliasResolver } from '../source-aliases.mjs'
import { hostRootFrom, requireFrom } from '../../lib/packages.mjs'

const repositoryRoot = hostRootFrom(import.meta.url)
const require = requireFrom(repositoryRoot)
const ts = require('typescript')

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

test('入口使用最近的 tsconfig，并解析注释中的别名与扩展名', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'source-aliases-nearest-'))
  try {
    const app = path.join(root, 'studio/packages/example-shell')
    write(path.join(app, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }))
    write(path.join(app, 'tsconfig.json'), `{\n  // 最近配置优先\n  "extends": "./tsconfig.base.json"\n}\n`)
    write(path.join(app, 'src/locales/index.ts'), 'export const t = String\n')
    write(path.join(app, 'src/features/examples/DemoNotice.vue'), '<template><div /></template>\n')
    write(path.join(app, 'src/pages/example.vue'), '<template><div /></template>\n')
    const resolver = createSourceAliasResolver(root, { ts })
    assert.equal(resolver.resolve('@/locales', 'studio/packages/example-shell/src/pages/example.vue'), 'studio/packages/example-shell/src/locales/index.ts')
    assert.equal(resolver.resolve('@/features/examples/DemoNotice.vue', 'studio/packages/example-shell/src/pages/example.vue'), 'studio/packages/example-shell/src/features/examples/DemoNotice.vue')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 这条用例守的是两条**只在宿主检出里成立**的语义：
//   1. `@/` 落到宿主 `ui/src/**`；
//   2. 包内源码（`studio/packages/**`）解释不了的说明符回落到宿主 `ui/tsconfig.json`。
//
// studio 单独检出（`zjarlin/studio` 仓库）没有宿主 `ui/`，两条都无从谈起 ——
// 跳过而不是改成「两种形态各断言一遍」：后者会让用例在宿主里绿、在单独检出里断言一个
// 不存在的目录，制造一个看起来像回归的假红。宿主形态由本仓的宿主构建（TeamCity）覆盖。
const hostMode = path.join(repositoryRoot, 'ui', 'tsconfig.json')
const describeIfHost = fs.existsSync(hostMode) ? test : test.skip

describeIfHost('真实宿主解析到宿主源码根，包内源码可回落到宿主配置', () => {
  const resolver = createSourceAliasResolver(repositoryRoot, { ts })
  // 断言的是「`@/` 落到宿主 `ui/src/**`」这条别名语义，不是某个具体文件：
  // `@/config` 已经随配置中心下沉到 `@zjarlin/config-center/host` 一起删掉，
  // 旧的 `@/router` 也已随 `ui/src/router.ts` 删除。这里选 `@/App.vue`，
  // 它是宿主壳里最稳定的真实文件。
  assert.equal(resolver.resolve('@/App.vue', 'ui/src/pages/home/index.vue'), 'ui/src/App.vue')
  // 断言的是「精确子入口 + 通配都按包名解析到源码」这条语义：`@ui-kit/locales` 已随
  // 词条表搬进 `@zjarlin/i18n` 而退役，写死它只会变成「文件删了这条测试就红」。
  assert.equal(
    resolver.resolve('@zjarlin/i18n/host', 'ui/src/pages/home/index.vue'),
    'studio/packages/common/infra-ui/i18n/frontend/host.ts',
  )
  assert.equal(
    resolver.resolve('@zjarlin/i18n/shared', 'ui/src/pages/home/index.vue'),
    'studio/packages/common/infra-ui/i18n/shared/index.ts',
  )
  const withHostFallback = createSourceAliasResolver(repositoryRoot, { ts, fallbackConfig: hostMode })
  assert.equal(
    withHostFallback.resolve('@/App.vue', 'studio/packages/biz/iot/iot-device/frontend/views/iot/assets/index.vue'),
    'ui/src/App.vue',
  )
})

test('越界、缺失文件和无别名配置都返回空', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'source-aliases-negative-'))
  const root = path.join(parent, 'repo')
  try {
    write(path.join(parent, 'outside.ts'), 'export const outside = true\n')
    write(path.join(root, 'app/tsconfig.json'), JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@outside/*': ['../outside.ts'], '@missing/*': ['src/missing/*'] } } }))
    write(path.join(root, 'app/src/page.ts'), 'export const page = true\n')
    const resolver = createSourceAliasResolver(root, { ts })
    assert.equal(resolver.resolve('@outside/value', 'app/src/page.ts'), null)
    assert.equal(resolver.resolve('@missing/value', 'app/src/page.ts'), null)
    assert.equal(resolver.resolve('@anything', 'outside/page.ts'), null)
  } finally {
    fs.rmSync(parent, { recursive: true, force: true })
  }
})

test('workspace 别名只解析已声明包且拒绝缺失导出与越界目标', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'source-aliases-workspace-'))
  try {
    write(path.join(root, 'studio/package.json'), JSON.stringify({ name: 'studio', private: true, workspaces: ['packages/*/*', 'packages/*/*/*'] }))
    write(path.join(root, 'studio/packages/common/infra-ui/ui-data-view/package.json'), JSON.stringify({
      name: '@zjarlin/ui-data-view',
      exports: { './qrcode': './frontend/qrcode/index.ts' },
    }))
    write(path.join(root, 'studio/packages/common/infra-ui/ui-data-view/frontend/qrcode/index.ts'), 'export const t = String\n')
    write(path.join(root, 'studio/packages/other/ui-data-view/package.json'), JSON.stringify({ name: '@scope/not-listed' }))
    write(path.join(root, 'studio/packages/other/ui-data-view/src/index.ts'), 'export const value = true\n')
    write(path.join(root, 'studio/packages/biz/iot/iot-device/tsconfig.json'), JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: {
          '@zjarlin/ui-data-view/*': ['node_modules/@zjarlin/ui-data-view/frontend/*'],
          '@missing/*': ['node_modules/@scope/missing/src/*'],
          '@escape/*': ['node_modules/@zjarlin/ui-data-view/../../../outside/*'],
        },
      },
    }))
    write(path.join(root, 'studio/packages/biz/iot/iot-device/frontend/page.ts'), 'export const page = true\n')
    const resolver = createSourceAliasResolver(root, { ts })
    const sourceFile = 'studio/packages/biz/iot/iot-device/frontend/page.ts'
    assert.equal(resolver.resolve('@zjarlin/ui-data-view/qrcode', sourceFile), 'studio/packages/common/infra-ui/ui-data-view/frontend/qrcode/index.ts')
    assert.equal(resolver.resolve('@zjarlin/ui-data-view/features/missing', sourceFile), null)
    assert.equal(resolver.resolve('@missing/value', sourceFile), null)
    assert.equal(resolver.resolve('@escape/value', sourceFile), null)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
