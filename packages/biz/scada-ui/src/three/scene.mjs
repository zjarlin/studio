// 3D 场景与控制模式（白皮书 §5.7.3）：按 RealSCADA 逆向结果实现 `changeCtrl`（控件类型）
// 的真实取值域与场景默认值。纯函数内核，不接触 DOM、真实 3D 引擎与后端。
//
// 证据：/opt/realscada-target/refs/3d-contract.md §3.4/§3.5/§3.6。
// 原实现在 CanvasWrap 里把 controlType 映射到四个控件组件：
//   {1: OrbitControls, 2: 默认相机控制, 3: PointerLockControls, 4: ThirdPersonControls}
// 其中 0 为「未指定/环绕」的初值语义。

/**
 * 控件类型。<b>数值与原实现一致</b>，可直接用于画面资产互操作。
 */
export const CONTROL_TYPES = {
  /** 环绕：OrbitControls，受 onlyAboveGround 限制最大俯仰角。 */
  ORBIT: 0,
  /** 第一人称：PointerLockControls（指针锁定）。 */
  FIRST_PERSON: 1,
  /** 复位：回到默认相机（不改变控件）。 */
  RESET: 2,
  /** 第三人称：角色行走，WASD + Shift 跑。 */
  THIRD_PERSON: 3,
  /** 循迹巡航：相机沿轨迹点插值移动。 */
  CRUISE_FOLLOW: 4
}

const CONTROL_TYPE_SET = new Set(Object.values(CONTROL_TYPES))

const CONTROL_TYPE_META = {
  [CONTROL_TYPES.ORBIT]: { label: '环绕', cameraMode: 'ORBIT', engineModule: 'OrbitControls', keepsCharacter: false },
  [CONTROL_TYPES.FIRST_PERSON]: { label: '第一人称', cameraMode: 'FIRST_PERSON', engineModule: 'PointerLockControls', keepsCharacter: false },
  [CONTROL_TYPES.RESET]: { label: '复位', cameraMode: null, engineModule: null, keepsCharacter: false },
  [CONTROL_TYPES.THIRD_PERSON]: { label: '第三人称', cameraMode: 'THIRD_PERSON', engineModule: 'ThirdPersonControls', keepsCharacter: true },
  [CONTROL_TYPES.CRUISE_FOLLOW]: { label: '循迹巡航', cameraMode: 'CRUISE_FOLLOW', engineModule: 'CurveLine', keepsCharacter: false }
}

/** 控件类型 → 元数据；未知值显式报错（原实现会落到默认分支）。 */
export function resolveControlType(value) {
  const controlType = Number(value)
  if (!CONTROL_TYPE_SET.has(controlType)) throw new Error(`未知控件类型：${value}`)
  return { controlType, ...CONTROL_TYPE_META[controlType] }
}

/** 第三人称角色参数：速度取自原实现（跑 5、走 2），默认角色模型为 image/Xbot.glb。 */
export const CHARACTER_DEFAULTS = Object.freeze({
  characterPath: 'image/Xbot.glb',
  thirdPersonPosition: [0, 0, 25],
  runSpeed: 5,
  walkSpeed: 2,
  turnLerp: 0.2,
  animationTimeScale: 0.5
})

/** 第一人称参数：灵敏度取自原实现（movement * 0.002）。 */
export const FIRST_PERSON_DEFAULTS = Object.freeze({ pointerSpeed: 1, sensitivity: 0.002, eulerOrder: 'YXZ' })

/**
 * 建模角色行走配置。第三人称必须给出可加载的角色模型；缺省沿用原实现的内置模型。
 * @param input { characterPath?, thirdPersonPosition?, runSpeed?, walkSpeed? }
 */
export function defineCharacter(input = {}) {
  const characterPath = input.characterPath ?? CHARACTER_DEFAULTS.characterPath
  if (characterPath !== null && !String(characterPath).trim()) throw new Error('角色模型路径不能为空字符串')
  const speed = (value, fallback, label) => {
    const number = Number(value ?? fallback)
    if (!Number.isFinite(number) || number <= 0) throw new Error(`${label}必须为正数：${value}`)
    return number
  }
  return {
    characterPath: characterPath === null ? null : String(characterPath),
    thirdPersonPosition: requireVector(input.thirdPersonPosition ?? CHARACTER_DEFAULTS.thirdPersonPosition, '第三人称位置'),
    runSpeed: speed(input.runSpeed, CHARACTER_DEFAULTS.runSpeed, '奔跑速度'),
    walkSpeed: speed(input.walkSpeed, CHARACTER_DEFAULTS.walkSpeed, '行走速度'),
    turnLerp: Number(input.turnLerp ?? CHARACTER_DEFAULTS.turnLerp),
    animationTimeScale: Number(input.animationTimeScale ?? CHARACTER_DEFAULTS.animationTimeScale)
  }
}

/**
 * 切换控件类型时的副作用描述：第三人称切换到其他类型要释放角色，
 * 复位类型保留当前控件只重置相机。
 * @param from 当前控件类型；@param to 目标控件类型
 */
export function switchControlType(from, to) {
  const previous = resolveControlType(from)
  const next = resolveControlType(to)
  return {
    from: previous.controlType,
    to: next.controlType,
    changed: previous.controlType !== next.controlType,
    // 复位不切换控件，只重置相机。
    applyControl: next.controlType !== CONTROL_TYPES.RESET,
    releaseCharacter: previous.keepsCharacter && !next.keepsCharacter,
    attachCharacter: !previous.keepsCharacter && next.keepsCharacter,
    resetCamera: next.controlType === CONTROL_TYPES.RESET
  }
}

/**
 * 第三人称按键解码：原实现按键集为 W/A/S/D，Shift 在走与跑之间切换。
 * 返回目标朝向角（弧度）与速度倍率，供宿主直接驱动角色。
 * @param keys { w, a, s, d, shift }
 */
export function thirdPersonIntent(keys = {}) {
  const w = Boolean(keys.w)
  const a = Boolean(keys.a)
  const s = Boolean(keys.s)
  const d = Boolean(keys.d)
  const shift = Boolean(keys.shift)
  const moving = w || a || s || d
  let heading = 0
  if (w) heading = a ? Math.PI / 4 : d ? -Math.PI / 4 : 0
  else if (s) heading = a ? Math.PI / 4 + Math.PI / 2 : d ? -Math.PI / 4 - Math.PI / 2 : Math.PI
  else if (a) heading = Math.PI / 2
  else if (d) heading = -Math.PI / 2
  // 原实现：有角色模型且处于 run 状态、或无角色模型时为「奔跑速度」，否则为「行走速度」。
  return { moving, running: moving && shift, heading, idle: !moving }
}

/** 3D 世界持久化键（原实现存入画面资产 / linkTree）。 */
export const WORLD_PERSIST_KEYS = Object.freeze([
  'modelpath',
  'modellist',
  'modelloaded',
  'modelactivelist',
  'modelcurvelist',
  'routelist',
  'panellist3dworld',
  'currentcamerainfo',
  'defaultcamerainfo',
  'modelconfigver',
  'modelrunshow',
  'followModel'
])

/**
 * 校验 3D 世界持久化结构：缺键补默认、未知键报错。
 * @param input 键名大小写不敏感（原实现两种大小写混用）。
 */
export function normalizeWorldPersist(input = {}) {
  const lowered = new Map(Object.entries(input).map(([key, value]) => [key.toLowerCase(), value]))
  for (const key of lowered.keys()) {
    if (!WORLD_PERSIST_KEYS.includes(key)) throw new Error(`未知 3D 世界持久化键：${key}`)
  }
  const read = (key, fallback) => lowered.get(key) ?? fallback
  return {
    modelpath: String(read('modelpath', '')),
    modellist: toList(read('modellist', [])),
    modelloaded: Boolean(read('modelloaded', false)),
    modelactivelist: toList(read('modelactivelist', [])),
    modelcurvelist: toList(read('modelcurvelist', [])),
    routelist: toList(read('routelist', [])),
    panellist3dworld: toList(read('panellist3dworld', [])),
    currentcamerainfo: read('currentcamerainfo', null),
    defaultcamerainfo: read('defaultcamerainfo', null),
    modelconfigver: Number(read('modelconfigver', 0)),
    modelrunshow: Boolean(read('modelrunshow', false)),
    followModel: read('followmodel', read('followModel', null))
  }
}

function toList(value) {
  if (value === null || value === undefined) return []
  return Array.isArray(value) ? value.slice() : [value]
}

function requireVector(value, message) {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(`${message}必须是三元组`)
  return value.map((axis) => {
    const number = Number(axis)
    if (!Number.isFinite(number)) throw new Error(`${message}必须是数值：${axis}`)
    return number
  })
}
