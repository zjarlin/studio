/**
 * 工程包的编解码 —— 逐条照抄 Kotlin `ScadaBundleCodec.kt`（119 行）。
 *
 * ## 这一层只回答一件事：把引用换成标识
 *
 * 工程包是「可离线保存、可迁到别的租户」的快照，所以包里的引用**不能**是内部
 * 雪花号：那个号在目标租户里指向另一行（或者什么都不指向）。导出方向把
 * `variableId`（19 位雪花号）换成 `variableCode`（位号标识），导入方向反过来。
 * 其余字段**逐字节原样保留** —— 包括键序：`content` 会重新落库成
 * `iot_scada_asset.content` 的 JSON 文本，而变更历史的 `digest` 是对那份字节算的。
 *
 * ## 五个改写面
 *
 * | 位置 | 导出（`toBundleContent`） | 导入（`fromBundleContent`） |
 * | --- | --- | --- |
 * | `content.fbd.tags[]` / `content.sfc.tags[]` | `variableId` → `variableCode` | 反向 |
 * | `scadaDrawing.nodes[]` 与 `.shapes[]` 的 `binding` | 同上 | 同上 |
 * | `content.widgets[]` 的 `binding` | 同上 | 同上 |
 * | `content.widgets[].sources[]` | 同上 | 同上 |
 * | 其余一切 | 原样 | 原样 |
 *
 * 三处刻意的不对称（都在 Kotlin 里成立，照抄）：
 *
 * 1. **导入时多一个入口判断**：`content` 里既没有 `scadaDrawing` / `widgets`、
 *    也没有 `fbd` / `sfc` 时直接原样返回。导出侧没有这个分支 —— 一个没有任何
 *    引用面的资产走一遍改写与直接返回的字节相同，但少一层遍历。
 * 2. **`fbd` / `sfc` 的键名在两侧都改**：`mapControlReferences` 是同一份实现，
 *    只是 `from` / `to` 互换。它们与图纸/大屏共用 `mapReferences()`，
 *    所以「引用不存在」那一句 400 只有一处。
 * 3. **`binding` 为 `null` 时也写回一个 `binding` 键**：Kotlin 是
 *    `item + ("binding" to mapReferences(item["binding"], …))`，而
 *    `mapReferences(null, …)` 原样回 `null`。于是「本来没有 `binding` 键」的节点
 *    在导出后会多出一个 `"binding": null` —— 这会让导出包与导入后的内容**不逐字节
 *    相等**。照抄而不是「顺手修掉」：改它会让「同一份内容在 JVM 与 TS 上算不算
 *    同一版」（`digest`）出现假差异，而那个差异在真库上是不可见的。
 *
 * ## 与 Kotlin 的唯一实现差异
 *
 * `entries.associate { it.key as String to it.value }` 在建新对象时**保序**。
 * TS 侧用 `Object.entries()` + 展开 + 追加实现，键序同样是「原有键按原序、
 * 新键追加在后」—— 这正是 Kotlin `Map.plus` 的语义（`LinkedHashMap`）。
 * 但有一处必须显式处理：`mapReferences()` 里 `filter { it.key != from }` 之后再
 * `+ (to to code)`，于是**若源对象本来就有 `to` 键**，Kotlin 的 `plus` 会保留它
 * 原来的位置并更新值；TS 的对象展开同样保留位置。两者一致，不必特判。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import type { ScadaAssetView, ScadaBundle, ScadaBundleAsset } from '../shared/index.ts'
import { SCADA_BUNDLE_FORMAT, SCADA_BUNDLE_VERSION } from '../shared/index.ts'

/** 一份资产内容（JSON 对象）。 */
type Content = Record<string, unknown>

/** 工程包资产的条数上限（Kotlin `SCADA_BUNDLE_MAX_ASSETS`）。 */
export const BUNDLE_MAX_ASSETS = 5000

/** `Map<*, *>` 的等价物：非对象（含数组、`null`）一律回 `null`。 */
function objectOf(value: unknown): Content | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Content)
    : null
}

/** `List<*>` 的等价物：不是数组就当空列表（Kotlin `as? List<*> ?: emptyList()`）。 */
function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}

/**
 * 导出：把租户资产转成只带标识引用、可离线保存的工程包
 * （Kotlin `exportBundle()`，`ScadaBundleCodec.kt:22`）。
 *
 * 排序是 `compareBy({ kind }, { code })`：**两个键都参与**。只按 `code` 排会让
 * 「先 kind 后 code」的目录树顺序与导出顺序不一致，而用户会拿两者对照着看。
 *
 * 调用方负责先把内置图元滤掉（它们随迁移交付、在所有部署里字节相同，
 * 带上只是把 520 KB 几何复制一份，导入到别的机器还会撞上「内置图元只读」）。
 */
export function exportBundle(
  assets: readonly ScadaAssetView[],
  layout: Content,
  revision: string,
  now: number,
): ScadaBundle {
  const codes = new Map(assets.map((asset) => [asset.id, asset.code]))
  const exported = assets
    .map((asset) => ({
      code: asset.code,
      name: asset.name,
      kind: asset.kind,
      content: toBundleContent(asset.content, codes),
    }))
    .sort((left, right) => {
      if (left.kind !== right.kind) return left.kind < right.kind ? -1 : 1
      if (left.code !== right.code) return left.code < right.code ? -1 : 1
      return 0
    })
  return {
    format: SCADA_BUNDLE_FORMAT,
    version: SCADA_BUNDLE_VERSION,
    revision,
    exportedAt: now,
    assets: exported,
    layout,
  }
}

/**
 * 导入：按标识把引用还原成目标租户的变量身份
 * （Kotlin `fromBundleContent()`，`ScadaBundleCodec.kt:42`）。
 *
 * 标识在目标租户里不存在时**抛 400 整包拒绝**，不落库 —— 否则会留下一批指向
 * 不存在变量的坏画面，而用户在画布上看到的是一屏 `--`。
 */
export function fromBundleContent(content: Content, codes: ReadonlyMap<string, string>): Content {
  const drawing = objectOf(content.scadaDrawing)
  const widgets = Array.isArray(content.widgets) ? content.widgets : null
  // Kotlin 的判据是 `content["fbd"] == null && content["sfc"] == null`：`null` 与
  // 「没有这个键」等价（`==` 对 `null` 两边都成立）。所以这里判的是
  // `== null` 语义而不是 `=== undefined` —— 显式写 `"fbd": null` 的包也走这条快路。
  const fbd = content.fbd
  const sfc = content.sfc
  if (drawing === null && widgets === null
    && (fbd === null || fbd === undefined) && (sfc === null || sfc === undefined)) {
    return content
  }
  let result = mapControlReferences(content, codes, 'variableCode', 'variableId')
  if (drawing !== null) {
    const mapped: Content = { ...drawing }
    for (const key of ['nodes', 'shapes'] as const) {
      const objects = drawing[key]
      if (!Array.isArray(objects)) continue
      mapped[key] = objects.map((node) => {
        const item = objectOf(node)
        if (item === null) return node
        return { ...item, binding: mapReferences(item.binding, codes, 'variableCode', 'variableId') }
      })
    }
    result = { ...result, scadaDrawing: mapped }
  }
  if (widgets !== null) {
    result = {
      ...result,
      widgets: widgets.map((widget) => {
        const item = objectOf(widget)
        if (item === null) return widget
        const sources = Array.isArray(item.sources) ? item.sources : null
        const withBinding = {
          ...item,
          binding: mapReferences(item.binding, codes, 'variableCode', 'variableId'),
        }
        if (sources === null) return withBinding
        return {
          ...withBinding,
          sources: sources.map((source) => mapReferences(source, codes, 'variableCode', 'variableId')),
        }
      }),
    }
  }
  return result
}

/**
 * 导出侧：把内部身份换成标识，其余字段原样保留
 * （Kotlin `toBundleContent()`，`ScadaBundleCodec.kt:79`）。
 *
 * 与 {@link fromBundleContent} 的 `from` / `to` 恰好互换 —— 两处都调
 * {@link mapReferences}，所以「引用不存在」那一句 400 只有一份。
 */
function toBundleContent(content: Content, codes: ReadonlyMap<string, string>): Content {
  let result = mapControlReferences(content, codes, 'variableId', 'variableCode')
  const drawing = objectOf(content.scadaDrawing)
  if (drawing !== null) {
    const mapped: Content = { ...drawing }
    for (const key of ['nodes', 'shapes'] as const) {
      const objects = drawing[key]
      if (!Array.isArray(objects)) continue
      mapped[key] = objects.map((node) => {
        const item = objectOf(node)
        if (item === null) return node
        return { ...item, binding: mapReferences(item.binding, codes, 'variableId', 'variableCode') }
      })
    }
    result = { ...result, scadaDrawing: mapped }
  }
  const widgets = Array.isArray(content.widgets) ? content.widgets : null
  if (widgets !== null) {
    result = {
      ...result,
      widgets: widgets.map((widget) => {
        const item = objectOf(widget)
        if (item === null) return widget
        const sources = Array.isArray(item.sources) ? item.sources : null
        const withBinding = {
          ...item,
          binding: mapReferences(item.binding, codes, 'variableId', 'variableCode'),
        }
        if (sources === null) return withBinding
        return {
          ...withBinding,
          sources: sources.map((source) => mapReferences(source, codes, 'variableId', 'variableCode')),
        }
      }),
    }
  }
  return result
}

/**
 * 只改写承载变量引用的那个字段（Kotlin `mapReferences()`，`ScadaBundleCodec.kt:104`）。
 *
 * 三条边界：
 *
 * 1. **不是对象 → 原样返回**（含 `null`）。这就是「没有 `binding` 的节点导出后多一个
 *    `"binding": null`」的来源，见文件头第 3 条。
 * 2. **没有 `from` 字段 → 建一个同内容的浅拷贝**（Kotlin 的
 *    `source.entries.associate { … }`）。不返回原对象是为了让调用方的
 *    `{...item, binding}` 拼装始终拿到新对象 —— 与 Kotlin 的不可变 `Map` 同义。
 * 3. **引用的标识查不到 `codes` → 400**。导出方向是「身份不属于当前租户」，
 *    导入方向是「标识在目标租户不存在」，Kotlin 两边共用同一句话。
 */
function mapReferences(
  value: unknown,
  codes: ReadonlyMap<string, string>,
  from: string,
  to: string,
): unknown {
  const source = objectOf(value)
  if (source === null) return value
  const reference = source[from]
  if (typeof reference !== 'string') {
    return { ...source }
  }
  const code = codes.get(reference)
  if (code === undefined) {
    throw platformError('validation', `位号不存在或不属于当前租户：${reference}`)
  }
  const next: Content = {}
  for (const [key, item] of Object.entries(source)) {
    if (key === from) continue
    next[key] = item
  }
  next[to] = code
  return next
}

/**
 * 控制输入按变量标识交换（Kotlin `mapControlReferences()`，`ScadaBundleCodec.kt:112`）。
 *
 * 只走 `fbd` / `sfc` 两段的 `tags[]`：控制逻辑的输入表是唯一按 `variableId` 记引用的
 * 地方（`controlVariables()` 读的也是它）。两段结构相同，所以一支循环 —
 * 分成两段重复代码会让「以后加第三种控制图」变成两处改一处漏。
 *
 * 没有 `tags` 时**整段跳过**并保留原 `content`：`fbd` 存在但还没有任何输入是常见的
 * 中间状态，把 `tags` 补成 `[]` 会让内容字节变化。
 */
function mapControlReferences(
  content: Content,
  codes: ReadonlyMap<string, string>,
  from: string,
  to: string,
): Content {
  let result = content
  for (const mode of ['fbd', 'sfc'] as const) {
    const section = objectOf(content[mode])
    if (section === null) continue
    const tags = section.tags
    if (!Array.isArray(tags)) continue
    const mapped = tags.map((tag) => mapReferences(tag, codes, from, to))
    result = { ...result, [mode]: { ...section, tags: mapped } }
  }
  return result
}

/**
 * 包格式与规模的基本约束（Kotlin `requireBundle()`，`ScadaAssetStore.kt:860`）。
 *
 * 四条判据，计划与导入**共用**同一份 —— 理由写在 `ScadaBundlePlan` 的契约注释里：
 * 预览说不能导入，提交也必须拒绝。
 *
 * 「标识重复」在这里判而不是靠库的唯一索引：包内重复的那两条会在
 * `associateBy { it.code }` 里静默丢掉一条，而用户看到的是「导入成功但少了一条」。
 * 文案里只带前 120 个字符（`take(120)`）：一个手工拼错的包可能有上千条重复。
 */
export function requireBundle(bundle: ScadaBundle): void {
  if (bundle.format !== SCADA_BUNDLE_FORMAT) {
    throw platformError('validation', '不是本平台的工程包')
  }
  if (bundle.version !== SCADA_BUNDLE_VERSION) {
    throw platformError('validation', `工程包版本不受支持：${bundle.version}`)
  }
  if (bundle.assets.length === 0 || bundle.assets.length > BUNDLE_MAX_ASSETS) {
    throw platformError('validation', '工程包资产数量不合理')
  }
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const asset of bundle.assets) {
    if (seen.has(asset.code)) duplicates.add(asset.code)
    seen.add(asset.code)
  }
  if (duplicates.size > 0) {
    const listed = [...duplicates].sort().join('、')
    throw platformError('validation', `工程包内标识重复：${listed.slice(0, 120)}`)
  }
}

/**
 * `kind` 的中文名（Kotlin `kindLabel()`，`ScadaAssetStore.kt:1271`）。
 *
 * 只用在「目标租户里已有同标识的**位号**，类型不一致」这一句冲突说明里。
 * 未知 kind 原样回 —— 与 Kotlin 的 `else -> kind` 同义。
 */
export function kindLabel(kind: string): string {
  switch (kind) {
    case 'SCREEN': return '画面'
    case 'VARIABLE': return '位号'
    case 'FUNCTION': return '函数'
    case 'DASHBOARD': return '大屏'
    case 'FLOW': return '流程'
    case 'SCRIPT': return '脚本'
    case 'SYMBOL': return '图元'
    case 'CONTROL_LOGIC': return '控制逻辑'
    case 'API': return '接口'
    default: return kind
  }
}

/** 工程包里的一条资产的视图（落库前用 `draft:` 前缀的假 id）。 */
export function draftOf(asset: ScadaBundleAsset, id: string): ScadaAssetView {
  return {
    id,
    code: asset.code,
    name: asset.name,
    kind: asset.kind,
    revision: '0',
    content: asset.content,
  }
}
