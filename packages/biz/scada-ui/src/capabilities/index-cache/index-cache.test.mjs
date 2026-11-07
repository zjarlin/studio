import assert from 'node:assert/strict'
import test from 'node:test'
import { createQueryCache, createReadCache, createWriteCache, normalize } from './index-cache.mjs'

// 白皮书 §5.2.3 索引缓存：读缓存命中即用、写缓存先写缓存后台落库、检索缓存复用结果集。

test('读缓存：未命中后回源写入，再次访问命中', () => {
  const cache = createReadCache({ capacity: 10 })
  assert.deepEqual(cache.get('k1'), { hit: false, value: undefined })
  cache.put('k1', 42)
  assert.deepEqual(cache.get('k1'), { hit: true, value: 42 })
  assert.equal(cache.stats().hits, 1)
  assert.equal(cache.stats().misses, 1)
  assert.equal(cache.stats().hitRate, 0.5)
})

test('读缓存：容量上限按 LRU 淘汰最久未用条目', () => {
  const cache = createReadCache({ capacity: 2 })
  cache.put('a', 1)
  cache.put('b', 2)
  cache.get('a') // a 变为最近使用
  cache.put('c', 3) // 淘汰 b
  assert.deepEqual(cache.keys().sort(), ['a', 'c'])
  assert.equal(cache.get('b').hit, false)
  assert.equal(cache.get('a').value, 1)
})

test('读缓存：TTL 过期后未命中并清除', () => {
  const cache = createReadCache({ capacity: 10, ttlMillis: 1000 })
  cache.put('k', 'v', 0)
  assert.equal(cache.get('k', 500).hit, true)
  assert.equal(cache.get('k', 1000).hit, false)
  assert.equal(cache.stats().size, 0)
})

test('读缓存：invalidate 与 clear', () => {
  const cache = createReadCache({ capacity: 10 })
  cache.put('k', 1)
  assert.equal(cache.invalidate('k'), true)
  assert.equal(cache.invalidate('k'), false)
  cache.put('a', 1)
  cache.put('b', 2)
  cache.clear()
  assert.equal(cache.stats().size, 0)
})

test('读缓存：创建时校验容量', () => {
  assert.throws(() => createReadCache({ capacity: 0 }), /读缓存容量/)
})

test('写缓存：写只入缓存，按阈值/周期提示刷盘', () => {
  const cache = createWriteCache({ flushThreshold: 3 })
  assert.equal(cache.write('a', 1), 1)
  assert.equal(cache.shouldFlush(), false)
  cache.write('b', 2)
  cache.write('c', 3)
  assert.equal(cache.shouldFlush(), true)
})

test('写缓存：同一键合并为最新值，落库顺序稳定', () => {
  const cache = createWriteCache({ flushThreshold: 100 })
  cache.write('a', 1)
  cache.write('b', 2)
  cache.write('a', 99) // 合并到最新
  assert.deepEqual(cache.snapshot(), [
    ['a', 99],
    ['b', 2]
  ])
  const batch = cache.flush()
  assert.deepEqual(batch, [
    ['a', 99],
    ['b', 2]
  ])
  assert.equal(cache.stats().pending, 0)
})

test('写缓存：周期到达也可刷盘，discard 丢弃单键', () => {
  const cache = createWriteCache({ flushThreshold: 100, flushIntervalMillis: 1000 })
  cache.write('a', 1, 0)
  assert.equal(cache.shouldFlush(500), false)
  assert.equal(cache.shouldFlush(1000), true)
  assert.equal(cache.discard('a'), true)
  assert.equal(cache.discard('a'), false)
  assert.equal(cache.shouldFlush(2000), false)
})

test('写缓存：创建时校验阈值', () => {
  assert.throws(() => createWriteCache({ flushThreshold: 0 }), /刷盘阈值/)
})

test('normalize 让对象键排序、数组保序，字段顺序不同得到同一键', () => {
  assert.equal(normalize({ b: 2, a: 1 }), normalize({ a: 1, b: 2 }))
  assert.notEqual(normalize([1, 2]), normalize([2, 1]))
  assert.equal(normalize(null), 'null')
})

test('检索缓存：相同查询直接返回结果集，字段顺序无关', () => {
  const cache = createQueryCache({ capacity: 10 })
  cache.put({ device: 9, from: 't0', to: 't1' }, [1, 2, 3])
  // 字段顺序不同仍是同一查询。
  const hit = cache.get({ to: 't1', from: 't0', device: 9 })
  assert.equal(hit.hit, true)
  assert.deepEqual(hit.value, [1, 2, 3])
  assert.equal(cache.get({ device: 8, from: 't0', to: 't1' }).hit, false)
})

test('检索缓存：按前缀失效相关查询', () => {
  const cache = createQueryCache({ capacity: 10 })
  cache.put({ device: 9, metric: 'temp' }, ['a'])
  cache.put({ device: 9, metric: 'level' }, ['b'])
  cache.put({ device: 10, metric: 'temp' }, ['c'])
  // 归一化键以 { 开头，这里用包含 device 簇的前缀失效：直接按 key 前缀匹配。
  const prefix = cache.key({ device: 9 }).slice(0, -1) // 去掉结尾 '}' 以匹配同前缀
  assert.equal(cache.invalidatePrefix(prefix), 2)
  assert.equal(cache.get({ device: 9, metric: 'temp' }).hit, false)
  assert.equal(cache.get({ device: 10, metric: 'temp' }).hit, true)
})

test('检索缓存：创建时校验容量', () => {
  assert.throws(() => createQueryCache({ capacity: -1 }), /检索缓存容量/)
})

test('综合场景：读缓存 + 写缓存 + 检索缓存共同降低回源', () => {
  const read = createReadCache({ capacity: 100 })
  const write = createWriteCache({ flushThreshold: 2 })
  const query = createQueryCache({ capacity: 10 })
  // 读缓存：两次读同一键，第二次命中。
  read.put('point:9:temp', 25)
  read.get('point:9:temp')
  read.get('point:9:temp')
  // 写缓存：累计到阈值即可落库。
  write.write('point:9:temp', 26)
  write.write('point:10:temp', 27)
  assert.equal(write.shouldFlush(), true)
  assert.equal(write.flush().length, 2)
  // 检索缓存：同一查询命中。
  query.put({ device: 9 }, ['row'])
  assert.equal(query.get({ device: 9 }).hit, true)
  assert.equal(read.stats().hits, 2)
})
