// 客户端二次开发（白皮书 §5.7.13）：提供组件开发包、图库开发包与驱动开发包，方便用户扩展。
// 内核负责开发包目录、组件/图元/驱动的定义与注册、可脚本引用的方法与属性、以及自定义图库
// 的无代码制作契约；纯计算，不接触 DOM、真实插件系统与后端。

/** 三类开发包。 */
export const SDK_PACKAGES = [
  { code: 'COMPONENT', label: '组件开发包', desc: '数据库组件与界面组件开发' },
  { code: 'GALLERY', label: '图库开发包', desc: '自定义图库，无需编写代码' },
  { code: 'DRIVER', label: '驱动开发包', desc: '开放驱动，只关心协议本身' }
]

/** 组件开发包的两类：数据库组件、界面组件。 */
export const COMPONENT_KINDS = {
  DATABASE: 'DATABASE', // 新点类型与数据库组件
  UI: 'UI' // 新图元与画面全局组件
}

/** 组件开发包提供的能力（构建框架、基本方法、数据存储、消息处理、数据库通信）。 */
export const COMPONENT_CAPABILITIES = ['FRAMEWORK', 'METHODS', 'STORAGE', 'MESSAGE', 'DB_COMMUNICATION']

const PACKAGE_SET = new Set(SDK_PACKAGES.map((item) => item.code))
const KIND_SET = new Set(Object.values(COMPONENT_KINDS))
const CAPABILITY_SET = new Set(COMPONENT_CAPABILITIES)

/**
 * 定义组件（组件开发包）：开发人员在其中进行外观绘制、事件处理与数据通信，
 * 并可定义组件自己的方法与属性，供脚本引用。
 * @param input { code, kind, label?, capabilities?, properties?, methods?, draw?, onEvent? }
 */
export function defineComponent(input) {
  const code = requireText(input?.code, '组件缺少编码')
  const kind = requireText(input?.kind, '组件缺少类型').toUpperCase()
  if (!KIND_SET.has(kind)) throw new Error(`未知组件类型：${input?.kind}`)
  const capabilities = (input?.capabilities ?? ['FRAMEWORK']).map((capability) => {
    const value = String(capability).toUpperCase()
    if (!CAPABILITY_SET.has(value)) throw new Error(`未知组件能力：${capability}`)
    return value
  })
  for (const cb of ['draw', 'onEvent']) {
    if (input?.[cb] !== undefined && typeof input[cb] !== 'function') throw new Error(`组件 ${cb} 必须是函数`)
  }
  return {
    code,
    kind,
    label: input?.label ?? code,
    capabilities,
    // 自定义属性：脚本可读；类型用于校验。
    properties: normalizeMembers(input?.properties, '属性'),
    // 自定义方法：脚本可调用。
    methods: normalizeMembers(input?.methods, '方法'),
    draw: input?.draw,
    onEvent: input?.onEvent
  }
}

function normalizeMembers(members, label) {
  const result = {}
  for (const [name, spec] of Object.entries(members ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`非法${label}名：${name}`)
    result[name] = typeof spec === 'string' ? { type: spec } : { ...(spec ?? {}) }
  }
  return result
}

/**
 * 组件注册表：登记数据库组件与界面组件，供画面与脚本消费。
 */
export function createComponentRegistry() {
  const components = new Map()
  return {
    register(component) {
      const entry = defineComponent(component)
      if (components.has(entry.code)) throw new Error(`组件已注册：${entry.code}`)
      components.set(entry.code, entry)
      return entry.code
    },
    get(code) {
      return components.get(code) ?? null
    },
    byKind(kind) {
      const value = String(kind).toUpperCase()
      return [...components.values()].filter((item) => item.kind === value).map(({ draw, onEvent, ...rest }) => ({ ...rest }))
    },
    list() {
      return [...components.values()].map(({ draw, onEvent, ...rest }) => ({ ...rest }))
    },
    /** 供脚本引用的成员清单：组件的方法与属性。 */
    scriptMembers(code) {
      const component = requireEntry(components, code)
      return {
        properties: Object.entries(component.properties).map(([name, spec]) => ({ name, type: spec.type ?? 'any' })),
        methods: Object.entries(component.methods).map(([name, spec]) => ({ name, returns: spec.returns ?? 'any', params: spec.params ?? [] }))
      }
    }
  }
}

/**
 * 自定义图库：无需编写代码即可制作图元。
 * @param input { code, name, primitives, palette?, bindings? }
 *   primitives 为图元基本图形（rect/circle/line/text/image 等）与几何参数；
 *   bindings 为可绑定的变量占位符。
 */
export function defineGallery(input) {
  const code = requireText(input?.code, '图库项缺少编码')
  const name = requireText(input?.name, '图库项缺少名称')
  const primitives = (input?.primitives ?? []).map((item) => {
    const shape = requireText(item?.shape, '图元缺少基本图形')
    return {
      shape,
      ...(item.x !== undefined ? { x: item.x } : {}),
      ...(item.y !== undefined ? { y: item.y } : {}),
      ...(item.width !== undefined ? { width: item.width } : {}),
      ...(item.height !== undefined ? { height: item.height } : {}),
      ...(item.text !== undefined ? { text: item.text } : {}),
      ...(item.fill !== undefined ? { fill: item.fill } : {})
    }
  })
  if (primitives.length === 0) throw new Error('自定义图库至少需要一个图元')
  return {
    code,
    name,
    primitives,
    palette: input?.palette ?? null,
    // 可绑定的变量占位符；绘制即用，无需代码。
    bindings: (input?.bindings ?? []).map((item) => requireText(item, '图库绑定名不合法'))
  }
}

/** 图库注册表：内置图库 + 自定义图库，无代码制作。 */
export function createGalleryRegistry(builtin = []) {
  const items = new Map(builtin.map((item) => [item.code, item]))
  return {
    define(item) {
      const entry = defineGallery(item)
      if (items.has(entry.code)) throw new Error(`图库项已存在：${entry.code}`)
      items.set(entry.code, entry)
      return entry.code
    },
    get(code) {
      return items.get(code) ?? null
    },
    list() {
      return [...items.values()].map((item) => ({ code: item.code, name: item.name, primitives: item.primitives.length, bindings: item.bindings }))
    },
    count() {
      return items.size
    }
  }
}

/**
 * 驱动开发包：任何有 C++ 经验的开发人员都可编制驱动，只需关心协议本身，
 * 无需关心与系统的交互、通信调度与故障处理策略（由驱动框架承担）。
 * @param input { code, language?, protocol?, parse }
 */
export function defineDriverPackage(input) {
  const code = requireText(input?.code, '驱动缺少编码')
  const language = String(input?.language ?? 'CPP').toUpperCase()
  if (language !== 'CPP') throw new Error(`驱动开发包要求 C++ 经验，语言应为 CPP，实际 ${language}`)
  const protocol = requireText(input?.protocol, '驱动缺少协议标识')
  if (typeof input?.parse !== 'function') throw new Error('驱动的协议解析必须是函数')
  return {
    code,
    language,
    protocol,
    // 框架承担的部分：交互、调度与故障处理策略，驱动无需实现。
    frameworkResponsibilities: ['SYSTEM_INTERACTION', 'SCHEDULING', 'FAULT_HANDLING'],
    parse: input.parse
  }
}

/** 用驱动包解析一帧（框架调用；驱动只提供 parse）。 */
export function runDriverParse(driverPackage, frame, context = {}) {
  if (typeof driverPackage?.parse !== 'function') throw new Error('不是有效的驱动开发包')
  return driverPackage.parse(frame, context)
}

/** 开发包目录与用途摘要。 */
export function packageCatalog() {
  return SDK_PACKAGES.map((item) => ({ ...item }))
}

function requireEntry(map, code) {
  const entry = map.get(String(code ?? ''))
  if (!entry) throw new Error(`未注册：${code}`)
  return entry
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
