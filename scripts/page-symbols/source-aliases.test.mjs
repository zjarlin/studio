import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createSourceAliasResolver } from './source-aliases.mjs'

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url))
const require = createRequire(path.join(repositoryRoot, 'ui/package.json'))
const ts = require('typescript')

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

test('模板入口使用最近的 tsconfig，并解析注释中的别名与扩展名', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'source-aliases-template-'))
  try {
    const app = path.join(root, 'studio/templates/admin-shell')
    write(path.join(app, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }))
    write(path.join(app, 'tsconfig.json'), `{\n  // 最近配置优先\n  "extends": "./tsconfig.base.json"\n}\n`)
    write(path.join(app, 'src/locales/index.ts'), 'export const t = String\n')
    write(path.join(app, 'src/features/examples/DemoNotice.vue'), '<template><div /></template>\n')
    write(path.join(app, 'src/pages/example.vue'), '<template><div /></template>\n')
    const resolver = createSourceAliasResolver(root, { ts })
    assert.equal(resolver.resolve('@/locales', 'studio/templates/admin-shell/src/pages/example.vue'), 'studio/templates/admin-shell/src/locales/index.ts')
    assert.equal(resolver.resolve('@/features/examples/DemoNotice.vue', 'studio/templates/admin-shell/src/pages/example.vue'), 'studio/templates/admin-shell/src/features/examples/DemoNotice.vue')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('真实宿主与模板分别解析到各自源码根', () => {
  const resolver = createSourceAliasResolver(repositoryRoot, { ts })
  assert.equal(resolver.resolve('@/config', 'ui/src/pages/home/index.vue'), 'ui/src/config.ts')
  assert.equal(
    resolver.resolve('@/locales', 'studio/packages/common/cli/templates/admin-shell/src/pages/home.vue'),
    'studio/packages/common/cli/templates/admin-shell/src/locales/index.ts',
  )
  const withHostFallback = createSourceAliasResolver(repositoryRoot, { ts, fallbackConfig: path.join(repositoryRoot, 'ui/tsconfig.json') })
  assert.equal(withHostFallback.resolve('@/config', 'studio/packages/biz/iot/preview-wrapper.vue'), 'ui/src/config.ts')
  assert.equal(
    resolver.resolve('@ui-kit/locales', 'studio/packages/common/cli/templates/admin-shell/src/pages/home.vue'),
    'studio/packages/common/ui-kit/src/locales/index.ts',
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
    write(path.join(root, 'studio/pnpm-workspace.yaml'), 'packages:\n  - packages/*/*\n')
    write(path.join(root, 'studio/packages/common/ui-kit/package.json'), JSON.stringify({ name: '@scope/ui-kit' }))
    write(path.join(root, 'studio/packages/common/ui-kit/src/locales/index.ts'), 'export const t = String\n')
    write(path.join(root, 'studio/packages/other/ui-kit/package.json'), JSON.stringify({ name: '@scope/not-listed' }))
    write(path.join(root, 'studio/packages/other/ui-kit/src/index.ts'), 'export const value = true\n')
    write(path.join(root, 'studio/packages/common/cli/templates/admin-shell/tsconfig.json'), JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: {
          '@ui-kit/*': ['node_modules/@scope/ui-kit/src/*'],
          '@missing/*': ['node_modules/@scope/missing/src/*'],
          '@escape/*': ['node_modules/@scope/ui-kit/../../../outside/*'],
        },
      },
    }))
    write(path.join(root, 'studio/packages/common/cli/templates/admin-shell/src/page.ts'), 'export const page = true\n')
    const resolver = createSourceAliasResolver(root, { ts })
    const sourceFile = 'studio/packages/common/cli/templates/admin-shell/src/page.ts'
    assert.equal(resolver.resolve('@ui-kit/locales', sourceFile), 'studio/packages/common/ui-kit/src/locales/index.ts')
    assert.equal(resolver.resolve('@ui-kit/features/missing', sourceFile), null)
    assert.equal(resolver.resolve('@missing/value', sourceFile), null)
    assert.equal(resolver.resolve('@escape/value', sourceFile), null)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
