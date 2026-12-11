import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeWritePath, writePathOf } from '../frontend/write-path.mjs'

test('normalizeWritePath：字符串与显式动词都认，默认动词按动作给', () => {
  assert.deepEqual(normalizeWritePath({
    create: '/system/post/create',
    update: { path: '/system/post/update', method: 'put' },
    remove: '/system/post/delete?id={id}',
  }), {
    create: { path: '/system/post/create', method: 'POST' },
    update: { path: '/system/post/update', method: 'PUT' },
    remove: { path: '/system/post/delete?id={id}', method: 'DELETE' },
  })
})

test('normalizeWritePath：只丢坏条目，不把整份声明一起关掉', () => {
  assert.deepEqual(normalizeWritePath({
    create: 'system/post/create',
    update: 'https://evil.example/update',
    remove: '/system/post/delete?id={id}',
  }), { remove: { path: '/system/post/delete?id={id}', method: 'DELETE' } })
  assert.equal(normalizeWritePath(null), undefined)
  assert.equal(normalizeWritePath({}), undefined)
})

test('writePathOf：替换 {id} 并编码，其它动作原样返回', () => {
  const metadata = { option: { writePath: {
    create: '/system/post/create',
    remove: '/system/post/delete?id={id}',
  } } }
  assert.deepEqual(writePathOf(metadata, 'create'), { path: '/system/post/create', method: 'POST' })
  assert.deepEqual(writePathOf(metadata, 'remove', 'a/b'), { path: '/system/post/delete?id=a%2Fb', method: 'DELETE' })
  assert.equal(writePathOf({ option: {} }, 'create'), undefined)
})

test('writePathOf：声明了 {id} 却没给主键时当场报错', () => {
  const metadata = { option: { writePath: { remove: '/system/post/delete?id={id}' } } }
  assert.throws(() => writePathOf(metadata, 'remove'), /写路径需要主键/)
})
