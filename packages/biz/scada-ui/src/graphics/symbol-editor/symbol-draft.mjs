// 项目图元的在线草稿：把画布上的绘制结果收敛成 kind=SYMBOL 的声明式 content。
// 只处理纯数据，不访问网络、不持有 Vue 状态；落库前的严格校验仍由共享
// validateSymbolDefinition 与 JVM 的 validateSymbolContent 负责，这里不另写一套规则。

/** 图元草稿默认画布尺寸；与项目图元 128×128 的导入尺寸保持一致。 */
export const SYMBOL_CANVAS = { width: 128, height: 128 }

/** 在线编辑只开放声明式部件：路径、文本、内嵌图片。脚本与渲染器参数一律不接受。 */
export const SYMBOL_PART_KINDS = [
  { kind: 'path', label: '路径' },
  { kind: 'text', label: '文本' }
]

const PALETTE = ['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm']
// JVM 端 SYMBOL 表头只接受字母、数字与下划线；这里保持同一条规则，避免前端放过 `-` 后到后端才失败。
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

const clone = (value) => JSON.parse(JSON.stringify(value))

function identifier(value) {
  return typeof value === 'string' && IDENTIFIER.test(value)
}

function number(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function text(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * 下一个项目图元标识：取已有 custom_N 的最大序号 +1，已占用的序号继续跳过。
 * 标识由界面自动生成，用户只填名称与分类，避免手输后才发现前缀或唯一性不合法。
 */
export function nextCustomSymbolCode(codes) {
  const taken = new Set(codes)
  let max = 0
  for (const code of taken) {
    const match = /^custom_(\d+)$/.exec(code)
    if (!match) continue
    const index = Number(match[1])
    if (Number.isSafeInteger(index)) max = Math.max(max, index)
  }
  let index = max + 1
  while (taken.has('custom_' + index)) index += 1
  return 'custom_' + index
}

/**
 * 空白图元：带一个矩形路径部件，打开编辑器就能看到可操作对象。
 * 标识必须是 custom_ 前缀，与 JVM 端 SYMBOL 命名约束一致。
 */
export function emptySymbolDraft(code = 'custom_symbol', name = '新图元') {
  return {
    code,
    name,
    category: '项目图库',
    width: SYMBOL_CANVAS.width,
    height: SYMBOL_CANVAS.height,
    parts: [
      { id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }
    ],
    ports: [],
    signals: [],
    template: '',
    html: '',
    vueSource: '',
    script: '',
    svg: '',
    component: '',
    parameters: []
  }
}

/** 从已有图元资产构造可编辑草稿；未知字段不复制，避免把运行态注入写回。 */
export function draftFromSymbol(asset) {
  if (!asset || asset.kind !== 'SYMBOL') throw new Error('该资产不是项目图元')
  const content = asset.content ?? {}
  return {
    code: asset.code,
    name: asset.name ?? asset.code,
    category: content.category ?? '项目图库',
    width: content.width ?? SYMBOL_CANVAS.width,
    height: content.height ?? SYMBOL_CANVAS.height,
    parts: clone(content.parts ?? []),
    ports: clone(content.ports ?? []),
    signals: [...(content.signals ?? [])],
    template: typeof content.template?.source === 'string' ? content.template.source : '',
    html: typeof content.html?.source === 'string' ? content.html.source : '',
    vueSource: typeof content.html?.vueSource === 'string' ? content.html.vueSource : '',
    ...(content.html?.sourcePackage ? { sourcePackage: clone(content.html.sourcePackage) } : {}),
    script: typeof content.html?.script === 'string' ? content.html.script : '',
    svg: typeof content.svg?.source === 'string' ? content.svg.source : '',
    parameters: clone(content.template?.parameters ?? content.html?.parameters ?? []),
    component: typeof content.component?.key === 'string' ? content.component.key : '',
    ...(content.chart && typeof content.chart === 'object' ? { chart: clone(content.chart) } : {})
  }
}

/** 新增一个路径部件：默认是 1/4 画布的方块，避免落成 0 尺寸的不可见图元。 */
export function addPathPart(draft) {
  const next = clone(draft)
  const index = next.parts.filter((part) => part.d !== undefined).length + 1
  next.parts.push({
    id: nextId(next.parts, 'path' + index),
    d: 'M 24 24 H 104 V 104 H 24 Z',
    fill: 'body',
    stroke: 'outline',
    strokeWidth: 2
  })
  return next
}

/** 新增一个文本部件；位置取画布中心，字号固定为可读的 14。 */
export function addTextPart(draft, label = '文本') {
  const next = clone(draft)
  const index = next.parts.filter((part) => part.text !== undefined).length + 1
  next.parts.push({
    id: nextId(next.parts, 'text' + index),
    text: label,
    x: Math.round(next.width / 2),
    y: Math.round(next.height / 2),
    fontSize: 14,
    fill: 'outline'
  })
  return next
}

/** 部件 ID 在同一个图元内唯一：重复时追加序号，而不是静默覆盖。 */
function nextId(parts, base) {
  if (!parts.some((part) => part.id === base)) return base
  let index = 2
  while (parts.some((part) => part.id === base + index)) index += 1
  return base + index
}

/** 删除部件；至少保留一个，否则图元无法通过校验也无法显示。 */
export function removePart(draft, id) {
  const next = clone(draft)
  if (next.parts.length <= 1) throw new Error('图元至少需要一个部件')
  const index = next.parts.findIndex((part) => part.id === id)
  if (index === -1) throw new Error('部件不存在：' + id)
  next.parts.splice(index, 1)
  return next
}

/** 更新单个部件的可编辑字段，只接受白名单，避免渲染参数透传。 */
export function updatePart(draft, id, patch) {
  const next = clone(draft)
  const part = next.parts.find((item) => item.id === id)
  if (!part) throw new Error('部件不存在：' + id)
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (!EDITABLE_KEYS.has(key)) continue
    part[key] = value
  }
  if (part.d !== undefined) {
    if (!text(part.d) || PALETTE.indexOf(part.fill) === -1 || PALETTE.indexOf(part.stroke) === -1) {
      throw new Error('路径部件的颜色不合法')
    }
  }
  return next
}

const EDITABLE_KEYS = new Set([
  'd',
  'fill',
  'stroke',
  'strokeWidth',
  'text',
  'x',
  'y',
  'fontSize'
])

/**
 * 端口：图元库里的端口是连线锚点，坐标相对图元左上角。
 * 在线编辑只允许落在画布内，越界直接拒绝。
 */
export function addPort(draft, x, y) {
  const next = clone(draft)
  if (!number(x) || !number(y) || x < 0 || y < 0 || x > next.width || y > next.height) {
    throw new Error('端口坐标必须落在图元范围内')
  }
  next.ports.push({ id: nextId(next.ports, 'port'), x, y })
  return next
}

export function removePort(draft, id) {
  const next = clone(draft)
  const index = next.ports.findIndex((port) => port.id === id)
  if (index === -1) throw new Error('端口不存在：' + id)
  next.ports.splice(index, 1)
  return next
}

/** 落库载荷：把草稿裁成 JVM 认识的字段，未知字段不发送。 */
export function symbolContentFromDraft(draft) {
  if (!identifier(draft.code) || !draft.code.startsWith('custom_')) {
    throw new Error('项目图元标识必须以 custom_ 开头且只含字母、数字或下划线')
  }
  if (!text(draft.category)) throw new Error('图元分类不能为空')
  return {
    category: draft.category.trim(),
    width: draft.width,
    height: draft.height,
    parts: clone(draft.parts),
    ports: clone(draft.ports),
    signals: [...draft.signals],
    // 配方互斥：组件图元只存组件键；其次是图表 / HTML / 模板。
    // 手工改过部件时由调用方传空串丢掉它们。
    ...(typeof draft.component === 'string' && draft.component.trim()
      ? { component: { key: draft.component.trim() } }
      : draft.chart && typeof draft.chart === 'object'
        ? { chart: clone(draft.chart) }
          : typeof draft.html === 'string' && draft.html.trim()
          ? {
              html: {
                source: draft.html,
                ...(draft.vueSource ? { vueSource: draft.vueSource } : {}),
                ...(draft.sourcePackage ? { sourcePackage: clone(draft.sourcePackage) } : {}),
                parameters: clone(draft.parameters ?? []),
                ...(typeof draft.script === 'string' && draft.script.trim()
                  ? { script: draft.script }
                  : {})
              }
            }
          : typeof draft.template === 'string' && draft.template.trim()
            ? { template: { source: draft.template, parameters: clone(draft.parameters ?? []) } }
            : {})
  }
}
