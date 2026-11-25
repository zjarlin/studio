import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createLockedDependencyResolver } from './locked-dependencies.mjs'

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url))
const requestedRoot = path.resolve(process.env.PAGE_SYMBOL_ROOT ?? process.argv[2] ?? repositoryRoot)
const root = fs.existsSync(path.join(requestedRoot, 'ui/package.json'))
  ? requestedRoot
  : path.resolve(requestedRoot, '..')
const require = createRequire(path.join(root, 'ui/package.json'))
const yaml = require('js-yaml')
const semver = require('semver')

function source(file, module, typeOnly = false) {
  return [{ path: file, imports: [{ module, target: null, typeOnly }] }]
}

function fixtureRoot({ dependency = 'example', declared = '^1.0.0', specifier, version = '1.0.1', integrity = 'sha512-proof' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'page-symbol-lock-'))
  const packageDirectory = path.join(directory, 'studio/packages/a')
  fs.mkdirSync(packageDirectory, { recursive: true })
  fs.writeFileSync(path.join(packageDirectory, 'package.json'), JSON.stringify({ dependencies: { [dependency]: declared } }))
  const lock = {
    importers: {
      'packages/a': {
        dependencies: {
          [dependency]: { specifier: specifier ?? declared, version },
        },
      },
    },
    packages: {
      [`${dependency}@${version.split('(')[0]}`]: integrity ? { resolution: { integrity } } : {},
    },
  }
  fs.writeFileSync(path.join(directory, 'studio/pnpm-lock.yaml'), yaml.dump(lock))
  return directory
}

function fixtureSource(module, file = 'studio/packages/a/Input.vue') {
  return source(file, module)
}

test('qs 使用 ui-kit 声明的锁定版本，而不是 latest', () => {
  const resolver = createLockedDependencyResolver(root, { yaml, semver })
  const locked = resolver('qs', source('studio/packages/common/ui-kit/frontend/http/service.ts', 'qs'))
  assert.equal(locked.version, '6.17.1')
  assert.deepEqual(locked.proofs.map((proof) => proof.importer), ['packages/common/ui-kit'])
  assert.equal(new Set(locked.proofs.map((proof) => proof.declared)).size, 1)
  assert.match(locked.lockSha256, /^[a-f0-9]{64}$/)
})

test('cropperjs 继续按锁定版本解析', () => {
  const resolver = createLockedDependencyResolver(root, { yaml, semver })
  const locked = resolver('cropperjs', source('studio/packages/common/ui-kit/frontend/components/cropper/src/CropperAvatar.vue', 'cropperjs'))
  assert.equal(locked.version, '1.7.0')
  assert.equal(locked.proofs[0].declared, '^1.6.1')
})

test('未声明、虚拟模块和 type-only 导入不会被误当成 npm 依赖', () => {
  const resolver = createLockedDependencyResolver(root, { yaml, semver })
  assert.equal(resolver('virtual:page-catalog', fixtureSource('virtual:page-catalog')), null)
  assert.equal(resolver('@missing/undeclared', fixtureSource('@missing/undeclared')), null)
  assert.equal(resolver('@zjarlin/config-center', fixtureSource('@zjarlin/config-center')), null)
  assert.equal(resolver('example', source('studio/packages/common/ui-kit/frontend/http/service.ts', 'example', true)), null)
})

test('锁定记录缺 integrity 或版本不满足声明时拒绝', () => {
  const missingIntegrity = fixtureRoot({ integrity: null })
  const incompatible = fixtureRoot({ version: '2.0.0' })
  try {
    assert.equal(createLockedDependencyResolver(missingIntegrity, { yaml, semver })('example', fixtureSource('example')), null)
    assert.equal(createLockedDependencyResolver(incompatible, { yaml, semver })('example', fixtureSource('example')), null)
  } finally {
    fs.rmSync(missingIntegrity, { recursive: true, force: true })
    fs.rmSync(incompatible, { recursive: true, force: true })
  }
})

test('声明与 lock specifier 不一致、patch_hash 或不存在的 lock 都拒绝', () => {
  const mismatch = fixtureRoot({ specifier: '^2.0.0', version: '1.0.1' })
  const patched = fixtureRoot({ version: '1.0.1(patch_hash=unsafe)' })
  const missingLock = fs.mkdtempSync(path.join(os.tmpdir(), 'page-symbol-lock-missing-'))
  try {
    assert.equal(createLockedDependencyResolver(mismatch, { yaml, semver })('example', fixtureSource('example')), null)
    assert.equal(createLockedDependencyResolver(patched, { yaml, semver })('example', fixtureSource('example')), null)
    assert.equal(createLockedDependencyResolver(missingLock, { yaml, semver })('example', fixtureSource('example')), null)
  } finally {
    fs.rmSync(mismatch, { recursive: true, force: true })
    fs.rmSync(patched, { recursive: true, force: true })
    fs.rmSync(missingLock, { recursive: true, force: true })
  }
})

test('同一依赖来自不同源码包且锁定版本冲突时明确失败', () => {
  const directory = fixtureRoot()
  try {
    const packageB = path.join(directory, 'studio/packages/b')
    fs.mkdirSync(packageB, { recursive: true })
    fs.writeFileSync(path.join(packageB, 'package.json'), JSON.stringify({ dependencies: { example: '^1.0.0' } }))
    const lockFile = path.join(directory, 'studio/pnpm-lock.yaml')
    const lock = yaml.load(fs.readFileSync(lockFile, 'utf8'))
    lock.importers['packages/b'] = { dependencies: { example: { specifier: '^1.0.0', version: '1.0.2' } } }
    lock.packages['example@1.0.2'] = { resolution: { integrity: 'sha512-other' } }
    fs.writeFileSync(lockFile, yaml.dump(lock))
    const sources = [...fixtureSource('example', 'studio/packages/a/Input.vue'), ...fixtureSource('example', 'studio/packages/b/Input.vue')]
    assert.throws(() => createLockedDependencyResolver(directory, { yaml, semver })('example', sources), /源码包锁定版本冲突/)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
