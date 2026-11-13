// 画面资产内容（`SCREEN` 的 `content`）的纯函数：只做字段合并与体积核算，不碰 HTTP、不依赖 Vue。
//
// 画面内容里有两份「同一画面的不同呈现」：
// - `scadaDrawing`：2D 图纸文档，图纸校验/版本/运行态只认它；
// - `industrialScene`：3D 工业 DSL 场景，由图元映射、CAD 覆盖或页面助手生成。
// 两者平级存放、各自演进：3D 不在 2D 文档内部，2D 的 schema 变化不会连带 3D 一起迁移。

/** 后端 `ScadaAssetStore.validateSize` 的硬限：单项资产内容不得超 4 MiB。 */
export const ASSET_LIMIT_BYTES = 4 * 1024 * 1024
/** 工业 DSL 侧 `MAX_DOCUMENT_BYTES`：超过它说明场景本身已经过重，只提示不拦截。 */
export const INDUSTRIAL_HINT_BYTES = 2 * 1024 * 1024

const clone = (value) => JSON.parse(JSON.stringify(value))

/** UTF-8 字节数：后端按序列化后的 JSON 字节判限，不按字符数。 */
export function byteSize(value) {
  return new TextEncoder().encode(JSON.stringify(value ?? null)).length
}

/**
 * 可选字段三态写回（3D 场景、图元→设备族映射都用同一套语义）：
 * - `undefined`：保留已存值（不知道这份配置的宿主不会把别人存好的抹掉）；
 * - `null`：显式清空；
 * - 其他：覆盖。
 */
export function applyOptionalField(content, field, value) {
  if (value === null) {
    delete content[field]
  } else if (value !== undefined) {
    content[field] = clone(value)
  }
  return content
}

/** 3D 场景三态写回，语义见 `applyOptionalField`。 */
export function applyIndustrialScene(content, industrialScene) {
  return applyOptionalField(content, 'industrialScene', industrialScene)
}

/**
 * 把图纸写回画面内容：只改画布尺寸、图纸文档、可选的名称与 3D 场景，
 * 其余字段（图元、变量绑定、页面控件配置等）原样保留。
 *
 * 返回新对象，不改入参。
 */
export function withDrawingContent(content, document, options = {}) {
  const next = clone(content ?? {})
  const scene = clone(document)
  next.type = 'drawing'
  next.name = options.name ?? next.name
  next.profile = { ...(next.profile ?? {}), width: scene.width, height: scene.height }
  next.scadaDrawing = scene
  applyIndustrialScene(next, options.industrialScene)
  applyOptionalField(next, 'industrialMapping', options.industrialMapping)
  return next
}

/**
 * 图元→设备族的语义映射。只保留「与默认映射不同」的项：默认值来自图元声明或
 * `SYMBOL_EQUIPMENT_TYPES`，存全量既占体积又会在默认表升级时把旧值钉死。
 *
 * @param mapping 当前映射（可能含默认值）
 * @param defaults 默认映射（图元标识 → 设备族）
 * @returns 差分映射；没有任何覆盖时返回 `null`（表示清空）
 */
export function mappingOverride(mapping, defaults) {
  if (!mapping) return null
  const diff = {}
  for (const [code, type] of Object.entries(mapping)) {
    if (!type || defaults?.[code] === type) continue
    diff[code] = type
  }
  return Object.keys(diff).length ? diff : null
}

/**
 * 保存前核算体积。
 *
 * @returns `{ total, scene, overLimit, overHint }`：`overLimit` 为后端硬限溢出，
 *   调用方必须拦下；`overHint` 只是 3D 场景偏大，调用方给出提示即可。
 */
export function measureContent(content) {
  const total = byteSize(content)
  const scene = content?.industrialScene ? byteSize(content.industrialScene) : 0
  return {
    total,
    scene,
    overLimit: total > ASSET_LIMIT_BYTES,
    overHint: scene > INDUSTRIAL_HINT_BYTES
  }
}
