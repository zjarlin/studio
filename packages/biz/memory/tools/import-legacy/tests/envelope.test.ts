import { expect, test } from 'bun:test'
import { createCipheriv, randomBytes } from 'node:crypto'
import {
  LegacyEnvelopeError,
  keyFromKeyring,
  legacyAad,
  openLegacyEnvelope,
} from '../legacy-envelope.ts'

/**
 * 旧信封格式的固定夹具。
 *
 * 这里是**唯一**能证明「迁移工具读得懂旧密文」的地方：格式照抄
 * `aio-platform/lib/plugin/runtime/src/cryptography/keyring.rs` 的 seal()，
 * 用例自己封一封再让工具解 —— 不依赖任何现场数据，也不会因为旧库被清理而失效。
 */
const KEY = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8')

function sealLegacy(
  key: Buffer,
  purpose: string,
  plaintext: string,
  options: { keyId?: string; pluginSource?: string; tenant?: string } = {},
): Buffer {
  const keyId = options.keyId ?? 'primary'
  const pluginSource = options.pluginSource ?? 'plugin-source'
  const tenant = options.tenant ?? 'tenant'
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(legacyAad(pluginSource, tenant, purpose))
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([
    Buffer.from([1, keyId.length]),
    Buffer.from(keyId, 'ascii'),
    nonce,
    body,
    cipher.getAuthTag(),
  ])
}

test('能解开自己封的信封（用途与三元组 AAD 一致）', () => {
  const envelope = sealLegacy(KEY, 'space/source/id', 'hello 随心记')
  const opened = openLegacyEnvelope(envelope, KEY, legacyAad('plugin-source', 'tenant', 'space/source/id'))
  expect(Buffer.from(opened).toString('utf8')).toBe('hello 随心记')
})

test('AAD 三段任一不同都解不开（插件 / 租户 / 用途）', () => {
  const envelope = sealLegacy(KEY, 'space/source/id', 'secret')
  expect(() => openLegacyEnvelope(envelope, KEY, legacyAad('other-source', 'tenant', 'space/source/id')))
    .toThrow(LegacyEnvelopeError)
  expect(() => openLegacyEnvelope(envelope, KEY, legacyAad('plugin-source', 'other-tenant', 'space/source/id')))
    .toThrow(/密文校验失败/)
  expect(() => openLegacyEnvelope(envelope, KEY, legacyAad('plugin-source', 'tenant', 'space/secret/id')))
    .toThrow(/密文校验失败/)
})

test('密钥不对时报「校验失败」而不是抛底层 crypto 错误', () => {
  const envelope = sealLegacy(KEY, 'p', 'x')
  expect(() => openLegacyEnvelope(envelope, Buffer.alloc(32, 7), legacyAad('plugin-source', 'tenant', 'p')))
    .toThrow(LegacyEnvelopeError)
})

test('截断、版本不符、未知密钥版本都被拦下', () => {
  const envelope = sealLegacy(KEY, 'p', 'payload')
  for (let size = 0; size < envelope.length; size += 1) {
    expect(() => openLegacyEnvelope(envelope.subarray(0, size), KEY, legacyAad('plugin-source', 'tenant', 'p')))
      .toThrow(LegacyEnvelopeError)
  }
  const wrongVersion = Buffer.from(envelope)
  wrongVersion[0] = 2
  expect(() => openLegacyEnvelope(wrongVersion, KEY, legacyAad('plugin-source', 'tenant', 'p')))
    .toThrow(/未知信封版本 2/)
  const rotated = sealLegacy(KEY, 'p', 'payload', { keyId: 'next' })
  expect(() => openLegacyEnvelope(rotated, KEY, legacyAad('plugin-source', 'tenant', 'p')))
    .toThrow(/不认识的密钥版本 "next"/)
})

test('keyring.json 只接受 32 字节数组', () => {
  const key = keyFromKeyring(JSON.stringify([...KEY]))
  expect([...key]).toEqual([...KEY])
  expect(() => keyFromKeyring('not json')).toThrow(/不是合法 JSON/)
  expect(() => keyFromKeyring(JSON.stringify([1, 2, 3]))).toThrow(/32 个 0-255 的整数/)
  expect(() => keyFromKeyring(JSON.stringify(Array.from({ length: 32 }, () => 'x')))).toThrow(/32 个 0-255 的整数/)
})
