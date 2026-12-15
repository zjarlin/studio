import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createLockedDependencyResolver, readBunLock } from './locked-dependencies.mjs'
import { hostRootFrom, requireFrom } from '../lib/packages.mjs'

const root = hostRootFrom(import.meta.url)
const semver = requireFrom(root)('semver')

/**
 * 下面三条钉的是**宿主仓库**（water-treatment）里那份 `bun.lock` 的具体解析结果：
 * `qs` 来自 ui-kit 声明的 `^6.13.0`、`vite` 的嵌套副本键是 `app-admin/vite`（`app-admin` 是
 * `ui/package.json` 的 name）。studio 单独检出（GitHub Actions 的 zjarlin/studio 仓库）时
 * 没有 `ui/`，这些名字与版本都不存在 —— 那不是回归，是另一种检出形态。
 *
 * 判定用与 `hostRootFrom` 同一口径（宿主根下 `ui/` 必须是真的目录）：只判文件存在会把
 * 历史遗留的 `/tmp/ui -> 宿主/ui` 软链误当宿主。
 */
const hostMode = (() => {
  const ui = path.join(root, 'ui')
  if (!fs.existsSync(path.join(ui, 'package.json'))) return false
  try {
    return fs.realpathSync(ui) === path.join(fs.realpathSync(root), 'ui')
  } catch {
    return false
  }
})()
const hostOnly = hostMode ? test : (name) => test(name, { skip: '仅宿主检出（studio 单独检出没有宿主 bun.lock 的那几条 importer）' }, () => {})

function source(file, module, typeOnly = false) {
  return [{ path: file, imports: [{ module, target: null, typeOnly }] }]
}

/** 造一个「假仓库根」，里面只有 studio 工作区与一份 bun.lock。 */
function fixtureRoot({ dependency = 'example', declared = '^1.0.0', specifier, version = '1.0.1', integrity = 'sha512-proof' } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'page-symbol-lock-'))
  const packageDirectory = path.join(directory, 'studio/packages/a')
  fs.mkdirSync(packageDirectory, { recursive: true })
  fs.writeFileSync(path.join(packageDirectory, 'package.json'), JSON.stringify({ name: 'fixture-a', dependencies: { [dependency]: declared } }))
  writeLock(directory, {
    workspaces: { 'studio/packages/a': { name: 'fixture-a', dependencies: { [dependency]: specifier ?? declared } } },
    packages: { [dependency]: [`${dependency}@${version}`, `https://registry.example/${dependency}`, {}, integrity] },
  })
  return directory
}

/**
 * 写 bun.lock。**故意带尾逗号**：真实文件就是这样（bun 的 JSONC 风格），
 * 解析器必须能吃下它，用 `JSON.stringify` 反而测不出这一条。
 */
function writeLock(directory, content) {
  const text = JSON.stringify(content, null, 2)
  fs.writeFileSync(path.join(directory, 'bun.lock'), text.replace(/\n}/g, ',\n}'))
}

function readLock(directory) {
  return JSON.parse(fs.readFileSync(path.join(directory, 'bun.lock'), 'utf8').replace(/,(\s*[}\]])/g, '$1'))
}

function writeLockObject(directory, content) {
  fs.writeFileSync(path.join(directory, 'bun.lock'), JSON.stringify(content, null, 2))
}

function fixtureSource(module, file = 'studio/packages/a/Input.vue') {
  return source(file, module)
}

test('读得到根 bun.lock，并且能吃掉尾逗号', () => {
  const read = readBunLock(root)
  assert.equal(read.file, 'bun.lock')
  assert.match(read.sha256, /^[a-f0-9]{64}$/)
  assert.ok(Object.keys(read.lock.packages).length > 100)
})

hostOnly('qs 使用 @zjarlin/http 声明的锁定版本，而不是 latest', () => {
  const resolver = createLockedDependencyResolver(root, { semver })
  const locked = resolver('qs', source('studio/packages/common/infra-ui/http/frontend/axios-client/service.ts', 'qs'))
  assert.equal(locked.version, '6.17.1')
  assert.deepEqual(locked.proofs.map((proof) => proof.importer), ['studio/packages/common/infra-ui/http'])
  assert.equal(new Set(locked.proofs.map((proof) => proof.declared)).size, 1)
  assert.equal(locked.lockFile, 'bun.lock')
  assert.match(locked.lockSha256, /^[a-f0-9]{64}$/)
})

hostOnly('cropperjs 继续按锁定版本解析', () => {
  const resolver = createLockedDependencyResolver(root, { semver })
  const locked = resolver('cropperjs', source('studio/packages/common/components/ui-uploader/frontend/cropper/src/CropperAvatar.vue', 'cropperjs'))
  // 2026-12 升到 2.x（Options 对象 → Web Components 的一次重写），封装见组件目录的 README。
  assert.equal(locked.version, '2.3.1')
  assert.equal(locked.proofs[0].declared, '^2.3.1')
})

hostOnly('ui 与 studio 的 vite 共享仓库根那一份，不再有嵌套副本', () => {
  const resolver = createLockedDependencyResolver(root, { semver })
  const locked = resolver('vite', source('ui/vite.config.ts', 'vite'))
  // 2026-12 修掉的隐患：`scada-symbols` 的 peer 曾被写成精确值 `8.3.6`，
  // bun 于是在 `ui/node_modules/vite` 里嵌一份旧副本（Node 解析优先命中它，
  // 根 `vite` 的升级对它无效）。peer 改回 `^8.0.0` 后只剩根那一份。
  assert.equal(locked.version, '8.4.1')
  assert.equal(locked.proofs[0].lockKey, 'vite')
})

test('未声明、虚拟模块和 type-only 导入不会被误当成 npm 依赖', () => {
  const resolver = createLockedDependencyResolver(root, { semver })
  assert.equal(resolver('virtual:page-catalog', fixtureSource('virtual:page-catalog')), null)
  assert.equal(resolver('@missing/undeclared', fixtureSource('@missing/undeclared')), null)
  assert.equal(resolver('@zjarlin/config-center', fixtureSource('@zjarlin/config-center')), null)
  assert.equal(resolver('example', source('studio/packages/common/ui-kit/frontend/http/service.ts', 'example', true)), null)
})

test('workspace 链接没有 integrity，不算可锁定的 npm 依赖', () => {
  const directory = fixtureRoot()
  try {
    const lock = readLock(directory)
    lock.packages['@fixture/linked'] = ['@fixture/linked@workspace:studio/packages/b', {}]
    writeLockObject(directory, lock)
    const packageB = path.join(directory, 'studio/packages/b')
    fs.mkdirSync(packageB, { recursive: true })
    fs.writeFileSync(path.join(packageB, 'package.json'), JSON.stringify({ name: 'fixture-b', dependencies: { '@fixture/linked': 'workspace:*' } }))
    lock.workspaces['studio/packages/b'] = { name: 'fixture-b', dependencies: { '@fixture/linked': 'workspace:*' } }
    writeLockObject(directory, lock)
    assert.equal(createLockedDependencyResolver(directory, { semver })('@fixture/linked', fixtureSource('@fixture/linked', 'studio/packages/b/Input.vue')), null)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('锁定记录缺 integrity 或版本不满足声明时拒绝', () => {
  const missingIntegrity = fixtureRoot({ integrity: null })
  const incompatible = fixtureRoot({ version: '2.0.0' })
  try {
    assert.equal(createLockedDependencyResolver(missingIntegrity, { semver })('example', fixtureSource('example')), null)
    assert.equal(createLockedDependencyResolver(incompatible, { semver })('example', fixtureSource('example')), null)
  } finally {
    fs.rmSync(missingIntegrity, { recursive: true, force: true })
    fs.rmSync(incompatible, { recursive: true, force: true })
  }
})

test('声明与锁里记的 spec 不一致、或不存在的 lock 都拒绝', () => {
  const mismatch = fixtureRoot({ specifier: '^2.0.0', version: '1.0.1' })
  const missingLock = fs.mkdtempSync(path.join(os.tmpdir(), 'page-symbol-lock-missing-'))
  try {
    assert.equal(createLockedDependencyResolver(mismatch, { semver })('example', fixtureSource('example')), null)
    assert.equal(createLockedDependencyResolver(missingLock, { semver })('example', fixtureSource('example')), null)
  } finally {
    fs.rmSync(mismatch, { recursive: true, force: true })
    fs.rmSync(missingLock, { recursive: true, force: true })
  }
})

test('具名 catalog:<组> 按锁文件里的 catalogs 分组解析，不把字面量当 semver 范围', () => {
  const directory = fixtureRoot({ declared: 'catalog:frontend' })
  const peer = fixtureRoot({ declared: 'catalog:peer', version: '1.0.1' })
  try {
    const lock = readLock(directory)
    lock.catalogs = { frontend: { example: '1.0.1' } }
    writeLockObject(directory, lock)
    const locked = createLockedDependencyResolver(directory, { semver })('example', fixtureSource('example'))
    assert.equal(locked.version, '1.0.1')
    assert.equal(locked.proofs[0].declared, 'catalog:frontend')
    assert.equal(locked.proofs[0].range, '1.0.1')

    const peerLock = readLock(peer)
    peerLock.catalogs = { peer: { example: '^1.0.0' } }
    writeLockObject(peer, peerLock)
    const peerLocked = createLockedDependencyResolver(peer, { semver })('example', fixtureSource('example'))
    assert.equal(peerLocked.version, '1.0.1')
    assert.equal(peerLocked.proofs[0].range, '^1.0.0')
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
    fs.rmSync(peer, { recursive: true, force: true })
  }
})

test('同一依赖来自不同源码包且锁定版本冲突时明确失败', () => {
  const directory = fixtureRoot()
  try {
    const packageB = path.join(directory, 'studio/packages/b')
    fs.mkdirSync(packageB, { recursive: true })
    fs.writeFileSync(path.join(packageB, 'package.json'), JSON.stringify({ name: 'fixture-b', dependencies: { example: '^1.0.0' } }))
    const lock = readLock(directory)
    lock.workspaces['studio/packages/b'] = { name: 'fixture-b', dependencies: { example: '^1.0.0' } }
    lock.packages['fixture-b/example'] = ['example@1.0.2', 'https://registry.example/example', {}, 'sha512-other']
    writeLockObject(directory, lock)
    const sources = [...fixtureSource('example', 'studio/packages/a/Input.vue'), ...fixtureSource('example', 'studio/packages/b/Input.vue')]
    assert.throws(() => createLockedDependencyResolver(directory, { semver })('example', sources), /源码包锁定版本冲突/)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
