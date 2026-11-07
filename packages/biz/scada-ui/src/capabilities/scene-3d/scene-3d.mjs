// 3D 组件（白皮书 §5.7.3）：模型内置动画；定点巡航与轨迹巡航；环绕/第一人称/第三人称
// 控制模式；内置面板可融合窗口/模板；子模型移动/旋转/缩放/闪烁动画；3D 世界视角/打光/地面
// 显示特性。内核负责场景定义、巡航路线、相机模式与动画推进；纯计算，不接触 DOM、真实
// 3D 引擎与后端。

/** 相机控制模式：环绕、第一人称、第三人称。 */
export const CAMERA_MODES = { ORBIT: 'ORBIT', FIRST_PERSON: 'FIRST_PERSON', THIRD_PERSON: 'THIRD_PERSON' }

/** 子模型动画类型：移动、旋转、缩放、闪烁。 */
export const SUBMODEL_ANIMATIONS = { MOVE: 'MOVE', ROTATE: 'ROTATE', SCALE: 'SCALE', BLINK: 'BLINK' }

/** 巡航类型：定点巡航、轨迹巡航。 */
export const CRUISE_KINDS = { WAYPOINT: 'WAYPOINT', TRAJECTORY: 'TRAJECTORY' }

/** 3D 世界显示特性：视角、打光、地面。 */
export const WORLD_FEATURES = ['VIEW', 'LIGHTING', 'GROUND']

const MODE_SET = new Set(Object.values(CAMERA_MODES))
const ANIMATION_SET = new Set(Object.values(SUBMODEL_ANIMATIONS))

/**
 * 定义 3D 世界：视角/打光/地面等显示特性，以及是否融合窗口/模板作为数据展示面板。
 * @param input { view?, lighting?, ground?, panel?, panelTemplate? }
 */
export function defineWorld(input = {}) {
  const features = (input.features ?? WORLD_FEATURES).filter((feature) => {
    if (!WORLD_FEATURES.includes(feature)) throw new Error(`未知世界特性：${feature}`)
    return true
  })
  return {
    view: input.view ?? { mode: CAMERA_MODES.ORBIT, distance: 10, target: [0, 0, 0] },
    lighting: input.lighting ?? { ambient: 0.6, directional: 0.8 },
    ground: input.ground ?? { visible: true, grid: false },
    // 内置面板：可融合窗口/模板，绘制各种数据展示面板。部分字段缺失时补默认值。
    panel: {
      visible: input.panel?.visible ?? false,
      template: input.panel?.template ?? input.panelTemplate ?? null
    },
    features
  }
}

/** 定义子模型：位置/旋转/缩放，并声明其动画。 */
export function defineSubModel(input) {
  const id = requireText(input?.id, '子模型缺少标识')
  const animations = (input?.animations ?? []).map((animation) => {
    const kind = String(animation?.kind ?? '').toUpperCase()
    if (!ANIMATION_SET.has(kind)) throw new Error(`未知子模型动画：${animation?.kind}`)
    return normalizeAnimation(kind, animation)
  })
  return {
    id,
    model: input?.model ?? id,
    position: input?.position ?? [0, 0, 0],
    rotation: input?.rotation ?? [0, 0, 0],
    scale: input?.scale ?? [1, 1, 1],
    animations
  }
}

function normalizeAnimation(kind, animation) {
  switch (kind) {
    case SUBMODEL_ANIMATIONS.MOVE: {
      const [from, to] = [animation.from ?? [0, 0, 0], animation.to ?? [0, 0, 0]]
      if (from.length !== 3 || to.length !== 3) throw new Error('移动动画的起止点必须是三元组')
      return { kind, from, to, durationMillis: positive(animation.durationMillis ?? 1000), loop: Boolean(animation.loop) }
    }
    case SUBMODEL_ANIMATIONS.ROTATE:
      return { kind, axis: animation.axis ?? 'y', degrees: Number(animation.degrees ?? 360), durationMillis: positive(animation.durationMillis ?? 1000), loop: Boolean(animation.loop) }
    case SUBMODEL_ANIMATIONS.SCALE:
      return { kind, from: Number(animation.from ?? 1), to: Number(animation.to ?? 1.2), durationMillis: positive(animation.durationMillis ?? 1000), loop: Boolean(animation.loop) }
    case SUBMODEL_ANIMATIONS.BLINK:
      return { kind, intervalMillis: positive(animation.intervalMillis ?? 500), durationMillis: animation.durationMillis === undefined ? null : positive(animation.durationMillis) }
    default:
      throw new Error(`未实现的子模型动画：${kind}`)
  }
}

/**
 * 定义巡航：定点巡航按路点依次切换相机目标；轨迹巡航按路径点插值移动。
 * @param input { kind, points, speed?, durationMillis? }
 */
export function defineCruise(input) {
  const kind = requireText(input?.kind, '巡航缺少类型').toUpperCase()
  if (!Object.values(CRUISE_KINDS).includes(kind)) throw new Error(`未知巡航类型：${input?.kind}`)
  const points = (input?.points ?? []).map((point) => {
    if (!Array.isArray(point) || point.length !== 3) throw new Error('巡航路点必须是三元组')
    return [...point]
  })
  if (points.length < 2) throw new Error('巡航至少需要两个路点')
  return {
    kind,
    points,
    // 定点巡航用于停驻观察；轨迹巡航用于连续移动，故带总时长。
    dwellMillis: kind === CRUISE_KINDS.WAYPOINT ? positive(input?.dwellMillis ?? 1000) : 0,
    durationMillis: kind === CRUISE_KINDS.TRAJECTORY ? positive(input?.durationMillis ?? (points.length - 1) * 1000) : 0
  }
}

/**
 * 相机状态推进：按控制模式生成当前相机位置。
 * - 环绕：以 target 为中心、按角度与距离环绕；
 * - 第一人称：相机在 eye 位置、朝 target 看；
 * - 第三人称：相机在 eye 后方 offset 处、朝 target 看。
 */
export function cameraTransform(world, mode, options = {}) {
  const value = requireText(mode, '相机模式缺失').toUpperCase()
  if (!MODE_SET.has(value)) throw new Error(`未知相机模式：${mode}`)
  const target = options.target ?? world?.view?.target ?? [0, 0, 0]
  if (value === CAMERA_MODES.ORBIT) {
    const angle = Number(options.angle ?? 0)
    const distance = Number(options.distance ?? world?.view?.distance ?? 10)
    const elevation = Number(options.elevation ?? 0)
    const eye = [
      target[0] + distance * Math.cos(elevation) * Math.sin(angle),
      target[1] + distance * Math.sin(elevation),
      target[2] + distance * Math.cos(elevation) * Math.cos(angle)
    ]
    return { mode: value, eye, target, up: [0, 1, 0] }
  }
  const eye = options.eye ?? [0, 0, 0]
  if (value === CAMERA_MODES.FIRST_PERSON) {
    return { mode: value, eye, target, up: [0, 1, 0] }
  }
  // 第三人称：相机后退到目标之后。
  const offset = options.offset ?? [0, 2, 6]
  return { mode: value, eye: [eye[0] + offset[0], eye[1] + offset[1], eye[2] + offset[2]], target: eye, up: [0, 1, 0] }
}

/**
 * 巡航推进：给定已过时间，返回当前相机位置与是否完成。
 * 定点巡航按 dwell 时间逐点停驻；轨迹巡航在线段间线性插值。
 */
export function advanceCruise(cruise, elapsedMillis) {
  const elapsed = Math.max(0, Number(elapsedMillis))
  if (cruise.kind === CRUISE_KINDS.WAYPOINT) {
    const index = Math.floor(elapsed / cruise.dwellMillis)
    if (index >= cruise.points.length) return { done: true, index: cruise.points.length - 1, position: cruise.points[cruise.points.length - 1] }
    return { done: false, index, position: cruise.points[index] }
  }
  // 轨迹巡航：按总时长在整条路径上均匀推进。
  const ratio = Math.min(1, elapsed / cruise.durationMillis)
  const segments = cruise.points.length - 1
  const scaled = ratio * segments
  const segment = Math.min(segments - 1, Math.floor(scaled))
  const local = scaled - segment
  const from = cruise.points[segment]
  const to = cruise.points[segment + 1]
  const position = [0, 1, 2].map((axis) => from[axis] + (to[axis] - from[axis]) * local)
  return { done: ratio >= 1, index: segment, position }
}

/**
 * 子模型动画推进：返回指定时刻的位移/旋转/缩放/可见性。
 * @param animation 单个动画定义；@param elapsedMillis 已过时间
 */
export function advanceAnimation(animation, elapsedMillis) {
  const elapsed = Math.max(0, Number(elapsedMillis))
  switch (animation.kind) {
    case SUBMODEL_ANIMATIONS.MOVE: {
      const ratio = progress(animation, elapsed)
      return { kind: animation.kind, offset: [0, 1, 2].map((axis) => animation.from[axis] + (animation.to[axis] - animation.from[axis]) * ratio) }
    }
    case SUBMODEL_ANIMATIONS.ROTATE: {
      const ratio = progress(animation, elapsed)
      return { kind: animation.kind, rotate: { axis: animation.axis, degrees: animation.degrees * ratio } }
    }
    case SUBMODEL_ANIMATIONS.SCALE: {
      const ratio = progress(animation, elapsed)
      return { kind: animation.kind, scale: animation.from + (animation.to - animation.from) * ratio }
    }
    case SUBMODEL_ANIMATIONS.BLINK: {
      if (animation.durationMillis !== null && elapsed >= animation.durationMillis) return { kind: animation.kind, visible: true, finished: true }
      const phase = Math.floor(elapsed / animation.intervalMillis) % 2
      return { kind: animation.kind, visible: phase === 0 }
    }
    default:
      throw new Error(`未实现的子模型动画：${animation.kind}`)
  }
}

function progress(animation, elapsed) {
  if (animation.loop) {
    const cycle = animation.durationMillis
    return (elapsed % cycle) / cycle
  }
  return Math.min(1, elapsed / animation.durationMillis)
}

function positive(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) throw new Error(`时长/间隔必须为正数：${value}`)
  return number
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
