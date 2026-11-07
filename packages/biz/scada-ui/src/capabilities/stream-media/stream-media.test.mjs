import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PANEL_CAPABILITIES,
  PTZ_ACTIONS,
  STREAM_PROTOCOLS,
  STREAM_STATES,
  VIDEO_COMPONENTS,
  buildStream,
  componentCapabilities,
  createStreamSession,
  describeProtocol,
  listProtocols
} from './stream-media.mjs'

// 白皮书 §5.7.5 流媒体平台：GB28181/HLS/RTSP 等协议，海康威视组件内置控制面板。

test('流媒体协议含国标 GB28181、HLS 与 RTSP', () => {
  const codes = listProtocols().map((item) => item.code)
  assert.ok(codes.includes('GB28181'))
  assert.ok(codes.includes('HLS'))
  assert.ok(codes.includes('RTSP'))
  assert.equal(describeProtocol('gb28181').label, '国标 GB28181')
  assert.equal(describeProtocol('nope'), null)
})

test('海康威视组件支持分屏/云台/对讲/快照/录像', () => {
  const capabilities = componentCapabilities('HIKVISION')
  for (const expected of ['SPLIT', 'PTZ', 'TALKBACK', 'SNAPSHOT', 'RECORD']) {
    assert.ok(capabilities.capabilities.includes(expected), `缺少能力 ${expected}`)
  }
  assert.ok(capabilities.protocols.includes('GB28181'))
  assert.ok(capabilities.protocols.includes('RTSP'))
  assert.throws(() => componentCapabilities('NOPE'), /未知视频组件/)
})

test('控制面板能力与云台动作目录完整', () => {
  assert.deepEqual(PANEL_CAPABILITIES, ['SPLIT', 'PTZ', 'TALKBACK', 'SNAPSHOT', 'RECORD'])
  for (const action of ['UP', 'DOWN', 'LEFT', 'RIGHT', 'ZOOM_IN', 'ZOOM_OUT', 'STOP', 'PRESET']) {
    assert.ok(PTZ_ACTIONS.includes(action))
  }
})

test('buildStream 校验协议与组件匹配', () => {
  const stream = buildStream({ component: 'HIKVISION', protocol: 'rtsp', cameraId: 'CAM01' })
  assert.equal(stream.protocol, 'RTSP')
  assert.equal(stream.component, 'HIKVISION')
  assert.equal(stream.id, 'HIKVISION:CAM01')
  assert.throws(() => buildStream({ component: 'HIKVISION', protocol: 'HLS', cameraId: 'C' }), /不支持协议 HLS/)
  assert.throws(() => buildStream({ component: 'HIKVISION', protocol: 'NOPE', cameraId: 'C' }), /未知流媒体协议/)
  assert.throws(() => buildStream({ component: 'NOPE', protocol: 'RTSP', cameraId: 'C' }), /未知视频组件/)
  assert.throws(() => buildStream({ component: 'HIKVISION', protocol: 'RTSP', cameraId: '' }), /缺少摄像头标识/)
})

test('通用组件支持 HLS/RTMP/WebRTC 但无云台', () => {
  const generic = componentCapabilities('GENERIC')
  assert.ok(generic.protocols.includes('HLS'))
  assert.ok(!generic.capabilities.includes('PTZ'))
  // 用通用组件建 HLS 流
  assert.equal(buildStream({ protocol: 'hls', cameraId: 'C' }).protocol, 'HLS')
})

test('流会话状态机：播放/暂停/恢复/停止', () => {
  const session = createStreamSession({ id: 'S1', component: 'HIKVISION' })
  assert.equal(session.status().state, STREAM_STATES.IDLE)
  assert.equal(session.play().changed, true)
  assert.equal(session.status().state, STREAM_STATES.LIVE)
  // 重复 play 不重复启动
  assert.equal(session.play().changed, false)
  assert.equal(session.pause().state, STREAM_STATES.PAUSED)
  assert.equal(session.resume().state, STREAM_STATES.LIVE)
  assert.equal(session.stop().state, STREAM_STATES.STOPPED)
  // 非直播中不能暂停
  assert.throws(() => session.pause(), /只有直播中才能暂停/)
})

test('云台操控：方向/缩放/预置位，非法动作报错', () => {
  const session = createStreamSession({ id: 'S1', component: 'HIKVISION' })
  assert.equal(session.ptzControl('up').action, 'UP')
  assert.equal(session.status().ptz, 'UP')
  assert.equal(session.ptzControl('preset').action, 'PRESET')
  assert.throws(() => session.ptzControl('nope'), /未知云台动作/)
})

test('分屏：行列与起始位校验', () => {
  const session = createStreamSession({ id: 'S1', component: 'HIKVISION' })
  assert.deepEqual(session.split(2, 2, 3), { rows: 2, columns: 2, index: 3 })
  assert.throws(() => session.split(0, 2), /行列必须为正整数/)
  assert.throws(() => session.split(2, 2, 4), /起始位超出范围/)
})

test('快照与录音', () => {
  const session = createStreamSession({ id: 'S1', component: 'HIKVISION' })
  const shot = session.snapshot(1000)
  assert.equal(shot.at, 1000)
  assert.equal(session.status().snapshots, 1)
  const started = session.record(true, 2000)
  assert.equal(started.recording, true)
  const stopped = session.record(false, 5000)
  assert.equal(stopped.recording, false)
  assert.equal(stopped.endAt, 5000)
  assert.throws(() => session.record(false, 6000), /没有进行中的录像/)
})

test('语音对讲开关', () => {
  const session = createStreamSession({ id: 'S1', component: 'HIKVISION' })
  assert.equal(session.talkback(true).talking, true)
  assert.equal(session.talkback(false).talking, false)
})

test('通用组件不支持云台/对讲/录像时抛错', () => {
  const session = createStreamSession({ id: 'S2', component: 'GENERIC' })
  assert.throws(() => session.ptzControl('up'), /不支持 PTZ/)
  assert.throws(() => session.talkback(true), /不支持 TALKBACK/)
  assert.throws(() => session.record(true), /不支持 RECORD/)
  // 支持分屏与快照
  assert.deepEqual(session.split(1, 2), { rows: 1, columns: 2, index: 0 })
  assert.ok(session.snapshot())
})

test('事件流记录控制面板操作', () => {
  const session = createStreamSession({ id: 'S1', component: 'HIKVISION' })
  session.play()
  session.ptzControl('left')
  session.snapshot()
  const types = session.events().map((event) => event.type)
  assert.deepEqual(types, ['PLAY', 'PTZ', 'SNAPSHOT'])
})

test('综合场景：绘制即用的分屏视频墙，含云台与录像', () => {
  const wall = createStreamSession({ id: 'WALL', component: 'HIKVISION' }, { now: () => 0 })
  wall.split(2, 2, 0)
  wall.play()
  wall.ptzControl('zoom_in')
  wall.record(true, 100)
  wall.record(false, 200)
  const status = wall.status()
  assert.deepEqual(status.layout, { rows: 2, columns: 2, index: 0 })
  assert.equal(status.state, STREAM_STATES.LIVE)
  assert.equal(status.ptz, 'ZOOM_IN')
  assert.equal(status.recordings.length, 1)
  assert.equal(status.recordings[0].endAt, 200)
})
