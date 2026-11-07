import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DATA_SERVICES,
  SERVICE_CLASSES,
  authorizeService,
  buildRestEndpoint,
  capabilitySummary,
  describeService,
  highSpeedServices,
  selectService,
  servicesOf,
  standardServices
} from './data-service.mjs'

// 白皮书 §5.5.2 数据服务：标准工业规约与高速数据服务接口。

test('标准工业规约含 OPC UA/OPC DA/ModBus/HJ212/IEC104，无需适配', () => {
  const codes = standardServices().map((item) => item.code).sort()
  assert.deepEqual(codes, ['HJ212', 'IEC104', 'MODBUS', 'OPC_DA', 'OPC_UA'])
  assert.ok(standardServices().every((item) => item.adapted === false))
})

test('高速数据服务接口含 WebService、REST API 与自研 CommServer', () => {
  const codes = highSpeedServices().map((item) => item.code).sort()
  assert.deepEqual(codes, ['COMMSERVER', 'REST_API', 'WEBSERVICE'])
  assert.equal(describeService('COMMSERVER').proprietary, true)
})

test('servicesOf 校验服务类别', () => {
  assert.equal(servicesOf('standard').length, 5)
  assert.equal(servicesOf('HIGH_SPEED').length, 3)
  assert.throws(() => servicesOf('NOPE'), /未知服务类别/)
  assert.throws(() => servicesOf(''), /服务类别缺失/)
})

test('describeService 未知服务返回 null', () => {
  assert.equal(describeService('OPC_UA').label, 'OPC UA')
  assert.equal(describeService('nope'), null)
})

test('buildRestEndpoint 构建 REST 端点与查询串', () => {
  const endpoint = buildRestEndpoint('history', { params: { device: 9, from: 't0', to: 't1' } })
  assert.equal(endpoint.method, 'GET')
  assert.equal(endpoint.path, '/iot-platform/admin-api/data/history')
  assert.equal(endpoint.url, '/iot-platform/admin-api/data/history?device=9&from=t0&to=t1')
})

test('buildRestEndpoint 支持前缀与过滤空参数', () => {
  const endpoint = buildRestEndpoint('realtime', { prefix: 'v1', params: { device: 9, x: undefined } })
  assert.equal(endpoint.path, '/iot-platform/admin-api/data/v1/realtime')
  assert.equal(endpoint.url, '/iot-platform/admin-api/data/v1/realtime?device=9')
})

test('buildRestEndpoint 校验资源名', () => {
  assert.throws(() => buildRestEndpoint(''), /资源名缺失/)
  assert.throws(() => buildRestEndpoint('1bad'), /非法资源名/)
})

test('selectService 按场景选择接口', () => {
  assert.equal(selectService({ standard: true }).service, 'OPC_UA')
  assert.equal(selectService({ confidential: true }).service, 'COMMSERVER')
  assert.equal(selectService({ speed: true }).service, 'COMMSERVER')
  assert.equal(selectService({}).service, 'REST_API')
  assert.equal(selectService({ adapted: false }).service, 'OPC_UA')
})

test('鉴权：公版协议无需本层鉴权，高速接口要求令牌', () => {
  assert.equal(authorizeService('OPC_UA').allowed, true)
  assert.equal(authorizeService('MODBUS').allowed, true)
  const noToken = authorizeService('REST_API')
  assert.equal(noToken.allowed, false)
  assert.match(noToken.reason, /缺少访问令牌/)
  assert.equal(authorizeService('REST_API', { token: 'abc' }).allowed, true)
})

test('鉴权：令牌白名单与 CommServer 长度约束', () => {
  assert.equal(authorizeService('REST_API', { token: 'x', allowedTokens: ['abc'] }).allowed, false)
  assert.equal(authorizeService('REST_API', { token: 'abc', allowedTokens: ['abc'] }).allowed, true)
  // CommServer 令牌长度不足被拒
  assert.equal(authorizeService('COMMSERVER', { token: 'short' }).allowed, false)
  assert.equal(authorizeService('COMMSERVER', { token: 'long-enough-token' }).allowed, true)
  assert.throws(() => authorizeService('NOPE'), /未知数据服务/)
})

test('capabilitySummary 汇总各服务类别与属性', () => {
  const summary = capabilitySummary()
  assert.equal(summary.OPC_UA.serviceClass, SERVICE_CLASSES.STANDARD)
  assert.equal(summary.COMMSERVER.serviceClass, SERVICE_CLASSES.HIGH_SPEED)
  assert.equal(summary.COMMSERVER.secure, true)
})

test('服务目录总数与类别分布', () => {
  assert.equal(DATA_SERVICES.length, 8)
  assert.equal(DATA_SERVICES.filter((item) => item.serviceClass === SERVICE_CLASSES.STANDARD).length, 5)
  assert.equal(DATA_SERVICES.filter((item) => item.serviceClass === SERVICE_CLASSES.HIGH_SPEED).length, 3)
})

test('综合场景：标准规约对接第三方 + REST 对接业务系统 + CommServer 保密场景', () => {
  // 与电力规约设备对接：标准工业规约无需适配
  assert.equal(selectService({ standard: true }).service, 'OPC_UA')
  assert.equal(describeService('IEC104').adapted, false)
  // 一般业务系统走 REST，构建端点
  const endpoint = buildRestEndpoint('statistics', { params: { device: 9 } })
  assert.equal(endpoint.service, 'REST_API')
  // 大型数据平台要求保密 → CommServer，需令牌
  assert.equal(selectService({ confidential: true }).service, 'COMMSERVER')
  assert.equal(authorizeService('COMMSERVER', { token: 'secret-token-123' }).allowed, true)
})
