import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createArchiveReader } from '../archive-source.mjs'

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex')

const baseline = 'export const value = "original"\n'

function fixture({ actual = 'export const value = "current"\n', archived = baseline, original = baseline, file = 'studio/packages/a/index.ts', encoding, override } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'page-symbol-archive-'))
  const output = path.join(root, 'output')
  const manifest = {
    sources: [{ path: file, sha256: hash(original) }],
    entries: [{ files: [{ path: file }], package: 'packages/a.json' }],
  }
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.mkdirSync(path.join(output, 'packages'), { recursive: true })
  fs.writeFileSync(path.join(root, file), actual)
  fs.writeFileSync(path.join(output, 'packages/a.json'), JSON.stringify({ files: [{ path: file, content: archived, ...(encoding ? { encoding } : {}) }] }))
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


test('已删除的登记文本从归档恢复且不重新写回源码目录', () => {
  const value = fixture()
  try {
    fs.unlinkSync(path.join(value.root, value.file))
    const result = createArchiveReader(value.root, value.output, value.manifest)(value.file)
    assert.deepEqual(result, { content: baseline, restored: true, archive: 'packages/a.json' })
    assert.equal(hash(result.content), value.manifest.sources[0].sha256)
    assert.equal(fs.existsSync(path.join(value.root, value.file)), false)
  } finally {
    remove(value)
  }
})

test('切片目录中的已删除源码沿用父目录不可变归档', () => {
  const value = fixture()
  try {
    const slicedOutput = path.join(value.output, 'slice')
    fs.mkdirSync(slicedOutput)
    fs.unlinkSync(path.join(value.root, value.file))
    const result = createArchiveReader(value.root, slicedOutput, value.manifest)(value.file)
    assert.deepEqual(result, { content: baseline, restored: true, archive: '../packages/a.json' })
  } finally {
    remove(value)
  }
})

test('已删除的二进制按原始字节校验并保持 base64 编码', () => {
  const original = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x80, 0x0a])
  const value = fixture({ file: 'studio/packages/a/icon.png', actual: original, original, archived: original.toString('base64'), encoding: 'base64' })
  try {
    fs.unlinkSync(path.join(value.root, value.file))
    const read = createArchiveReader(value.root, value.output, value.manifest)
    assert.throws(() => read(value.file), /binary-asset-provider-required/)
    const result = read(value.file, { binary: true })
    assert.equal(result.restored, true)
    assert.equal(result.encoding, 'base64')
    assert.deepEqual(Buffer.from(result.content, result.encoding), original)
    assert.equal(hash(Buffer.from(result.content, result.encoding)), value.manifest.sources[0].sha256)
  } finally {
    remove(value)
  }
})

test('已删除的登记源码缺少归档时明确拒绝', () => {
  const value = fixture()
  try {
    fs.unlinkSync(path.join(value.root, value.file))
    fs.unlinkSync(path.join(value.output, 'packages/a.json'))
    assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(value.file), /原稿已变化或删除且缺少归档/)
  } finally {
    remove(value)
  }
})

test('已删除的源码拒绝归档结构错误、遗漏文件、错误编码与 hash 损坏', () => {
  for (const [sourcePackage, pattern] of [
    [null, /原稿归档格式无效/],
    [{ files: {} }, /原稿归档格式无效/],
    [{ files: [] }, /原稿归档格式无效/],
    [{ files: [{ path: 'other.ts', content: baseline }] }, /原稿归档格式无效/],
    [{ files: [{ path: 'studio/packages/a/index.ts', content: 123 }] }, /原稿归档格式无效/],
    [{ files: [{ path: 'studio/packages/a/index.ts', content: baseline, encoding: 'base64' }] }, /原稿归档格式无效/],
    [{ files: [{ path: 'studio/packages/a/index.ts', content: 'corrupt' }] }, /原稿归档hash不匹配/],
  ]) {
    const value = fixture()
    try {
      fs.unlinkSync(path.join(value.root, value.file))
      fs.writeFileSync(path.join(value.output, 'packages/a.json'), JSON.stringify(sourcePackage))
      assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(value.file), pattern)
    } finally {
      remove(value)
    }
  }
})

test('二进制归档缺少编码或字节 hash 错误时明确拒绝', () => {
  for (const [encoding, archived, pattern] of [
    [undefined, Buffer.from('original').toString('base64'), /原稿归档格式无效/],
    ['base64', Buffer.from('corrupt').toString('base64'), /原稿归档hash不匹配/],
    ['base64', '!!!!', /原稿归档格式无效/],
  ]) {
    const value = fixture({ file: 'studio/packages/a/icon.png', actual: 'original', original: 'original', archived, encoding })
    try {
      fs.unlinkSync(path.join(value.root, value.file))
      assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(value.file, { binary: true }), pattern)
    } finally {
      remove(value)
    }
  }
})

test('已删除的显式覆盖稿保留 ENOENT，不能回退到历史归档', () => {
  const value = fixture({ override: {} })
  try {
    fs.unlinkSync(path.join(value.root, value.file))
    assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(value.file), { code: 'ENOENT' })
  } finally {
    remove(value)
  }
})

test('已删除的显式新增源码与未登记源码均保留 ENOENT', () => {
  for (const newSource of [false, true]) {
    const value = fixture()
    const added = 'studio/packages/a/missing.ts'
    try {
      if (newSource) {
        fs.writeFileSync(path.join(value.output, 'source-overrides.json'), JSON.stringify({
          version: 1,
          sources: [{ path: added, sha256: hash('new'), reason: '测试新增源码必须存在', newSource: true }],
        }))
      }
      assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(added), { code: 'ENOENT' })
    } finally {
      remove(value)
    }
  }
})

test('源码路径变为目录时传播 EISDIR，不能掩盖为归档恢复', () => {
  const value = fixture()
  try {
    fs.unlinkSync(path.join(value.root, value.file))
    fs.mkdirSync(path.join(value.root, value.file))
    assert.throws(() => createArchiveReader(value.root, value.output, value.manifest)(value.file), { code: 'EISDIR' })
  } finally {
    remove(value)
  }
})
