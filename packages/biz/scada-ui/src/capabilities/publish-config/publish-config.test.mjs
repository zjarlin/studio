import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FRAME_CLOSE,
  FRAME_LOG_PREFIX,
  FRAME_TYPES,
  PUBLISH_CONFIG_DEFAULTS,
  RUN_MODES,
  checkLicense,
  decodeFrame,
  encodeFrame,
  formatFrameLog,
  normalizePublishConfig,
  renderSettingJs
} from './publish-config.mjs'

// 白皮书 §5.7.2：Web 发布配置、浏览器运行时设置与实时帧。
// 键名与帧号对齐 RealSCADA（见 /opt/realscada-target/refs/web-publish-contract.md §2/§3）。

test('发布配置默认值与 webserver.dat 对齐', () => {
  assert.equal(PUBLISH_CONFIG_DEFAULTS.settingsFile, 'webserver.dat')
  assert.equal(PUBLISH_CONFIG_DEFAULTS.serverPort, 80)
  assert.equal(PUBLISH_CONFIG_DEFAULTS.runMode, 'Release')
  assert.equal(PUBLISH_CONFIG_DEFAULTS.execCyc, 500)
  assert.equal(PUBLISH_CONFIG_DEFAULTS.bollMenuUsed, true)
  assert.deepEqual(RUN_MODES, ['Release', 'Debug'])
})

test('配置归一化：键名大小写不敏感，未知键报错', () => {
  const config = normalizePublishConfig({ ServerAddr: '203.0.113.10', WebPort: 8080, runMode: 'Debug', bodyScroll: false })
  assert.equal(config.serverAddr, '203.0.113.10')
  assert.equal(config.webPort, 8080)
  assert.equal(config.runMode, 'Debug')
  assert.equal(config.bodyScroll, false)
  // 未提供的键回落默认值。
  assert.equal(config.pageTitle, PUBLISH_CONFIG_DEFAULTS.pageTitle)
  assert.throws(() => normalizePublishConfig({ nope: 1 }), /未知发布配置键/)
})

test('端口与执行周期范围校验', () => {
  assert.throws(() => normalizePublishConfig({ serverPort: 0 }), /1\.\.65535/)
  assert.throws(() => normalizePublishConfig({ webPort: 70000 }), /1\.\.65535/)
  assert.throws(() => normalizePublishConfig({ execCyc: 0 }), /必须为正数/)
  assert.throws(() => normalizePublishConfig({ runMode: 'Release2' }), /未知 RunMode/)
})

test('setting.js 注入浏览器运行时配置', () => {
  const js = renderSettingJs({ serverAddr: '10.0.0.1', pageTitle: '化工厂监控', scaleMode: 'none' })
  assert.match(js, /window\.__REALSCADA_SETTING__/)
  assert.match(js, /ServerAddr: "10\.0\.0\.1"/)
  assert.match(js, /PageTitle: "化工厂监控"/)
  assert.match(js, /ScaleMode: "none"/)
  assert.match(js, /BodyScroll: true/)
})

test('授权计数检查：Web 与手机分别限授权', () => {
  assert.equal(checkLicense({ web: 2, phone: 1 }, { webLicenseLimit: 3, phoneLicenseLimit: 3 }).ok, true)
  const exceeded = checkLicense({ web: 4, phone: 2 }, { webLicenseLimit: 3, phoneLicenseLimit: 3 })
  assert.equal(exceeded.ok, false)
  assert.deepEqual(exceeded.exceeded, ['WEB'])
  // 0 表示不限，remaining 为 null。
  assert.equal(checkLicense({ web: 100 }, { webLicenseLimit: 0 }).remaining.web, null)
})

test('实时帧编解码：帧号与结束标记', () => {
  assert.equal(FRAME_TYPES.HEARTBEAT, 66)
  assert.equal(FRAME_TYPES.SCREEN, 1)
  assert.equal(encodeFrame(FRAME_TYPES.HEARTBEAT), '{"t":66}')
  const decoded = decodeFrame('{"t":1,"name":"pump"}')
  assert.equal(decoded.t, 1)
  assert.deepEqual(decoded.payload, { name: 'pump' })
  const close = decodeFrame(FRAME_CLOSE)
  assert.equal(close.close, true)
  assert.equal(close.t, null)
  assert.throws(() => decodeFrame('{oops'), /不是合法 JSON/)
  assert.throws(() => decodeFrame('{"x":1}'), /缺少整数类型 t/)
})

test('帧日志前缀与方向', () => {
  assert.equal(FRAME_LOG_PREFIX.SEND, '[snd]')
  assert.equal(FRAME_LOG_PREFIX.RECV, '[rcv]')
  assert.equal(formatFrameLog('send', '{"t":66}'), '[snd]{"t":66}')
  assert.equal(formatFrameLog('RECV', 'x'), '[rcv]x')
  assert.throws(() => formatFrameLog('sideways', 'x'), /未知日志方向/)
})
