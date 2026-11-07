// 流媒体平台（白皮书 §5.7.5）：多种流媒体接入方式（国标 GB28181、HLS、RTSP 等主流
// 流媒体协议），以及海康威视组件——内置完整控制面板，支持分屏、云台操控、语音对讲、
// 快照与录像，无需编写脚本、绘制即用。内核负责协议目录、流会话状态机与云台/分屏编排；
// 纯计算，不接触 DOM、真实视频流与后端。

/** 主流流媒体协议。 */
export const STREAM_PROTOCOLS = [
  { code: 'GB28181', label: '国标 GB28181', transport: 'sip', latency: 'low', note: '国标级联接入' },
  { code: 'RTSP', label: 'RTSP', transport: 'tcp/udp', latency: 'low', note: '实时流' },
  { code: 'HLS', label: 'HLS', transport: 'http', latency: 'medium', note: '切片点播/直播' },
  { code: 'RTMP', label: 'RTMP', transport: 'tcp', latency: 'low', note: '推流' },
  { code: 'WEBRTC', label: 'WebRTC', transport: 'https', latency: 'ultra-low', note: '浏览器低延迟' }
]

/** 拼接型视频组件（白皮书：绘制即用）及其能力。 */
export const VIDEO_COMPONENTS = [
  { code: 'HIKVISION', label: '海康威视组件', vendor: 'hikvision', protocols: ['GB28181', 'RTSP'], capabilities: ['SPLIT', 'PTZ', 'TALKBACK', 'SNAPSHOT', 'RECORD'] },
  { code: 'GENERIC', label: '通用流组件', vendor: null, protocols: ['RTSP', 'HLS', 'RTMP', 'WEBRTC'], capabilities: ['SPLIT', 'SNAPSHOT'] }
]

/** 控制面板能力：分屏、云台操控、语音对讲、快照、录像。 */
export const PANEL_CAPABILITIES = ['SPLIT', 'PTZ', 'TALKBACK', 'SNAPSHOT', 'RECORD']

/** 云台动作。 */
export const PTZ_ACTIONS = ['UP', 'DOWN', 'LEFT', 'RIGHT', 'ZOOM_IN', 'ZOOM_OUT', 'STOP', 'PRESET']

/** 执行中的流会话状态。 */
export const STREAM_STATES = { IDLE: 'IDLE', LIVE: 'LIVE', PAUSED: 'PAUSED', STOPPED: 'STOPPED' }

const PROTOCOL_SET = new Map(STREAM_PROTOCOLS.map((item) => [item.code, item]))
const COMPONENT_SET = new Map(VIDEO_COMPONENTS.map((item) => [item.code, item]))

/** 协议目录与查询。 */
export function listProtocols() {
  return STREAM_PROTOCOLS.map((item) => ({ ...item }))
}

export function describeProtocol(code) {
  const protocol = PROTOCOL_SET.get(String(code).toUpperCase())
  return protocol ? { ...protocol } : null
}

/** 组件能力：某组件支持的控制面板能力。 */
export function componentCapabilities(code) {
  const component = COMPONENT_SET.get(String(code).toUpperCase())
  if (!component) throw new Error(`未知视频组件：${code}`)
  return { code: component.code, capabilities: [...component.capabilities], protocols: [...component.protocols] }
}

/** 校验一次流接入：协议必须为该组件支持，且为标准协议之一。 */
export function buildStream(config) {
  const component = COMPONENT_SET.get(String(config?.component ?? 'GENERIC').toUpperCase())
  if (!component) throw new Error(`未知视频组件：${config?.component}`)
  const protocol = String(config?.protocol ?? '').toUpperCase()
  if (!PROTOCOL_SET.has(protocol)) throw new Error(`未知流媒体协议：${config?.protocol}`)
  if (!component.protocols.includes(protocol)) throw new Error(`组件 ${component.code} 不支持协议 ${protocol}`)
  const cameraId = requireText(config?.cameraId, '流接入缺少摄像头标识')
  return {
    id: config?.id ?? `${component.code}:${cameraId}`,
    component: component.code,
    protocol,
    cameraId,
    ptz: Boolean(config?.ptz ?? false),
    audio: Boolean(config?.audio ?? false),
    recording: Boolean(config?.recording ?? false)
  }
}

/**
 * 创建流会话：管理播放/暂停/停止与云台、分屏、快照、录像等控制。
 * @param options.now 取当前时间的函数，便于测试注入
 */
export function createStreamSession(stream, options = {}) {
  const session = {
    streamId: requireText(stream?.id, '流会话缺少流标识'),
    component: stream?.component ?? 'GENERIC',
    state: STREAM_STATES.IDLE,
    startedAt: null,
    pausedAt: null,
    ptz: null,
    layout: { rows: 1, columns: 1, index: 0 },
    snapshots: [],
    recordings: []
  }
  const capabilities = new Set(componentCapabilities(session.component).capabilities)
  const now = () => (typeof options.now === 'function' ? options.now() : Date.now())
  const events = []
  const record = (type, detail) => {
    const event = { at: now(), type, detail: detail ?? null }
    events.push(event)
    return event
  }

  const requireCapability = (capability) => {
    if (!capabilities.has(capability)) throw new Error(`组件 ${session.component} 不支持 ${capability}`)
  }

  return {
    /** 开始播放。 */
    play() {
      if (session.state === STREAM_STATES.LIVE) return { state: session.state, changed: false }
      session.state = STREAM_STATES.LIVE
      session.startedAt = now()
      session.pausedAt = null
      record('PLAY')
      return { state: session.state, changed: true }
    },
    /** 暂停（如为直播流）。 */
    pause() {
      if (session.state !== STREAM_STATES.LIVE) throw new Error('只有直播中才能暂停')
      session.state = STREAM_STATES.PAUSED
      session.pausedAt = now()
      record('PAUSE')
      return { state: session.state, changed: true }
    },
    /** 恢复播放。 */
    resume() {
      if (session.state !== STREAM_STATES.PAUSED) throw new Error('只有暂停中才能恢复')
      session.state = STREAM_STATES.LIVE
      session.pausedAt = null
      record('RESUME')
      return { state: session.state, changed: true }
    },
    /** 停止。 */
    stop() {
      session.state = STREAM_STATES.STOPPED
      session.startedAt = null
      record('STOP')
      return { state: session.state, changed: true }
    },
    /** 云台操控：支持方向、缩放、停止与预置位。 */
    ptzControl(action) {
      requireCapability('PTZ')
      const value = String(action ?? '').toUpperCase()
      if (!PTZ_ACTIONS.includes(value)) throw new Error(`未知云台动作：${action}`)
      session.ptz = value
      record('PTZ', value)
      return { action: value, state: session.state }
    },
    /** 分屏布局：行列数必须为正整数，起始位在范围内。 */
    split(rows, columns, index = 0) {
      requireCapability('SPLIT')
      if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(columns) || columns < 1) {
        throw new Error('分屏行列必须为正整数')
      }
      if (!Number.isInteger(index) || index < 0 || index >= rows * columns) {
        throw new Error(`分屏起始位超出范围：${index}`)
      }
      session.layout = { rows, columns, index }
      record('SPLIT', `${rows}x${columns}@${index}`)
      return { ...session.layout }
    },
    /** 快照。 */
    snapshot(at = now()) {
      requireCapability('SNAPSHOT')
      const shot = { at, streamId: session.streamId }
      session.snapshots.push(shot)
      record('SNAPSHOT', at)
      return { ...shot }
    },
    /** 录像：开始/停止，返回录像片段。 */
    record(on = true, at = now()) {
      requireCapability('RECORD')
      if (on) {
        session.recordings.push({ startAt: at, endAt: null })
        record('RECORD_START', at)
        return { recording: true, startAt: at }
      }
      const open = session.recordings.find((item) => item.endAt === null)
      if (!open) throw new Error('没有进行中的录像')
      open.endAt = at
      record('RECORD_STOP', at)
      return { recording: false, startAt: open.startAt, endAt: at }
    },
    /** 语音对讲（需组件支持且有音频通道）。 */
    talkback(on = true) {
      requireCapability('TALKBACK')
      record(on ? 'TALKBACK_START' : 'TALKBACK_STOP')
      return { talking: Boolean(on) }
    },
    /** 会话状态快照。 */
    status() {
      return {
        streamId: session.streamId,
        component: session.component,
        state: session.state,
        layout: { ...session.layout },
        ptz: session.ptz,
        snapshots: session.snapshots.length,
        recordings: session.recordings.map((item) => ({ ...item }))
      }
    },
    events() {
      return events.map((event) => ({ ...event }))
    }
  }
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
