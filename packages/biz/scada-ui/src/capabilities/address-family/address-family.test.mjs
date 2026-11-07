import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ADDRESS_FAMILIES,
  ADDRESS_SCOPES,
  dualStackPlan,
  equals,
  familyOf,
  formatHostPort,
  isLoopback,
  normalizeAddress,
  parseHostPort,
  parseIpv4,
  parseIpv6,
  scopeOf
} from './address-family.mjs'

// 白皮书 §5.4.4 IPv6 支持：各模块与对外接口支持 IPv6，与 IPv4 双栈互通。

test('parseIpv4 解析合法地址并拒绝越界', () => {
  assert.deepEqual(parseIpv4('192.168.0.1'), [192, 168, 0, 1])
  assert.equal(parseIpv4('256.0.0.1'), null)
  assert.equal(parseIpv4('1.2.3'), null)
  assert.equal(parseIpv4('abc'), null)
})

test('parseIpv6 支持完整、压缩与 IPv4 结尾写法', () => {
  assert.deepEqual(parseIpv6('2001:0db8:0000:0000:0000:0000:0000:0001').groups, [0x2001, 0xdb8, 0, 0, 0, 0, 0, 1])
  assert.deepEqual(parseIpv6('2001:db8::1').groups, [0x2001, 0xdb8, 0, 0, 0, 0, 0, 1])
  const mapped = parseIpv6('::ffff:192.168.0.1')
  assert.deepEqual(mapped.groups, [0, 0, 0, 0, 0, 0xffff, 0xc0a8, 0x0001])
  assert.deepEqual(mapped.mapped, [192, 168, 0, 1])
  // 非法写法
  assert.equal(parseIpv6('2001::db8::1'), null) // 两个 ::
  assert.equal(parseIpv6('gggg::1'), null)
  assert.equal(parseIpv6('1:2:3'), null)
})

test('familyOf 区分 IPv4、IPv6 与 IPv4-mapped', () => {
  assert.equal(familyOf('10.0.0.1'), ADDRESS_FAMILIES.IPV4)
  assert.equal(familyOf('2001:db8::1'), ADDRESS_FAMILIES.IPV6)
  assert.equal(familyOf('::ffff:192.168.0.1'), ADDRESS_FAMILIES.IPV4_MAPPED)
  assert.equal(familyOf('::ffff:0:0'), ADDRESS_FAMILIES.IPV4_MAPPED)
  assert.throws(() => familyOf('nope'), /无法识别的地址/)
})

test('normalizeAddress 压缩零段并统一大小写', () => {
  assert.equal(normalizeAddress('2001:0db8:0000:0000:0000:0000:0000:0001'), '2001:db8::1')
  assert.equal(normalizeAddress('FE80::1'), 'fe80::1')
  assert.equal(normalizeAddress('0:0:0:0:0:0:0:1'), '::1')
  assert.equal(normalizeAddress('::ffff:192.168.0.1'), '::ffff:192.168.0.1')
  assert.equal(normalizeAddress('192.168.000.001'.replace(/0(\d)/g, '$1')), '192.168.0.1')
})

test('scopeOf 判定 IPv4 与 IPv6 的作用域', () => {
  assert.equal(scopeOf('127.0.0.1'), ADDRESS_SCOPES.LOOPBACK)
  assert.equal(scopeOf('169.254.1.1'), ADDRESS_SCOPES.LINK_LOCAL)
  assert.equal(scopeOf('10.0.0.1'), ADDRESS_SCOPES.UNIQUE_LOCAL)
  assert.equal(scopeOf('8.8.8.8'), ADDRESS_SCOPES.GLOBAL)
  assert.equal(scopeOf('::1'), ADDRESS_SCOPES.LOOPBACK)
  assert.equal(scopeOf('fe80::1'), ADDRESS_SCOPES.LINK_LOCAL)
  assert.equal(scopeOf('fc00::1'), ADDRESS_SCOPES.UNIQUE_LOCAL)
  assert.equal(scopeOf('ff02::1'), ADDRESS_SCOPES.MULTICAST)
  assert.equal(scopeOf('2001:db8::1'), ADDRESS_SCOPES.GLOBAL)
})

test('equals 忽略书写形式，比较数值等价', () => {
  assert.equal(equals('2001:db8::1', '2001:0db8:0:0:0:0:0:1'), true)
  assert.equal(equals('::ffff:192.168.0.1', '::ffff:c0a8:1'), true)
  assert.equal(equals('192.168.0.1', '192.168.0.1'), true)
  assert.equal(equals('192.168.0.1', '192.168.0.2'), false)
  // 不同地址族不等价
  assert.equal(equals('192.168.0.1', '::ffff:192.168.0.1'), false)
})

test('isLoopback 识别 IPv4 与 IPv6 环回', () => {
  assert.equal(isLoopback('127.0.0.1'), true)
  assert.equal(isLoopback('::1'), true)
  assert.equal(isLoopback('10.0.0.1'), false)
})

test('formatHostPort 给 IPv6 加方括号，IPv4 不加', () => {
  assert.equal(formatHostPort('192.168.0.1', 502), '192.168.0.1:502')
  assert.equal(formatHostPort('2001:db8::1', 502), '[2001:db8::1]:502')
  assert.throws(() => formatHostPort('2001:db8::1', 70000), /端口不在/)
})

test('parseHostPort 解析方括号 IPv6 与普通 IPv4', () => {
  assert.deepEqual(parseHostPort('[2001:db8::1]:8080'), { host: '2001:db8::1', port: 8080 })
  assert.deepEqual(parseHostPort('192.168.0.1:8080'), { host: '192.168.0.1', port: 8080 })
  assert.throws(() => parseHostPort('no-port'), /无法解析/)
})

test('dualStackPlan 默认一个双栈套接字同时覆盖两族', () => {
  const plan = dualStackPlan({ port: 8883 })
  assert.equal(plan.listeners.length, 1)
  assert.equal(plan.listeners[0].host, '::')
  assert.deepEqual(plan.listeners[0].accepts, [ADDRESS_FAMILIES.IPV6, ADDRESS_FAMILIES.IPV4_MAPPED])
})

test('dualStackPlan v6Only 时分别监听两族', () => {
  const plan = dualStackPlan({ port: 8883, v6Only: true })
  assert.equal(plan.listeners.length, 2)
  assert.deepEqual(plan.listeners.map((item) => item.family), [ADDRESS_FAMILIES.IPV6, ADDRESS_FAMILIES.IPV4])
  assert.throws(() => dualStackPlan({ port: -1 }), /端口不在/)
})

test('综合场景：IPv6 客户端与 IPv4 客户端都能落到同一双栈端点', () => {
  const endpoint = dualStackPlan({ port: 1883 })
  const acceptsFamilies = new Set(endpoint.listeners.flatMap((item) => item.accepts))
  const v6Client = familyOf('2001:db8::abcd')
  const v4Client = familyOf('10.1.2.3')
  assert.equal(acceptsFamilies.has(v6Client), true)
  // IPv4 客户端以 IPv4-mapped 形式到达双栈套接字
  assert.equal(acceptsFamilies.has(ADDRESS_FAMILIES.IPV4_MAPPED), true)
  assert.equal(v4Client, ADDRESS_FAMILIES.IPV4)
})
