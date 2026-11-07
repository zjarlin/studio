import assert from 'node:assert/strict'
import test from 'node:test'
import {
  RENDER_TARGETS,
  REQUIRED_CAPABILITIES,
  SUPPORTED_BROWSERS,
  adaptLayout,
  assessBrowser,
  negotiateSession,
  publishCapabilities,
  verifyEquivalence
} from './web-publish.mjs'

// 白皮书 §5.7.2 Web 发布：HTML5 + WebSocket + JS，无需插件，C/S 等效，任意平台可浏览。

const fullCapabilities = () => [...REQUIRED_CAPABILITIES]

test('支持主流浏览器且无需插件与特殊设置', () => {
  for (const expected of ['chrome', 'firefox', 'edge']) {
    assert.ok(SUPPORTED_BROWSERS.includes(expected))
  }
  const assessment = assessBrowser({ name: 'chrome', capabilities: fullCapabilities() })
  assert.equal(assessment.supported, true)
  assert.equal(assessment.pluginRequired, false)
  assert.equal(assessment.specialSettingsRequired, false)
})

test('缺少必要的 HTML5/WebSocket 能力时判定不支持', () => {
  const assessment = assessBrowser({ name: 'chrome', capabilities: ['CANVAS', 'SVG'] })
  assert.equal(assessment.supported, false)
  assert.ok(assessment.missing.includes('WEBSOCKET'))
  assert.throws(() => assessBrowser({ name: 'chrome', capabilities: ['NOPE'] }), /未知浏览器能力/)
})

test('发布会话协商选择 WebSocket 并判定与 C/S 等效', () => {
  const session = negotiateSession({ name: 'firefox', capabilities: fullCapabilities() }, { viewport: { width: 1280, height: 800 } })
  assert.equal(session.ok, true)
  assert.equal(session.transport, 'WEBSOCKET')
  assert.equal(session.target, 'DESKTOP')
  assert.equal(session.csEquivalent, true)
})

test('服务端 WebSocket 不可用或浏览器不支持时协商失败', () => {
  const noWs = negotiateSession({ name: 'chrome', capabilities: fullCapabilities() }, { websocketAvailable: false })
  assert.equal(noWs.ok, false)
  assert.match(noWs.reason, /WebSocket 不可用/)
  const weak = negotiateSession({ name: 'chrome', capabilities: ['CANVAS'] })
  assert.equal(weak.ok, false)
  assert.match(weak.reason, /缺少必要能力/)
})

test('按视口宽度选择手机/平板/桌面渲染目标', () => {
  assert.deepEqual(RENDER_TARGETS.map((item) => item.code), ['DESKTOP', 'TABLET', 'PHONE'])
  assert.equal(negotiateSession({ name: 'chrome', capabilities: fullCapabilities() }, { viewport: { width: 480, height: 800 } }).target, 'PHONE')
  assert.equal(negotiateSession({ name: 'chrome', capabilities: fullCapabilities() }, { viewport: { width: 800, height: 600 } }).target, 'TABLET')
  assert.equal(negotiateSession({ name: 'chrome', capabilities: fullCapabilities() }, { viewport: { width: 1440, height: 900 } }).target, 'DESKTOP')
})

test('跨设备适配：手机/平板单列、桌面多列，且随视口伸缩', () => {
  const phone = adaptLayout('PHONE', { width: 400 })
  assert.equal(phone.columns, 1)
  assert.equal(phone.responsive, true)
  const desktop = adaptLayout('DESKTOP', { width: 1440 })
  assert.equal(desktop.columns, 2)
  assert.equal(desktop.withinTarget, true)
  // 视口低于目标最小宽度
  assert.equal(adaptLayout('DESKTOP', { width: 800 }).withinTarget, false)
  assert.throws(() => adaptLayout('NOPE'), /未知渲染目标/)
})

test('画面在 Web 与 C/S 上等效', () => {
  const scene = { id: 'overview', elements: [{ kind: 'trend', key: 't1' }, { kind: 'alarm', key: 'a1' }] }
  const result = verifyEquivalence(scene)
  assert.equal(result.equivalent, true)
  assert.equal(result.elements, 2)
  assert.equal(verifyEquivalence(scene, { forceDifference: true }).equivalent, false)
  assert.throws(() => verifyEquivalence({ id: '', elements: [] }), /缺少标识/)
  assert.throws(() => verifyEquivalence({ id: 'x', elements: [] }), /至少需要一个元素/)
})

test('发布能力摘要强调 HTML5/WebSocket、无插件与平台无关', () => {
  const capabilities = publishCapabilities()
  assert.deepEqual(capabilities.transport, ['WEBSOCKET'])
  assert.ok(capabilities.languages.includes('HTML5'))
  assert.equal(capabilities.pluginRequired, false)
  assert.equal(capabilities.brandAgnostic, true)
  assert.deepEqual(capabilities.targets, ['DESKTOP', 'TABLET', 'PHONE'])
})

test('综合场景：手机浏览器无需插件即可浏览等效画面', () => {
  const phone = { name: 'chrome', capabilities: fullCapabilities() }
  const session = negotiateSession(phone, { viewport: { width: 390, height: 844 } })
  assert.equal(session.ok, true)
  assert.equal(session.target, 'PHONE')
  assert.equal(session.csEquivalent, true)
  const layout = adaptLayout(session.target, { width: 390 })
  assert.equal(layout.columns, 1)
  // 与桌面同一份画面模型
  const scene = { id: 'overview', elements: [{ kind: 'trend', key: 't1' }] }
  assert.equal(verifyEquivalence(scene).equivalent, true)
})
