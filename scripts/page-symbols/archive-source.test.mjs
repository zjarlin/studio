import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createArchiveReader } from './archive-source.mjs'

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')

const baseline = 'export const value = "original"\n'

function fixture({ actual = 'export const value = "current"\n', archived = baseline, override } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'page-symbol-archive-'))
  const output = path.join(root, 'output')
  const file = 'studio/packages/a/index.ts'
  const manifest = {
    sources: [{ path: file, sha256: hash(baseline) }],
    entries: [{ files: [{ path: file }], package: 'packages/a.json' }],
  }
  fs.mkdirSync(path.join(root, 'studio/packages/a'), { recursive: true })
  fs.mkdirSync(path.join(output, 'packages'), { recursive: true })
  fs.writeFileSync(path.join(root, file), actual)
  fs.writeFileSync(path.join(output, 'packages/a.json'), JSON.stringify({ files: [{ path: file, content: archived }] }))
  if (override) {
    const value = {
      version: 1,
      sources: [{ path: file, sha256: hash(actual), reason: '测试后续源码覆盖', ...override }],
    }
    fs.writeFileSync(path.join(output, 'source-overrides.json'), JSON.stringify(value))
  }
  return { root, output, file, manifest }
}

function remove(fixtureValue) {
  fs.rmSync(fixtureValue.root, { recursive: true, force: true })
}

test('未覆盖的源码漂移继续读取 immutable 归档', () => {
  const value = fixture()
  try {
    const result = createArchiveReader(value.root, value.output, value.manifest)(value.file)
    assert.equal(result.content, baseline)
    assert.equal(result.restored, true)
  } finally {
    remove(value)
  }
})

test('hash 匹配的显式覆盖读取当前源码并保留覆盖标记', () => {
  const value = fixture({ override: {} })
  try {
    const result = createArchiveReader(value.root, value.output, value.manifest)(value.file)
    assert.equal(result.content, 'export const value = "current"\n')
    assert.equal(result.restored, false)
    assert.equal(result.override, true)
  } finally {
    remove(value)
  }
})

test('覆盖 hash 不匹配时明确拒绝', () => {
  const value = fixture({ override: { sha256: '0'.repeat(64) } })
  try {
    assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(value.file), /源码覆盖hash不匹配/)
  } finally {
    remove(value)
  }
})

test('显式新增源码必须带 newSource 且通过 hash 校验', () => {
  const value = fixture()
  const added = 'studio/packages/a/profile-account.ts'
  const content = 'export const profile = true\n'
  try {
    fs.writeFileSync(path.join(value.root, added), content)
    fs.writeFileSync(path.join(value.output, 'source-overrides.json'), JSON.stringify({
      version: 1,
      sources: [{ path: added, sha256: hash(content), reason: '抽取后的新源码', newSource: true }],
    }))
    const result = createArchiveReader(value.root, value.output, value.manifest)(added)
    assert.equal(result.content, content)
    assert.equal(result.override, true)
  } finally {
    remove(value)
  }
})

test('覆盖清单拒绝未登记路径、不安全路径、空理由和重复项', () => {
  for (const [sources, pattern] of [
    [[{ path: 'studio/packages/a/missing.ts', sha256: hash('x'), reason: '测试' }], /未登记/],
    [[{ path: '../outside.ts', sha256: hash('x'), reason: '测试', newSource: true }], /不安全/],
    [[{ path: 'studio/packages/a/index.ts', sha256: hash('export const value = "current"\n'), reason: ' ' }], /缺少理由/],
    [[
      { path: 'studio/packages/a/index.ts', sha256: hash('export const value = "current"\n'), reason: '第一次' },
      { path: 'studio/packages/a/index.ts', sha256: hash('export const value = "current"\n'), reason: '第二次' },
    ], /重复/],
  ]) {
    const value = fixture()
    try {
      fs.writeFileSync(path.join(value.output, 'source-overrides.json'), JSON.stringify({ version: 1, sources }))
      assert.throws(() => createArchiveReader(value.root, value.output, value.manifest), pattern)
    } finally {
      remove(value)
    }
  }
})
