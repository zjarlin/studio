/**
 * 资产协议校验 —— **图元那一支**的逐条移植。
 *
 * 冻结语义来自 Kotlin 三个文件（`git show f90601df:<path>`）：
 *
 * | Kotlin | 行数 | 这里 |
 * | --- | --- | --- |
 * | `ScadaAssetValidation.kt`（`validateHeader` / `validateSymbolContent` 及 8 个 private helper） | 1260 | {@link validateHeader}、{@link validateSymbolContent} 等 |
 * | `ScadaCompositionValidation.kt`（`validateSymbolSnapshot` / `validateCompositionContent`） | 275 | {@link validateSymbolSnapshot}、{@link validateCompositionContent} |
 * | `ScadaSymbolSourcePackage.kt`（`validateSymbolSourcePackage`） | 68 | {@link validateSymbolSourcePackage} |
 *
 * 另有两条来自 `ScadaAssetStore.kt`：`validateSize()`（4 MiB）与
 * `validateSnapshots()` 的图元支（根图元不得自带 `assetVersion`、子快照要回表核版本）。
 *
 * ## 为什么这一支能单独先落
 *
 * `POST /restore-resource` 与 `PUT /resource` 要走**整份** `validateResource`：
 * 变量、函数、脚本、流程、大屏、控制逻辑、接口，外加 `validateDrawingReferences`
 * 那一串画面校验器。图元写侧（`PUT /symbols`、`/symbols/delete`、`/symbols/restore`）
 * 只走 `validateResource("SYMBOL", …)` → `validateSymbolContent()`，
 * 而它**不读库、不查引用图**：图元既不会悬空引用别人，也不会成环
 * （`ScadaReferenceGuard.kt:44` 那段「本次写入的都是图元时直接放行」）。
 *
 * 于是这一轮的全部增量就是这份文件 + 三条路由，不需要动解释器、不需要租户锁。
 *
 * ## 文案是契约，不是提示
 *
 * 下面每一条 `platformError` 的文案都与 Kotlin 逐字相同（前端按字符串分支，
 * 例如「项目图元 HTML 不能引用外链脚本」与「…不能引用外部样式或资源」是两个
 * 不同的修法）。改文案等于改协议。
 *
 * ## 与 Kotlin 的**有意**偏离（都已记账）
 *
 * 1. **JSON 数字形态丢失**：Kotlin 的 `Map<String, Any?>` 区分 `Int 1` 与
 *    `Double 1.0`（`1 != 1.0`），而 `JSON.parse` 两者都给 `number`。所以
 *    `{"version": 1.0}` 在 JVM 上被拒、在这里通过。这一条影响 `composition.version`、
 *    `scene.version`、`sourcePackage.version` 与 `normalizedSnapshot` 的深比较。
 * 2. **`URLDecoder.decode` 的失败路径**：Kotlin 对坏的 `%` 序列抛
 *    `IllegalArgumentException` → 500；这里按前端
 *    `canvas-kernel/catalog/catalog.mjs:101` 的处置，判成「危险 SVG」→ 400
 *    「图片部件只接受内嵌 PNG、JPEG 或 SVG」。产生 500 比判成非法更糟。
 * 3. **`String.isBlank()` 的空白集合**：Kotlin 的 `Char.isWhitespace()` 含
 *    `\u001c`…`\u001f`（文件/组分隔符），JS 的 `\s` 不含。落进这条差异的只有
 *    「分类全是分隔符」这种构造值，`1 至 80 个有效字符` 那一句仍然照常触发。
 * 4. **字节数**：`validateSize()` 用 `JSON.stringify` 的 UTF-8 字节数，
 *    Jackson 的 `writeValueAsBytes` 在这四类值上与它不同 —— 非 ASCII 转义
 *    （Jackson 默认不转义）、`1.0` 与 `1`、`1e21` 的科学计数。台账已有条目。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { validateApiContent } from '@zjarlin/scada-evaluator/assets.mjs'
import { validateIndustrialScene, validateIndustrialSymbol } from '@zjarlin/scada-kernel/protocol'
import {
  type DrawingActionReference,
  drawingApis,
  drawingSymbols,
  drawingVariables,
} from './asset-references.ts'

/** 一份资产内容（JSON 对象）。 */
type Content = Record<string, unknown>

/** 项目图元的标识前缀；内置图库（随迁移种入）只读。 */
const CUSTOM_SYMBOL_PREFIX = 'custom_'

/** 单项资产的内容上限（`ScadaAssetStore.validateSize()`）。 */
const ASSET_MAX_BYTES = 4 * 1024 * 1024

/** 图元快照的上限（`validateSymbolSnapshot()`，与上一行**不是**同一条）。 */
const SYMBOL_SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024

const utf8 = new TextEncoder()

/**
 * 一个 JSON 对象；非对象（含数组、`null`）一律给 `null`。
 *
 * 与 Kotlin `value as? Map<*, *>` 同一判据。`Array.isArray` 要显式排除：
 * JS 的 `typeof []` 是 `'object'`，不排除会把数组当对象遍历。
 */
export function isRecord(value: unknown): value is Content {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * `asCompositionMap(path)`：不是对象就 400 `$path 应为对象`。
 *
 * Kotlin 那一版还检查「键都是 String」；JSON 对象的键永远是字符串
 * （`JSON.parse` 不产生 `Symbol`），所以这一条在 TS 侧没有对应判据。
 */
function asRecord(value: unknown, path: string): Content {
  if (!isRecord(value)) {
    throw platformError('validation', `${path} 应为对象`)
  }
  return value
}

/** 键是否**存在**（`containsKey`）。用 `Object.hasOwn` 而不是 `in`：后者走原型链。 */
function hasKey(value: Content, key: string): boolean {
  return Object.hasOwn(value, key)
}

/** Kotlin `Map != null` 的等价物：缺键与显式 `null` 都是「没有」。 */
function present(value: unknown): boolean {
  return value !== undefined && value !== null
}

/** `(value as? Number)?.toDouble()`：非数字给 `null`。 */
function doubleOf(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}

/** `(value as? String)`。 */
function textOf(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

/**
 * `String.isBlank()`：全是空白字符。
 *
 * 见文件头偏离第 3 条 —— `\s` 少了 `\u001c`…`\u001f`。
 */
function isBlank(value: string): boolean {
  return /^\s*$/u.test(value)
}

/** `name.any { it.code < 32 }`：逐个 UTF-16 码元比，与 Kotlin 的 `Char` 一致。 */
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 32) {
      return true
    }
  }
  return false
}

/** `number in minimum..maximum`，且必须是有限值（`Infinity` 与 `NaN` 都不在区间里）。 */
function inRange(value: number | null, minimum: number, maximum: number): boolean {
  return value !== null && Number.isFinite(value) && value >= minimum && value <= maximum
}

/** `symbolNumber()` / `compositionNumber()` 的同一条判据。 */
function numberIn(value: unknown, minimum: number, maximum: number): boolean {
  return inRange(doubleOf(value), minimum, maximum)
}

/** `Set` 相等（`used != catalog.keys`）。 */
function sameMembers(
  left: ReadonlySet<unknown>,
  right: ReadonlySet<unknown>,
): boolean {
  if (left.size !== right.size) {
    return false
  }
  for (const item of left) {
    if (!right.has(item)) {
      return false
    }
  }
  return true
}

/**
 * 结构相等（Kotlin `Map == Map`）。
 *
 * 键序无关（Kotlin 的 `Map.equals` 按 entries 比）；数组按位置比。
 * 数字的 `1` 与 `1.0` 在这里相等 —— 见文件头偏离第 1 条。
 */
export function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false
    }
    return left.every((item, index) => deepEqual(item, right[index]))
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left)
    if (leftKeys.length !== Object.keys(right).length) {
      return false
    }
    return leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]))
  }
  return false
}

// ---------------------------------------------------------------------------
// validateHeader / validateSize
// ---------------------------------------------------------------------------

/** 画面与大屏的标识：允许连字符，且可以数字开头（`1f_main` 这类现场命名）。 */
const SCREEN_CODE = /^[A-Za-z0-9_-]{1,80}$/

/**
 * 图元标识允许短横线：全局图库的内置图元用 `centrifugal-pump` 这类工艺命名，
 * 与项目自定义图元的 `custom_*` 共处一张表，规则必须比其它资产宽。
 */
const SYMBOL_CODE = /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/

/** 其余资产（变量 / 函数 / 脚本 / 流程 / 控制逻辑 / 接口）的标识。 */
const PLAIN_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

/** 原型污染的三个保留名；与 Kotlin 的 `setOf("__proto__", "prototype", "constructor")` 逐字。 */
const RESERVED_CODES = new Set(['__proto__', 'prototype', 'constructor'])

/**
 * 标识与名称的形状（`ScadaAssetValidation.validateHeader`）。
 *
 * 两条判据合成**两种**文案（不是三种）：标识一条、名称一条。前端按这两句分别
 * 高亮标识框与名称框，拆开会让「标识里有空格」看起来像名称问题。
 *
 * `name` 判的是 `isBlank()` 而不是 `isEmpty()`：全是空白的名称与空名称同样是
 * 「没填」，而 `"　"`（全角空格）在前端输入框里看不出来。
 */
export function validateHeader(code: string, name: string, kind: string): void {
  const pattern = kind === 'SCREEN' || kind === 'DASHBOARD'
    ? SCREEN_CODE
    : kind === 'SYMBOL'
      ? SYMBOL_CODE
      : PLAIN_CODE
  if (!pattern.test(code) || RESERVED_CODES.has(code)) {
    throw platformError('validation', '资产标识需使用字母、数字和下划线，且不能使用保留名称')
  }
  if (isBlank(name) || name.length > 80 || hasControlCharacter(name)) {
    throw platformError('validation', '资产名称需要 1 至 80 个有效字符')
  }
}

/**
 * 内容体积（`ScadaAssetStore.validateSize()`）。
 *
 * 4 MiB 是**单项**上限：一张带几十个内嵌 SVG 的图纸会到几 MB，而一个租户的
 * 500 张画面不允许在一次 `GET /state` 里变成 2 GB。
 *
 * 走 `JSON.stringify` 的字节数而不是「字符数」：中文标识符一个字 3 字节，
 * 按字符数判会让「刚好 4 MiB」的中文图纸在库侧超限。
 */
export function validateSize(content: Content): void {
  if (utf8.encode(JSON.stringify(content)).length > ASSET_MAX_BYTES) {
    throw platformError('validation', '单项资产内容不得超过 4 MiB')
  }
}

/**
 * 内置图元的只读判定（`requireWritableSymbolCode`）。
 *
 * 内置图元（不带 `custom_` 前缀的那些）是随迁移种入的只读图库：可以查看、引用、
 * 复制，但不允许原地改写或归档 —— 否则升级迁移的幂等判定就再也对不上了。
 * 用户要改就先「复制为项目图元」，那也是前端那条路径的文案所指。
 */
export function requireWritableSymbolCode(code: string): void {
  if (!code.startsWith(CUSTOM_SYMBOL_PREFIX)) {
    throw platformError('validation', '内置图库图元只读，请复制为项目图元后再修改')
  }
}

/**
 * 接口资产内容的校验（`validateResource("API", content)`）。
 *
 * ## 为什么是「薄封装」而不是第四份实现
 *
 * Kotlin 侧这一支只有三行：`validateApiContent(content) = OnlineOpenApiContent.validate(content)`
 * —— 判据只有**一份实现**。TS 侧同一份判据在仓里有两个落地：
 *
 * | 位置 | 谁用 | 形态 |
 * | --- | --- | --- |
 * | `common/components/online-openapi/frontend/api-content.mjs` | 浏览器保存前 + JVM `OnlineOpenApiContent` 的对照 | Vue 组件包（`peerDependencies: element-plus / vue`） |
 * | `biz/scada/scada-evaluator/assets.mjs` | scada 运行态沙箱（独立分发的 JS 资源，不能 import 别的包） | 零依赖纯 JS |
 *
 * 两份之间有逐条对拍（`online-openapi/test/api-content.test.mjs` 比对「接受/拒绝 +
 * 错误文案」）。后端这里选 `scada-evaluator` 那一份，两条理由：
 *
 * 1. **依赖已经在了**：`asset-guard.ts` 的引用完整性走的就是这个包的
 *    `analyzeAssetGraph()` —— 后端不因为这一条判定多引一个 Vue 组件包；
 * 2. **它就是运行期用的那一份**：接口内容存进去之后由 `scada-host` 的沙箱执行，
 *    保存判定与执行判定共用同一个文件，「存得进去但跑不起来」这一类缺口不存在。
 *
 * 唯一要做的翻译是 `Error → platformError('validation', message)`：那两份实现都
 * 抛裸 `Error`（它们同时给浏览器与沙箱用，不该依赖平台错误类型），而本包的协议层
 * 只认 `platformError` 的 `kind`。**文案原样透传** —— 前端按字符串分支。
 *
 * ## 一处已知的文案差异（已记账）
 *
 * 宿主 multipart / blob 那几句两份实现措辞不同（`scada-evaluator` 写「宿主文件上传
 * 只支持 POST、JSON响应且不能配置data模板」，`online-openapi` 更短）。九条内置默认
 * 接口全都走 `host` 分支但不触发这两句（它们分别是 `requestType: 'multipart'` 与
 * 普通 GET/POST），所以本轮的判定结果与 JVM 逐条相同。
 */
export function validateApiResource(content: Content): void {
  try {
    validateApiContent(content)
  } catch (error) {
    throw platformError('validation', error instanceof Error ? error.message : String(error))
  }
}

// ---------------------------------------------------------------------------
// validateSymbolContent
// ---------------------------------------------------------------------------

/** 部件 / 端口 / 信号 / 模板参数的标识（与图元标识同一套字符集）。 */
const SYMBOL_ID = /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/

/**
 * 内嵌图片的两种允许形态。
 *
 * `IGNORE_CASE` 是 Kotlin 的原样：`data:image/PNG;base64,` 也收。**但**
 * 「是不是 SVG」那一步（下面 `startsWith`）是大小写**敏感**的 —— 于是
 * `data:image/SVG+xml;charset=utf-8,…` 能过这一条，却拿不到 `svgMarkup`、
 * 也就跳过了危险内容扫描。这是 Kotlin 的既有行为，逐字照抄：
 * 「放宽后能让一条原本被拒的 SVG 绕过扫描」这种修法必须两端一起改。
 */
const SYMBOL_IMAGE = /^(data:image\/(png|jpeg);base64,|data:image\/svg\+xml;charset=utf-8,).+/i

/** SVG 里的执行面与外链（`DANGEROUS_SVG`）。 */
const DANGEROUS_SVG = /<\s*(script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|(?:href|src)\s*=\s*["']\s*(https?:|\/\/|javascript:)|url\(\s*["']?\s*(https?:|\/\/)/i

/** 图元调色板的键；只认语义色，不认任意色值（主题换肤时它们各自有映射）。 */
const SYMBOL_PALETTE = new Set(['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm'])

/** 端口介质的形状（`[A-Za-z][A-Za-z0-9_-]{0,63}`）。 */
const SYMBOL_MEDIUM = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

/** 端口方向。 */
const SYMBOL_DIRECTIONS = new Set(['in', 'out', 'both'])

/**
 * 解码 `data:image/svg+xml` 里的百分号编码；解不开给 `null`。
 *
 * 见文件头偏离第 2 条：Kotlin 在这里会 500，这里判成「危险内容」。
 */
function decodeSvgMarkup(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

/** 列表字段：`content[key] as? List<*>`，非列表给 `null`。 */
function listOf(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? value : null
}

/**
 * 项目图元的内容校验（`ScadaAssetValidation.validateSymbolContent`）。
 *
 * 项目图库只保存**声明式部件**：不接受外链、脚本、事件处理器或渲染器参数。
 * 六种渲染配方（`composition` / `template` / `html` / `svg` / `chart` / `component`）
 * 互斥，五个 `validateSymbol*` helper 逐个判「有没有写别人不该写的字段」。
 *
 * 判定次序是语义：形状（分类、尺寸、部件数）先于逐部件细则，逐部件先于配方互斥，
 * 配方互斥先于各配方的字段白名单。反过来会让「一个是部件、一个是配方」的错误
 * 报成部件错误 —— 用户会去改对的地方却改不出结果。
 */
export async function validateSymbolContent(content: Content): Promise<void> {
  if (content.industrialSymbol !== undefined) {
    if (['html', 'template', 'svg', 'chart', 'component', 'composition'].some((key) => present(content[key]))) {
      throw platformError('validation', '三维图元不能同时声明二维渲染配方')
    }
    try {
      validateIndustrialSymbol(content.industrialSymbol)
    } catch (error) {
      throw platformError('validation', `三维图元无效：${String(error)}`)
    }
  }
  // 复合图元（把别的图元摆成一个小场景）允许到 8192：它的局部场景本身可以有那么大。
  const maximumSize = present(content.composition) ? 8192 : 1024
  const category = textOf(content.category)
  const width = doubleOf(content.width)
  const height = doubleOf(content.height)
  const parts = listOf(content.parts)
  const ports = listOf(content.ports)
  const signals = listOf(content.signals)
  if (
    category === null || isBlank(category) || category.length > 40
    || !inRange(width, 16, maximumSize)
    || !inRange(height, 16, maximumSize)
    || parts === null || parts.length === 0 || parts.length > 128
    || ports === null || ports.length > 32
    || signals === null || signals.length > 32
  ) {
    throw platformError('validation', '项目图元的分类、尺寸或部件数量无效')
  }

  const partIds = new Set<string>()
  for (const partValue of parts) {
    if (!isRecord(partValue)) {
      throw platformError('validation', '项目图元部件无效')
    }
    const id = textOf(partValue.id)
    if (id === null || !SYMBOL_ID.test(id) || partIds.has(id)) {
      throw platformError('validation', '项目图元部件标识无效或重复')
    }
    partIds.add(id)
    const image = partValue.image
    const text = partValue.text
    if (present(image)) {
      const source = textOf(image)
      // 只对**小写开头**的内嵌 SVG 解出正文做危险扫描（Kotlin 同一条，见 SYMBOL_IMAGE 注释）。
      const svgMarkup = source !== null && source.startsWith('data:image/svg+xml;charset=utf-8,')
        ? decodeSvgMarkup(source.slice(source.indexOf(',') + 1))
        : null
      const unsafeSvg = source !== null && source.startsWith('data:image/svg+xml;charset=utf-8,')
        && (svgMarkup === null || DANGEROUS_SVG.test(svgMarkup))
      if (
        source === null || source.length > 2 * 1024 * 1024 || !SYMBOL_IMAGE.test(source)
        || unsafeSvg
        || !numberIn(partValue.x, 0, 1024) || !numberIn(partValue.y, 0, 1024)
        || !numberIn(partValue.width, 0.000001, 1024) || !numberIn(partValue.height, 0.000001, 1024)
      ) {
        throw platformError('validation', '图片部件只接受内嵌 PNG、JPEG 或 SVG')
      }
    } else if (present(text)) {
      if (
        typeof text !== 'string' || text.length > 200
        || !numberIn(partValue.x, -1024, 1024) || !numberIn(partValue.y, -1024, 1024)
        || !numberIn(partValue.fontSize, 1, 256)
        || !SYMBOL_PALETTE.has(textOf(partValue.fill) ?? '')
      ) {
        throw platformError('validation', '项目图元文本部件无效')
      }
    } else {
      const path = textOf(partValue.d)
      if (
        path === null || isBlank(path)
        || !SYMBOL_PALETTE.has(textOf(partValue.fill) ?? '')
        || !SYMBOL_PALETTE.has(textOf(partValue.stroke) ?? '')
        || !numberIn(partValue.strokeWidth, 0, 32)
      ) {
        throw platformError('validation', '项目图元路径部件无效')
      }
    }
  }

  const portIds = new Set<string>()
  for (const portValue of ports) {
    if (!isRecord(portValue)) {
      throw platformError('validation', '项目图元端口无效')
    }
    const id = textOf(portValue.id)
    if (
      id === null || !SYMBOL_ID.test(id) || portIds.has(id)
      || !numberIn(portValue.x, 0, width!)
      || !numberIn(portValue.y, 0, height!)
    ) {
      throw platformError('validation', '项目图元端口无效或重复')
    }
    portIds.add(id)
    const medium = portValue.medium
    const direction = portValue.direction
    const mechanical = portValue.mechanical
    if (
      (hasKey(portValue, 'medium') && (typeof medium !== 'string' || !SYMBOL_MEDIUM.test(medium)))
      || (hasKey(portValue, 'direction') && !(typeof direction === 'string' && SYMBOL_DIRECTIONS.has(direction)))
      || (hasKey(portValue, 'mechanical') && typeof mechanical !== 'boolean')
      || (mechanical === true && (hasKey(portValue, 'medium') || hasKey(portValue, 'direction')))
    ) {
      throw platformError('validation', '项目图元端口介质、方向或机械标记无效')
    }
  }

  const signalCodes = new Set<string>()
  for (const signal of signals) {
    if (typeof signal !== 'string' || !SYMBOL_ID.test(signal) || signalCodes.has(signal)) {
      throw platformError('validation', '项目图元信号无效或重复')
    }
    signalCodes.add(signal)
  }

  if (present(content.composition) && ['template', 'html', 'svg', 'chart', 'component'].some((key) => present(content[key]))) {
    throw platformError('validation', '复合图元与其他渲染器互斥')
  }

  // 复合图元那一支要往下走 `validateDrawingReferences`（它本身是异步的：局部场景里
  // 可能又内嵌了带 `symbolSnapshot` 的节点）。这里不 `await` 会让拒绝漏成
  // unhandled rejection —— 报错次序还会反过来（`used != catalog.keys` 先于引用查表）。
  await validateCompositionContent(content.composition, ports)
  validateSymbolTemplate(content.template)
  validateSymbolHtml(content.html, content.template)
  validateSymbolSvg(content.svg, content.template, content.html)
  validateSymbolChart(content.chart, content.template, content.html, content.svg)
  validateSymbolComponent(content.component, content.template, content.html, content.svg, content.chart)
}

/** 组件键的形状（`SYMBOL_COMPONENT_KEY`）。 */
const SYMBOL_COMPONENT_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

/**
 * 组件图元：只保存「宿主注册的组件键」，不保存任何源码。
 *
 * 组件实现属于应用而不是资产，因此这里只校验键的形状与互斥关系；
 * 找不到该组件的宿主会回退到 `parts`，不会因为缺组件而白屏。
 */
function validateSymbolComponent(
  value: unknown,
  template: unknown,
  html: unknown,
  svg: unknown,
  chart: unknown,
): void {
  if (!present(value)) {
    return
  }
  if (present(template) || present(html) || present(svg) || present(chart)) {
    throw platformError('validation', '组件图元不能再写模板、HTML、SVG 或图表：外观由宿主组件决定')
  }
  if (!isRecord(value)) {
    throw platformError('validation', '图元组件声明无效')
  }
  if (Object.keys(value).some((key) => key !== 'key')) {
    throw platformError('validation', '图元组件声明包含未支持字段')
  }
  const key = textOf(value.key)
  if (key === null || !SYMBOL_COMPONENT_KEY.test(key)) {
    throw platformError('validation', '图元组件键无效：应为字母开头的标识符')
  }
}

/** 模板与 HTML 参数的三种类型。 */
const SYMBOL_TEMPLATE_TYPES = new Set(['number', 'string', 'boolean'])

/**
 * 模板参数默认值与声明类型的一致性。
 *
 * 三支的判据与 Kotlin 逐字：`number` 要有限（`NaN`/`Infinity` 都拒）、
 * `boolean` 要布尔、其余按文本且 2000 字符以内。**不**做隐式转换 ——
 * `"1"` 在 `number` 参数上就是不一致，那正是保存前要拦住的东西。
 */
function requireParameterValue(type: string, value: unknown, message: string): void {
  const valid = type === 'number'
    ? (doubleOf(value) !== null && Number.isFinite(doubleOf(value)))
    : type === 'boolean'
      ? typeof value === 'boolean'
      : typeof value === 'string' && value.length <= 2000
  if (!valid) {
    throw platformError('validation', message)
  }
}

/**
 * 一组参数声明（`{name,type,value}[]`）：模板与 HTML 共用同一套形状。
 *
 * 差异只有三条文案（`项目图元模板…` / `项目图元 HTML…`），所以把「判据」与
 * 「前缀」分开传：判据写两遍会让「模板收 32 个参数、HTML 收 64 个」这种漂移
 * 在某次改动里静默发生。
 */
function requireSymbolParameters(value: unknown, label: string): void {
  const parameters = present(value) ? value : []
  if (!Array.isArray(parameters)) {
    throw platformError('validation', `${label}参数无效`)
  }
  if (parameters.length > 32) {
    throw platformError('validation', `${label}最多支持 32 个参数`)
  }
  const names = new Set<string>()
  for (const parameterValue of parameters) {
    if (!isRecord(parameterValue)) {
      throw platformError('validation', `${label}参数无效`)
    }
    if (Object.keys(parameterValue).some((key) => key !== 'name' && key !== 'type' && key !== 'value')) {
      throw platformError('validation', `${label}参数包含未支持字段`)
    }
    const name = textOf(parameterValue.name)
    if (name === null || !SYMBOL_ID.test(name) || names.has(name)) {
      throw platformError('validation', `${label}参数名无效或重复`)
    }
    names.add(name)
    const type = textOf(parameterValue.type)
    if (type === null || !SYMBOL_TEMPLATE_TYPES.has(type)) {
      throw platformError('validation', `${label}参数类型无效`)
    }
    requireParameterValue(type, parameterValue.value, `${label}参数默认值与类型不一致`)
  }
}

/**
 * 模板图元：模板源码 + 参数默认值。
 *
 * 语法求值仍由画布内核负责，这里只校验形状 —— 前后端各写一份语法规则就会漂移，
 * 而漂移的方向是「后端收下前端画不出来的模板」。
 */
function validateSymbolTemplate(value: unknown): void {
  if (!present(value)) {
    return
  }
  if (!isRecord(value)) {
    throw platformError('validation', '项目图元模板无效')
  }
  if (Object.keys(value).some((key) => key !== 'source' && key !== 'parameters')) {
    throw platformError('validation', '项目图元模板包含未支持字段')
  }
  const source = textOf(value.source)
  if (source === null || isBlank(source)) {
    throw platformError('validation', '项目图元模板源码无效')
  }
  requireSymbolParameters(value.parameters, '项目图元模板')
}

/** HTML 里的一个起始标签名（`HTML_SYMBOL_TAG`）。 */
const HTML_SYMBOL_TAG = /<\s*([A-Za-z][\w:-]*)/g
const HTML_DOCTYPE = /<!doctype[^>]*>/gi
const HTML_DOCUMENT_TAG = /<\s*\/?\s*html\b[^>]*>/gi
const HTML_HEAD_BLOCK = /<head\b[^>]*>([\s\S]*?)<\/\s*head\s*>/i
const HTML_BODY_BLOCK = /<body\b[^>]*>([\s\S]*?)<\/\s*body\s*>/i
const HTML_STYLE_BLOCK = /<style\b[^>]*>[\s\S]*?<\/\s*style\s*>/gi
/**
 * 内联脚本由前端隔离 iframe 执行；其余执行容器、外链与媒体元素仍不支持。
 *
 * 第 1 组是 `<script …>` 的属性串（用来判 `src=`），第 2 组是正文。
 */
const HTML_INLINE_SCRIPT_BLOCK = /<script\b([^>]*)>([\s\S]*?)<\/\s*script\s*>/gi
const HTML_SCRIPT_SRC = /\bsrc\s*=/i
/** 不允许出现的标签（执行容器、外链、媒体、以及会替换掉整个槽位的 `slot`）。 */
const HTML_SYMBOL_FORBIDDEN = new Set([
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'link', 'meta', 'base',
  'audio', 'video', 'source', 'track', 'slot', 'dialog',
])
const HTML_SYMBOL_EXTERNAL_URL = /url\(\s*["']?\s*(?:https?:)?\/\/|@import/i
/**
 * 事件处理器与内联文档是真正的执行面（前端清洗会静默丢弃，这里显式报错，
 * 避免「写了却没用」）。
 */
const HTML_SYMBOL_EVENT_ATTRIBUTE = /\son[a-z]+\s*=/i
const HTML_SYMBOL_INLINE_DOCUMENT = /<\s*[A-Za-z][\w:-]*\b[^>]*\bsrcdoc\s*=/i
const HTML_SYMBOL_SCRIPT_URL = /(?:href|src|xlink:href|action|formaction|poster)\s*=\s*["'][^"']*(?:javascript|vbscript)\s*:/i
/** 取值脚本的一行：`变量名 = 表达式`（可带 `let`/`const`/`var`）。 */
const HTML_SYMBOL_SCRIPT_LINE = /^\s*(?:(?:let|const|var)\s+)?[A-Za-z_$][A-Za-z0-9_$]*\s*=\s*.+$/

/**
 * 整段网页 → 图元片段：保留 `head` 的 `<style>` 与 `body` 内容，丢掉
 * doctype / html / head 外壳。
 *
 * 图元只是画面里的一个固定盒子，页面级 `title`、`meta` 与 `body` 标签本身没有意义。
 * 前端 `canvas-kernel/template/html-symbol.mjs` 的 `htmlSymbolFragment` 是同一条规则
 * （那边多一个 `size` 参数用于缩放，因此**不能**直接复用 —— 判据相同、签名不同）。
 */
export function htmlSymbolFragment(source: string): string {
  const head = HTML_HEAD_BLOCK.exec(source)
  const styles = head === null || head[1] === undefined
    ? ''
    : (head[1].match(HTML_STYLE_BLOCK) ?? []).join('\n')
  const body = HTML_BODY_BLOCK.exec(source)
  if (body !== null) {
    return `${styles}\n${body[1] ?? ''}`.trim()
  }
  // `removeRange(head.range)`：只删 head 那一块，前后的内容原样留着。
  const rest = head === null || head.index === undefined
    ? source
    : source.slice(0, head.index) + source.slice(head.index + head[0].length)
  return `${styles}\n${rest.replace(HTML_DOCTYPE, '').replace(HTML_DOCUMENT_TAG, '')}`.trim()
}

/**
 * HTML 图元：源码 + 参数默认值，与 `template` 二选一。
 *
 * 六条硬边界的次序照抄（外链脚本 → 外部样式/资源 → 禁止标签 → 事件属性 →
 * `srcdoc` → `javascript:`）：每一条指向一种不同的修法，合成就只能给一句
 * 「HTML 不合法」。
 */
function validateSymbolHtml(value: unknown, template: unknown): void {
  if (!present(value)) {
    return
  }
  if (present(template)) {
    throw platformError('validation', '项目图元的模板与 HTML 只能二选一')
  }
  if (!isRecord(value)) {
    throw platformError('validation', '项目图元 HTML 无效')
  }
  if (Object.keys(value).some((key) => !['source', 'parameters', 'script', 'vueSource', 'sourcePackage'].includes(key))) {
    throw platformError('validation', '项目图元 HTML 包含未支持字段')
  }
  if (present(value.vueSource) && typeof value.vueSource !== 'string') {
    throw platformError('validation', 'Vue 源码无效')
  }
  if (hasKey(value, 'sourcePackage')) {
    validateSymbolSourcePackage(value.sourcePackage)
  }
  const source = textOf(value.source)
  if (source === null || isBlank(source)) {
    throw platformError('validation', '项目图元 HTML 源码无效')
  }
  // 作者常直接粘整段网页：只保留 head 里的样式与 body 内容，与前端
  // htmlSymbolFragment 保持同一条「文档 → 图元片段」规则。
  // 脚本正文不参与标签/属性正则检查，避免误伤 JS 字符串和比较表达式。
  const withoutScripts = source.replace(HTML_INLINE_SCRIPT_BLOCK, (_match, attributes: string) => {
    if (HTML_SCRIPT_SRC.test(attributes)) {
      throw platformError('validation', '项目图元 HTML 不能引用外链脚本')
    }
    return ''
  })
  const fragment = htmlSymbolFragment(withoutScripts)
  if (HTML_SYMBOL_EXTERNAL_URL.test(fragment)) {
    throw platformError('validation', '项目图元 HTML 不能引用外部样式或资源')
  }
  // 逐个起始标签判白名单；`matchAll` 要新构造一个正则（`lastIndex` 会跨调用残留）。
  for (const match of fragment.matchAll(new RegExp(HTML_SYMBOL_TAG.source, 'g'))) {
    const tag = (match[1] ?? '').toLowerCase()
    if (HTML_SYMBOL_FORBIDDEN.has(tag)) {
      throw platformError('validation', `项目图元 HTML 不允许 <${tag}>：不支持嵌套执行容器、外链或媒体元素`)
    }
  }
  if (HTML_SYMBOL_EVENT_ATTRIBUTE.test(fragment)) {
    throw platformError('validation', '项目图元 HTML 不能用事件属性（onclick 之类）：交互请用图元实例的「事件绑定」')
  }
  if (HTML_SYMBOL_INLINE_DOCUMENT.test(fragment)) {
    throw platformError('validation', '项目图元 HTML 不能用 srcdoc 内联文档')
  }
  if (HTML_SYMBOL_SCRIPT_URL.test(fragment)) {
    throw platformError('validation', '项目图元 HTML 不能使用 javascript: 链接')
  }
  requireSymbolParameters(value.parameters, '项目图元 HTML')
  const script = value.script
  if (present(script)) {
    if (typeof script !== 'string') {
      throw platformError('validation', '项目图元取值脚本无效')
    }
    const lines = script.split('\n')
    lines.forEach((raw, index) => {
      const line = raw.trim()
      if (line.length > 0 && !line.startsWith('//') && !HTML_SYMBOL_SCRIPT_LINE.test(line)) {
        throw platformError('validation', `项目图元取值脚本第 ${index + 1} 行只支持「变量名 = 表达式」`)
      }
    })
  }
}

/**
 * 标准 SVG 图元：只保存「AI / 设计工具产出的原始 SVG」。
 *
 * 解析与取色映射在画布内核 `template/svg-symbol.mjs`，落库后的绘制仍走 `parts`；
 * 这里只校验形状与「不能含可执行内容/外链」的硬边界，不复制一份 XML 解析器。
 */
function validateSymbolSvg(value: unknown, template: unknown, html: unknown): void {
  if (!present(value)) {
    return
  }
  if (present(template) || present(html)) {
    throw platformError('validation', '项目图元的模板、HTML 与 SVG 只能三选一')
  }
  if (!isRecord(value)) {
    throw platformError('validation', '项目图元 SVG 无效')
  }
  if (Object.keys(value).some((key) => key !== 'source')) {
    throw platformError('validation', '项目图元 SVG 包含未支持字段')
  }
  const source = textOf(value.source)
  if (source === null || isBlank(source)) {
    throw platformError('validation', '项目图元 SVG 源码无效')
  }
  if (DANGEROUS_SVG.test(source)) {
    throw platformError('validation', '项目图元 SVG 不能包含脚本、事件或外链资源')
  }
}

/** 图表类型与字段白名单（`CHART_KINDS` / `CHART_FIELDS`）。 */
const CHART_KINDS = new Set(['LINE', 'BAR', 'PIE', 'GAUGE', 'RADAR'])
const CHART_FIELDS = new Set(['kind', 'label', 'unit', 'decimals', 'min', 'max', 'data', 'series'])

/**
 * 图表图元：只保存「类型 + 展示参数 + 示例数据」。
 *
 * 绘制几何在画布内核 `template/chart-symbol.mjs`，运行时按接口数据重新生成 `parts`。
 * 所以这里**没有**任何几何判据 —— 有的话就是第二份实现，而两份迟早不一致。
 */
function validateSymbolChart(value: unknown, template: unknown, html: unknown, svg: unknown): void {
  if (!present(value)) {
    return
  }
  if (present(template) || present(html) || present(svg)) {
    throw platformError('validation', '图元的模板、HTML、SVG 与图表只能四选一')
  }
  if (!isRecord(value)) {
    throw platformError('validation', '图表图元无效')
  }
  if (Object.keys(value).some((key) => !CHART_FIELDS.has(key))) {
    throw platformError('validation', '图表图元包含未支持字段')
  }
  const kind = textOf(value.kind)
  if (kind === null || !CHART_KINDS.has(kind)) {
    throw platformError('validation', '图表类型只支持 LINE、BAR、PIE、GAUGE、RADAR')
  }
  for (const key of ['label', 'unit']) {
    const text = value[key]
    if (!present(text)) {
      continue
    }
    if (typeof text !== 'string' || text.length > 80) {
      throw platformError('validation', '图表文本字段无效')
    }
  }
  // 缺键或 `null` 都兜 1（Kotlin `?: 1`）；给了别的类型就是错。
  const decimals = present(value.decimals) ? value.decimals : 1
  const decimalsNumber = doubleOf(decimals)
  if (
    decimalsNumber === null || !Number.isFinite(decimalsNumber)
    || decimalsNumber % 1 !== 0 || trunc(decimalsNumber) < 0 || trunc(decimalsNumber) > 6
  ) {
    throw platformError('validation', '图表小数位应为 0 至 6 的整数')
  }
  for (const key of ['min', 'max']) {
    const number = value[key]
    if (!present(number)) {
      continue
    }
    const parsed = doubleOf(number)
    if (parsed === null || !Number.isFinite(parsed)) {
      throw platformError('validation', '图表量程应为有限数值')
    }
  }
  const data = listOf(value.data)
  if (data !== null && data.length > 240) {
    throw platformError('validation', '图表示例数据不超过 240 项')
  }
  const series = listOf(value.series)
  if (series !== null && series.length > 6) {
    throw platformError('validation', '图表最多 6 个序列')
  }
}

/** Kotlin `Double.toInt()`：向零取整，越界饱和（`|| 0` 只为满足 TS 的非空断言）。 */
function trunc(value: number): number {
  return Math.trunc(value) || 0
}

// ---------------------------------------------------------------------------
// 复合图元（ScadaCompositionValidation.kt）
// ---------------------------------------------------------------------------

/** 复合图元里对象 / 依赖的标识。 */
const COMPOSITION_ID = /^[A-Za-z_][A-Za-z0-9_-]{0,79}$/

/**
 * 复合图元的局部场景**不支持**的运行行为。
 *
 * 这一串是「复合图元只是一个可复用的静态子图」的边界：绑定、事件、动画、输入输出
 * 都属于**实例**，写进定义里会让「同一图元的两个实例互相影响」。所以这里不是
 * 「暂时没实现」而是「显式移除」，文案也这么写。
 */
const UNSUPPORTED_COMPOSITION_BEHAVIOR = new Set([
  'binding', 'eventBindings', 'visibleWhen', 'animations', 'animationOrigin', 'input', 'output', 'appearanceRules',
  'dataSources', 'fbd', 'sfc', 'runtimeState', 'initialState', 'events', 'stateBindings',
])

/**
 * 图元快照校验（`validateSymbolSnapshot`）。
 *
 * 三件事，缺一条都会让一次保存把库写坏：
 *
 * 1. **体积**：快照是内联进画面的**整份定义**，4 MiB 是单张图纸能接受的极限；
 * 2. **沿当前路径查包含环**：`A` 的依赖里有 `B`、`B` 的依赖里又有 `A` 时，
 *    前端展开会无限递归。判据是「路径」而不是「见过的 code 集合」——
 *    同一图元在两条分支里各出现一次是合法复用，只有**回边**才是环；
 * 3. **依赖必须与节点引用完全一致**：多声明一个依赖会让发布包带上没人用的定义，
 *    少声明一个会让画面缺图元。
 *
 * `verify` 是「这一份子快照必须能对回库里某个真实版本」的钩子（见
 * `ScadaAssetStore.verifySnapshotVersion`，TS 侧是 `ScadaAssetService` 的私有方法）。
 * 根图元不校验自己（它正要被写入）。
 *
 * ## 为什么是 `async`
 *
 * Kotlin 的 `verify` 是同步回调（JDBC 一次 `SELECT` 就在栈上完成），而这里它要
 * 回表核版本 —— 那是 `await`。三种处置里只有「遍历本身异步」保得住次序：
 *
 * | 处置 | 后果 |
 * | --- | --- |
 * | 先收集待核快照、遍历完再统一核 | **错**：一份既有坏版本、内部又有环的快照，Kotlin 报「版本」，这里报「环」——同一个输入的报错文案变了 |
 * | `verify` 只收同步判据、版本另走一道 | **错**：等于把「子快照必须对回真实版本」从遍历里摘掉，深度优先的短路次序全变 |
 * | 遍历异步、逐个 `await` | 与 Kotlin 同序：`validateSymbolContent(definition)` → `verify(definition)` → 下钻 |
 *
 * 遍历是顺序 DFS，不是并行：`verify` 之间有「谁先报错」的语义，`Promise.all`
 * 会让报错变成竞态。
 */
export async function validateSymbolSnapshot(
  value: Content,
  verify?: (snapshot: Content) => void | Promise<void>,
): Promise<void> {
  if (utf8.encode(JSON.stringify(value)).length > SYMBOL_SNAPSHOT_MAX_BYTES) {
    throw platformError('validation', '图元快照超过 4 MiB')
  }
  let expanded = 0
  const visit = async (
    definition: Content,
    path: readonly string[],
    depth: number,
    dependency: boolean,
  ): Promise<void> => {
    const code = textOf(definition.code)
    if (code === null) {
      throw platformError('validation', '图元快照缺少 code')
    }
    if (!COMPOSITION_ID.test(code) || path.includes(code)) {
      throw platformError('validation', `图元包含环或标识无效：${[...path, code].join(' → ')}`)
    }
    if (depth > 8) {
      throw platformError('validation', `复合图元嵌套深度超过 8：${[...path, code].join(' → ')}`)
    }
    await validateSymbolContent(definition)
    if (dependency) {
      await verify?.(definition)
    }
    if (!present(definition.composition)) {
      return
    }
    const composition = asRecord(definition.composition, 'composition')
    const scene = asRecord(composition.scene, 'composition.scene')
    if (
      doubleOf(definition.width) !== doubleOf(scene.width)
      || doubleOf(definition.height) !== doubleOf(scene.height)
    ) {
      throw platformError('validation', '复合图元尺寸必须等于局部场景尺寸')
    }
    // `composition.definitions` 在这里一定是列表：`validateSymbolContent` 已经过
    // `validateCompositionContent`，那里判过「缺少依赖列表」。
    const definitions = (listOf(composition.definitions) ?? []).map(
      (item) => asRecord(item, 'definitions'),
    )
    const catalog = new Map<string, Content>()
    for (const definitionValue of definitions) {
      const code2 = textOf(definitionValue.code)
      if (code2 === null || catalog.has(code2)) {
        throw platformError('validation', '复合图元依赖 code 重复或缺失')
      }
      catalog.set(code2, definitionValue)
    }
    const nodes = listOf(scene.nodes) ?? []
    const shapes = listOf(scene.shapes) ?? []
    expanded += nodes.length + shapes.length
    if (expanded > 500) {
      throw platformError('validation', '复合图元展开对象超过 500')
    }
    const used = new Set(nodes.map((node) => asRecord(node, 'node').symbol))
    if (!sameMembers(used, new Set(catalog.keys()))) {
      throw platformError('validation', '复合图元依赖必须与节点引用完全一致')
    }
    // 每个实例递归，不能因同 code 已见过而漏算重复分支的对象数量。
    for (const nodeValue of nodes) {
      const node = asRecord(nodeValue, 'node')
      const symbol = textOf(node.symbol) ?? ''
      const child = catalog.get(symbol)
      if (child === undefined) {
        throw platformError('validation', '复合图元引用未知图元')
      }
      await visit(
        child,
        [...path, code],
        depth + (present(child.composition) ? 1 : 0),
        true,
      )
    }
  }
  await visit(value, [], present(value.composition) ? 1 : 0, true)
}

/**
 * 快照的结构规范化（`normalizedSnapshot`）。
 *
 * 三处「前端规范化时补的默认值」在两边可能不一致：老快照里 `html.parameters`
 * 缺键、新快照里是 `[]`。直接比会把同一份定义判成两份。
 *
 * | 位置 | 补什么 |
 * | --- | --- |
 * | `html` / `template` 缺 `parameters` | `[]` |
 * | `chart` 缺 `decimals` | `1` |
 * | `html.script` 是**全空白**字符串 | 删掉这个键 |
 *
 * 只补最外层（不递归进 `composition.definitions`）：Kotlin 只处理这三个键，
 * 而依赖们各自有自己的版本核验，不需要在这里规范化。
 *
 * `html.script` 那条用 `isBlank()` 而不是 `isEmpty()` —— 与 Kotlin 同口径，
 * 一个只有换行的 script 等价于没有 script。
 */
export function normalizedSnapshot(value: Content): Content {
  const normalized: Content = { ...value }
  for (const field of ['html', 'template'] as const) {
    const renderer = value[field]
    if (!isRecord(renderer) || hasKey(renderer, 'parameters')) {
      continue
    }
    normalized[field] = { ...renderer, parameters: [] }
  }
  const chart = value.chart
  if (isRecord(chart) && !hasKey(chart, 'decimals')) {
    normalized.chart = { ...chart, decimals: 1 }
  }
  const html = normalized.html
  if (isRecord(html) && typeof html.script === 'string' && isBlank(html.script)) {
    const { script: _drop, ...rest } = html
    normalized.html = rest
  }
  return normalized
}

/**
 * 复合结构：先检查局部几何，再复用普通画面的装饰、事件与绑定校验。
 *
 * `publicPorts` 是图元自己的端口列表 —— 复合图元的公开端口只是内部端口的
 * **显式别名**，所以每个映射都要与内部端口的位置、介质、方向逐项相等。
 * 这条判定挡的是「公开端口画在别的地方」：前端按公开端口画接线点，
 * 位置不一致会让连线悬在图形外面。
 */
export async function validateCompositionContent(
  value: unknown,
  publicPorts: readonly unknown[],
): Promise<void> {
  if (!present(value)) {
    return
  }
  const composition = asRecord(value, 'composition')
  const keys = new Set(Object.keys(composition))
  if (
    !['version', 'scene', 'definitions'].every((key) => keys.has(key))
    || [...keys].some((key) => !['version', 'scene', 'definitions', 'portMappings'].includes(key))
    || composition.version !== 1
  ) {
    throw platformError('validation', '复合图元必须使用版本 1 的 scene 和 definitions')
  }
  const definitions = listOf(composition.definitions)
  if (definitions === null) {
    throw platformError('validation', '复合图元缺少依赖列表')
  }
  if (definitions.length > 500) {
    throw platformError('validation', '复合图元每层依赖超过 500')
  }
  const scene = asRecord(composition.scene, 'composition.scene')
  requireCompositionFields(scene, ['version', 'width', 'height', 'nodes', 'shapes', 'connections'], 'scene')
  if (scene.version !== 1 || !numberIn(scene.width, 320, 8192) || !numberIn(scene.height, 240, 8192)) {
    throw platformError('validation', '复合图元局部场景版本或尺寸无效')
  }
  rejectCompositionBehavior(scene, 'scene')
  if (hasKey(scene, 'state')) {
    throw platformError('validation', '复合图元暂不支持私有运行状态')
  }
  const nodes = listOf(scene.nodes)
  if (nodes === null) {
    throw platformError('validation', '复合图元缺少节点列表')
  }
  let shapes: readonly unknown[] = []
  if (hasKey(scene, 'shapes')) {
    const list = listOf(scene.shapes)
    if (list === null) {
      throw platformError('validation', '形状应为列表')
    }
    shapes = list
  }
  const lines = listOf(scene.connections)
  if (lines === null) {
    throw platformError('validation', '复合图元缺少连线列表')
  }
  if (nodes.length + shapes.length > 500 || lines.length > 1000) {
    throw platformError('validation', '复合图元每层对象或连线过多')
  }
  const ids = new Set<string>()
  const objects = [...nodes, ...shapes].map((item) => asRecord(item, 'scene.object'))
  for (const item of objects) {
    const id = textOf(item.id)
    if (id === null || !COMPOSITION_ID.test(id) || ids.has(id)) {
      throw platformError('validation', '复合图元对象标识无效或重复')
    }
    ids.add(id)
    if (
      !numberIn(item.x, -8192, 8192) || !numberIn(item.y, -8192, 8192)
      || !numberIn(item.scale, 0.25, 8) || !numberIn(item.rotation, -360, 360)
    ) {
      throw platformError('validation', '复合图元对象几何无效')
    }
    if (hasKey(item, 'symbolSnapshot')) {
      throw platformError('validation', '复合图元局部节点不能内嵌 symbolSnapshot')
    }
    rejectCompositionBehavior(item, `scene.object.${id}`)
  }
  for (const nodeValue of nodes) {
    const node = asRecord(nodeValue, 'node')
    const symbol = textOf(node.symbol) ?? ''
    if (symbol.startsWith('fbd-') || (isRecord(node.config) && hasKey(node.config, 'fbd'))) {
      throw platformError('validation', `复合图元暂不支持控制逻辑节点：${String(node.id)}`)
    }
    requireCompositionFields(
      node,
      ['id', 'symbol', 'x', 'y', 'scale', 'rotation', 'label', 'state', 'config', 'decoration', 'hidden'],
      'node',
    )
    const label = node.label
    const state = textOf(node.state) ?? ''
    if (
      typeof label !== 'string' || label.length > 100
      || !['idle', 'running', 'alarm', 'offline'].includes(state)
    ) {
      throw platformError('validation', '复合图元节点标签或状态无效')
    }
  }
  for (const shapeValue of shapes) {
    validateCompositionShape(asRecord(shapeValue, 'shape'))
  }
  const catalog = new Map<string, Content>()
  for (const definitionValue of definitions.map((item) => asRecord(item, 'definitions'))) {
    const code = textOf(definitionValue.code)
    if (code !== null) {
      catalog.set(code, definitionValue)
    }
  }
  validateCompositionPortMappings(composition, nodes, catalog, publicPorts)
  for (const lineValue of lines) {
    const line = asRecord(lineValue, 'connection')
    const id = textOf(line.id)
    if (id === null || !COMPOSITION_ID.test(id) || ids.has(id)) {
      throw platformError('validation', '复合图元连线标识无效或重复')
    }
    ids.add(id)
    requireCompositionFields(line, ['id', 'from', 'to'], 'connection')
    if (hasKey(line, 'kind')) {
      throw platformError('validation', '复合图元暂不支持数据流连线')
    }
    const endpoints = [asRecord(line.from, 'connection.from'), asRecord(line.to, 'connection.to')]
    if (endpoints[0]!.node === endpoints[1]!.node) {
      throw platformError('validation', '复合图元不允许自连线')
    }
    for (const endpoint of endpoints) {
      requireCompositionFields(endpoint, ['node', 'port'], 'connection.endpoint')
      const node = objects.find((item) => item.id === endpoint.node)
      if (node === undefined) {
        throw platformError('validation', '复合图元连线引用外部对象')
      }
      const ports = listOf(catalog.get(textOf(node.symbol) ?? '')?.ports) ?? []
      if (!ports.some((port) => isRecord(port) && port.id === endpoint.port)) {
        throw platformError('validation', '复合图元连线端口不存在')
      }
    }
  }
  // 局部场景最后过一遍**画面**的引用校验：装饰、事件、绑定这些规则只有一份实现，
  // 复合图元里不能有第二份。这里把依赖定义当成「资产」交给它查表。
  const assets: ScadaAssetLike[] = [...catalog.values()].map((definition) => ({
    id: 'snapshot',
    code: textOf(definition.code) ?? '',
    name: 'snapshot',
    kind: 'SYMBOL',
    revision: '1',
    content: definition,
  }))
  await validateDrawingReferences({ scadaDrawing: scene }, assets)
}

/** 引用校验只需要这六个字段（与 `ScadaAssetView` 同形）。 */
interface ScadaAssetLike {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: string
  readonly revision: string
  readonly content: Content
}

/**
 * 公开端口映射（`validateCompositionPortMappings`）。
 *
 * 每个映射是 `{id,node,port}`：把「内部某节点上的某个端口」暴露成图元自己的
 * 第 `id` 号端口。判定分四步 —— 形状与去重、内部节点存在、内部端口存在、
 * 锚点与连接语义**等于**内部端口的旋转缩放结果。
 *
 * 最后一步用的是与前端 `portPosition()` 同一份公式，所以这里**不能**近似：
 * 差 1e-6 以上的位置会让前端画出的接线点与后端认为的位置不同。
 */
function validateCompositionPortMappings(
  composition: Content,
  nodes: readonly unknown[],
  catalog: ReadonlyMap<string, Content>,
  publicPorts: readonly unknown[],
): void {
  let mappings: readonly unknown[] = []
  if (hasKey(composition, 'portMappings')) {
    const list = listOf(composition.portMappings)
    if (list === null) {
      throw platformError('validation', '公开端口映射应为列表')
    }
    mappings = list
  }
  if (mappings.length > 32 || mappings.length !== publicPorts.length) {
    throw platformError('validation', '公开端口必须与映射一致，且最多 32 个')
  }
  const ids = new Set<string>()
  const targets = new Set<string>()
  for (const [index, value] of mappings.entries()) {
    const mapping = asRecord(value, `portMappings/${index}`)
    const id = textOf(mapping.id)
    const nodeId = textOf(mapping.node)
    const portId = textOf(mapping.port)
    if (id === null) {
      throw platformError('validation', '公开端口缺少标识')
    }
    if (nodeId === null) {
      throw platformError('validation', '公开端口缺少内部节点')
    }
    if (portId === null) {
      throw platformError('validation', '公开端口缺少内部端口')
    }
    const mappingKeys = new Set(Object.keys(mapping))
    if (
      mappingKeys.size !== 3 || !['id', 'node', 'port'].every((key) => mappingKeys.has(key))
      || ![id, nodeId, portId].every((item) => COMPOSITION_ID.test(item))
      || ids.has(id) || targets.has(`${nodeId}\u0000${portId}`)
    ) {
      throw platformError('validation', `portMappings/${index}：公开端口标识或目标重复或无效`)
    }
    ids.add(id)
    targets.add(`${nodeId}\u0000${portId}`)
    const node = nodes
      .map((item) => asRecord(item, 'node'))
      .find((item) => item.id === nodeId)
    if (node === undefined) {
      throw platformError('validation', `portMappings/${index}：内部节点不存在`)
    }
    const ports = listOf(catalog.get(textOf(node.symbol) ?? '')?.ports) ?? []
    const target = ports
      .map((item) => asRecord(item, 'port'))
      .find((item) => item.id === portId)
    if (target === undefined) {
      throw platformError('validation', `portMappings/${index}：内部端口不存在`)
    }
    const actual = publicPorts
      .map((item) => asRecord(item, 'port'))
      .find((item) => item.id === id)
    if (actual === undefined) {
      throw platformError('validation', `portMappings/${index}：公开端口不存在`)
    }
    if (!numberIn(target.x, 0, 8192) || !numberIn(target.y, 0, 8192)) {
      throw platformError('validation', `portMappings/${index}：内部端口坐标无效`)
    }
    // 与前端 `portPosition()` 同一份公式：先按 (x,y) 原点旋转，再平移、缩放。
    const angle = (doubleOf(node.rotation) ?? 0) * Math.PI / 180
    const scale = doubleOf(node.scale) ?? 0
    const x = doubleOf(target.x) ?? 0
    const y = doubleOf(target.y) ?? 0
    const expectedX = (doubleOf(node.x) ?? 0) + scale * (x * Math.cos(angle) - y * Math.sin(angle))
    const expectedY = (doubleOf(node.y) ?? 0) + scale * (x * Math.sin(angle) + y * Math.cos(angle))
    if (
      Math.abs((doubleOf(actual.x) ?? 0) - expectedX) > 0.000001
      || Math.abs((doubleOf(actual.y) ?? 0) - expectedY) > 0.000001
      || ['medium', 'direction'].some((key) => actual[key] !== target[key])
      || (actual.mechanical === true) !== (target.mechanical === true)
    ) {
      throw platformError('validation', `ports/${id}：公开端口锚点与连接语义必须等于内部端口`)
    }
  }
}

/** 复合图元里出现这些键就拒绝：它们属于实例，不属于定义。 */
function rejectCompositionBehavior(value: Content, path: string): void {
  const unsupported = Object.keys(value).find((key) => UNSUPPORTED_COMPOSITION_BEHAVIOR.has(key))
  if (unsupported !== undefined) {
    throw platformError('validation', `复合图元暂不支持运行行为：${path}.${unsupported}，请显式移除`)
  }
}

/** 字段白名单：多一个键就报，避免把导入数据里的未知渲染参数透传给画布。 */
function requireCompositionFields(value: Content, allowed: readonly string[], path: string): void {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key))
  if (unknown !== undefined) {
    throw platformError('validation', `复合图元包含未支持字段：${path}.${unknown}`)
  }
}

/** 复合图元的形状几何（`validateCompositionShape`）。 */
function validateCompositionShape(shape: Content): void {
  requireCompositionFields(
    shape,
    ['id', 'kind', 'x', 'y', 'width', 'height', 'scale', 'rotation', 'fill', 'stroke', 'strokeWidth',
      'text', 'fontSize', 'startAngle', 'endAngle', 'points', 'decoration', 'hidden'],
    'shape',
  )
  const kinds = new Set([
    'rectangle', 'roundedRectangle', 'ellipse', 'sector', 'line', 'polyline', 'polygon', 'bezier', 'text',
  ])
  const kind = textOf(shape.kind) ?? ''
  const minimum = kind === 'line' ? 0 : 1
  const color = /^(none|#[0-9a-fA-F]{6})$/
  if (
    !kinds.has(kind) || !numberIn(shape.width, minimum, 8192) || !numberIn(shape.height, minimum, 8192)
    || ((doubleOf(shape.width) ?? 0) === 0 && (doubleOf(shape.height) ?? 0) === 0)
    || !color.test(textOf(shape.fill) ?? '') || !color.test(textOf(shape.stroke) ?? '')
    || !numberIn(shape.strokeWidth, 0, 32) || !numberIn(shape.fontSize, 8, 256)
    || typeof shape.text !== 'string' || shape.text.length > 2000
  ) {
    throw platformError('validation', '复合图元基本形状无效')
  }
  if (kind === 'sector' && (!numberIn(shape.startAngle, -360, 360) || !numberIn(shape.endAngle, -360, 360))) {
    throw platformError('validation', '复合图元扇形角度无效')
  }
  if (kind === 'polyline' || kind === 'polygon' || kind === 'bezier') {
    const points = listOf(shape.points)
    if (points === null) {
      throw platformError('validation', '复合图元复杂形状缺少 points')
    }
    const minimumPoints = kind === 'polygon' ? 3 : kind === 'bezier' ? 4 : 2
    const maximumPoints = kind === 'bezier' ? 4 : 64
    if (
      points.length < minimumPoints || points.length > maximumPoints
      || points.some((point) => !isRecord(point) || !numberIn(point.x, -8192, 8192) || !numberIn(point.y, -8192, 8192))
    ) {
      throw platformError('validation', '复合图元复杂形状 points 无效')
    }
  }
}

// ---------------------------------------------------------------------------
// 画面（ScadaAssetValidation 的画面支 + ScadaDrawingFbd/Events/DataSources）
// ---------------------------------------------------------------------------

/** 一份画面内容里的 `scadaDrawing`；没有就回 `null`（Kotlin `?: return`）。 */
function drawingOf(content: Content): Content | null {
  return isRecord(content.scadaDrawing) ? content.scadaDrawing : null
}

/**
 * 画面里的全部对象：`nodes + shapes`。
 *
 * 顺序是语义 —— 报错时「先报节点还是先报形状」会变，而节点是用户正在编辑的那一层。
 */
function drawingObjects(drawing: Content): readonly unknown[] {
  const nodes = listOf(drawing.nodes) ?? []
  const shapes = listOf(drawing.shapes) ?? []
  return [...nodes, ...shapes]
}

/** 画面对象；不是对象就 400 `画面对象格式不正确`。 */
function drawingObjectOf(value: unknown): Content {
  if (!isRecord(value)) {
    throw platformError('validation', '画面对象格式不正确')
  }
  return value
}

/** 只遍历 `shapes` 的那几条校验里用的取形状助手（Kotlin `画面形状格式不正确`）。 */
function drawingShapeOf(value: unknown): Content {
  if (!isRecord(value)) {
    throw platformError('validation', '画面形状格式不正确')
  }
  return value
}

/** 只认六位十六进制或 `none` 的颜色。 */
const DRAWING_COLOR = /^(none|#[0-9a-fA-F]{6})$/

/** 属性变化规则的算子（与显示条件的算子**不是**同一套）。 */
const DRAWING_APPEARANCE_OPERATORS = new Set(['lt', 'lte', 'eq', 'gte', 'gt', 'between'])

/**
 * 属性变化规则：只接受有限比较与纯色结果，运行时不执行画面内脚本。
 *
 * 「有规则必须有绑定」是这条校验的核心：规则是「读数落在阈值里就换色」，
 * 没有绑定的规则永远不会命中 —— 那是一个写了却没有用的功能，宁可保存时拒绝。
 */
function validateDrawingAppearanceRules(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  const shapes = listOf(drawing.shapes)
  if (shapes === null) {
    return
  }
  for (const shapeValue of shapes) {
    const shape = drawingShapeOf(shapeValue)
    if (!present(shape.appearanceRules)) {
      continue
    }
    const rules = listOf(shape.appearanceRules)
    if (rules === null) {
      throw platformError('validation', '属性变化规则应为列表')
    }
    if (rules.length > 16 || !isRecord(shape.binding)) {
      throw platformError('validation', '属性变化规则需要点位绑定且最多 16 条')
    }
    for (const ruleValue of rules) {
      if (!isRecord(ruleValue)) {
        throw platformError('validation', '属性变化规则格式不正确')
      }
      const operator = textOf(ruleValue.operator)
      const value = doubleOf(ruleValue.value)
      const value2 = doubleOf(ruleValue.value2)
      const fill = textOf(ruleValue.fill)
      const stroke = textOf(ruleValue.stroke)
      const hidden = ruleValue.hidden
      const invalidRange = operator === 'between'
        && (value2 === null || !Number.isFinite(value2) || value === null || value2 <= value)
      const invalidNumber = value === null || !Number.isFinite(value) || value < -1e15 || value > 1e15
        || (operator === 'between' && value2 !== null && (value2 < -1e15 || value2 > 1e15))
      const invalidOutput = (hasKey(ruleValue, 'fill') && fill === null)
        || (hasKey(ruleValue, 'stroke') && stroke === null)
        || (hasKey(ruleValue, 'hidden') && typeof hidden !== 'boolean')
      const unknownFields = Object.keys(ruleValue)
        .some((key) => !['operator', 'value', 'value2', 'fill', 'stroke', 'hidden'].includes(key))
      if (
        operator === null || !DRAWING_APPEARANCE_OPERATORS.has(operator)
        || invalidNumber || invalidRange || invalidOutput || unknownFields
      ) {
        throw platformError('validation', '属性变化规则格式或阈值不正确')
      }
      if ((fill !== null && !DRAWING_COLOR.test(fill)) || (stroke !== null && !DRAWING_COLOR.test(stroke))) {
        throw platformError('validation', '属性变化规则颜色只支持 none 或六位十六进制')
      }
    }
  }
}

const DRAWING_OUTPUT_MODES = new Set(['auto', 'numeric', 'discrete', 'string'])
const DRAWING_TEXT_ALIGNMENTS = new Set(['left', 'center', 'right'])
const DRAWING_NUMBER_FORMATS = new Set(['decimal', 'scientific', 'hex', 'octal', 'binary'])
const DRAWING_TEXT_OVERFLOWS = new Set(['show', 'hide', 'ellipsis'])
const DRAWING_TEXT_WRAPS = new Set(['none', 'normal', 'break'])

/**
 * 文本输出格式：只接受有限白名单，避免存入渲染器选项或任意模板。
 *
 * 「`mode !== 'numeric'` 时 `numberFormat` 必须是 `decimal`」这一条挡的是
 * 「离散值输出配了十六进制」—— 那种组合在求值处没有定义，静默忽略会让作者以为生效了。
 */
function validateDrawingOutputs(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  const shapes = listOf(drawing.shapes)
  if (shapes === null) {
    return
  }
  for (const shapeValue of shapes) {
    const shape = drawingShapeOf(shapeValue)
    if (!present(shape.output)) {
      continue
    }
    if (!isRecord(shape.output)) {
      throw platformError('validation', '形状输出配置应为对象')
    }
    const output = shape.output
    if (shape.kind !== 'text' || !isRecord(shape.binding)) {
      throw platformError('validation', '输出值配置仅支持已绑定的文本形状')
    }
    const allowed = [
      'mode', 'alignment', 'decimals', 'integerDigits', 'numberFormat', 'trueText', 'falseText',
      'overflow', 'wrap', 'autoFit', 'minFontSize',
    ]
    if (Object.keys(output).some((key) => !allowed.includes(key))) {
      throw platformError('validation', '形状输出配置包含未支持字段')
    }
    const mode = present(output.mode) ? output.mode : 'auto'
    const alignment = present(output.alignment) ? output.alignment : 'center'
    const numberFormat = present(output.numberFormat) ? output.numberFormat : 'decimal'
    if (
      typeof mode !== 'string' || !DRAWING_OUTPUT_MODES.has(mode)
      || typeof alignment !== 'string' || !DRAWING_TEXT_ALIGNMENTS.has(alignment)
      || typeof numberFormat !== 'string' || !DRAWING_NUMBER_FORMATS.has(numberFormat)
    ) {
      throw platformError('validation', '形状输出格式不正确')
    }
    const decimals = present(output.decimals) ? output.decimals : 2
    const integerDigits = present(output.integerDigits) ? output.integerDigits : 1
    const decimalsNumber = doubleOf(decimals)
    const integerNumber = doubleOf(integerDigits)
    if (
      decimalsNumber === null || !Number.isFinite(decimalsNumber) || decimalsNumber % 1 !== 0
      || trunc(decimalsNumber) < 0 || trunc(decimalsNumber) > 6
      || integerNumber === null || !Number.isFinite(integerNumber) || integerNumber % 1 !== 0
      || trunc(integerNumber) < 1 || trunc(integerNumber) > 12
    ) {
      throw platformError('validation', '形状数值位数不正确')
    }
    if (mode !== 'numeric' && numberFormat !== 'decimal') {
      throw platformError('validation', '数值格式仅支持模拟值输出')
    }
    for (const key of ['trueText', 'falseText']) {
      const text = output[key]
      if (!present(text)) {
        continue
      }
      if (typeof text !== 'string' || text.length > 80) {
        throw platformError('validation', '离散值文本不正确')
      }
    }
    validateDrawingTextFit(output, shape)
  }
}

/**
 * 文本排版：溢出与换行只接受白名单，字号下限必须落在设计字号以内。
 *
 * 最后一条（`minFontSize > fontSize`）是唯一跨字段的判据：自动缩放的下限比设计
 * 字号还大时，缩放永远是「放大」，那么「自动缩小以免溢出」这个功能根本不会发生。
 */
function validateDrawingTextFit(output: Content, shape: Content): void {
  const overflow = present(output.overflow) ? output.overflow : 'show'
  if (typeof overflow !== 'string' || !DRAWING_TEXT_OVERFLOWS.has(overflow)) {
    throw platformError('validation', '文本溢出方式不正确')
  }
  const wrap = present(output.wrap) ? output.wrap : 'normal'
  if (typeof wrap !== 'string' || !DRAWING_TEXT_WRAPS.has(wrap)) {
    throw platformError('validation', '文本换行方式不正确')
  }
  const autoFit = present(output.autoFit) ? output.autoFit : false
  if (typeof autoFit !== 'boolean') {
    throw platformError('validation', '文本自动缩放标记不正确')
  }
  const minFontSize = present(output.minFontSize) ? output.minFontSize : 8
  const minimum = doubleOf(minFontSize)
  if (minimum === null || !Number.isFinite(minimum) || minimum % 1 !== 0 || trunc(minimum) < 6 || trunc(minimum) > 256) {
    throw platformError('validation', '文本最小字号不正确')
  }
  if (autoFit) {
    const fontSize = doubleOf(shape.fontSize) ?? 24
    if (minimum > fontSize) {
      throw platformError('validation', '文本最小字号不能大于设计字号')
    }
  }
}

/** 几何动画的目标 → 输出量程。 */
const DRAWING_ANIMATION_RANGES = new Map<string, readonly [number, number]>([
  ['scale', [0.05, 8]],
  ['rotation', [-360, 360]],
  ['x', [-8192, 8192]],
  ['y', [-8192, 8192]],
])

/**
 * 几何动画：只允许有限数值映射，限制输出范围避免恶意图纸撑爆画布坐标。
 *
 * `shapes` 与 `nodes` 共用这一套（图元实例也能缩放旋转），所以取的是两者的并集。
 * 三条互锁的判据：必须有绑定（没读数就没有输入）、至少一项映射（空的 `animations`
 * 等于没写）、`animationOrigin` 只能配缩放/旋转（平移没有变换中心可言）。
 */
function validateDrawingAnimations(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  for (const shapeValue of [...(listOf(drawing.shapes) ?? []), ...(listOf(drawing.nodes) ?? [])]) {
    const shape = drawingShapeOf(shapeValue)
    const raw = shape.animations
    const originRaw = shape.animationOrigin
    if (!present(raw) && !present(originRaw)) {
      continue
    }
    if (!isRecord(raw)) {
      throw platformError('validation', '几何动画配置应为对象')
    }
    if (!isRecord(shape.binding) || Object.keys(raw).length === 0) {
      throw platformError('validation', '几何动画需要点位绑定且至少包含一项')
    }
    for (const [target, mappingValue] of Object.entries(raw)) {
      const range = DRAWING_ANIMATION_RANGES.get(target)
      if (range === undefined) {
        throw platformError('validation', `几何动画目标不支持：${target}`)
      }
      if (!isRecord(mappingValue)) {
        throw platformError('validation', '几何动画映射应为对象')
      }
      const allowedFields = ['inputMin', 'inputMax', 'outputMin', 'outputMax']
      if (target === 'scale') {
        allowedFields.push('axis')
      }
      if (Object.keys(mappingValue).some((key) => !allowedFields.includes(key))) {
        throw platformError('validation', '几何动画映射包含未支持字段')
      }
      if (target === 'scale' && present(mappingValue.axis) && !inSet(mappingValue.axis, ['both', 'x', 'y'])) {
        throw platformError('validation', '缩放方向不正确')
      }
      const inputMin = doubleOf(mappingValue.inputMin)
      const inputMax = doubleOf(mappingValue.inputMax)
      const outputMin = doubleOf(mappingValue.outputMin)
      const outputMax = doubleOf(mappingValue.outputMax)
      const invalidInput = inputMin === null || inputMax === null || !Number.isFinite(inputMin)
        || !Number.isFinite(inputMax) || inputMin < -1e12 || inputMin > 1e12
        || inputMax < -1e12 || inputMax > 1e12 || inputMax <= inputMin
      const invalidOutput = outputMin === null || outputMax === null || !Number.isFinite(outputMin)
        || !Number.isFinite(outputMax)
        || !inRange(outputMin, range[0], range[1]) || !inRange(outputMax, range[0], range[1])
      if (invalidInput || invalidOutput) {
        throw platformError('validation', '几何动画输入量程或输出范围不正确')
      }
    }
    if (present(originRaw)) {
      if (!isRecord(raw.scale) && !isRecord(raw.rotation)) {
        throw platformError('validation', '变换中心只用于缩放或旋转动画')
      }
      if (!isRecord(originRaw)) {
        throw platformError('validation', '变换中心应为对象')
      }
      if (Object.keys(originRaw).some((key) => key !== 'x' && key !== 'y')) {
        throw platformError('validation', '变换中心包含未支持字段')
      }
      const originX = doubleOf(originRaw.x)
      const originY = doubleOf(originRaw.y)
      if (
        !inRange(originX, 0, 1) || !inRange(originY, 0, 1)
      ) {
        throw platformError('validation', '变换中心百分比不正确')
      }
    }
  }
}

/** 一个值是否落在给定字符串集合里（`value in setOf(...)`）。 */
function inSet(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === 'string' && allowed.includes(value)
}

const DRAWING_INPUT_MODES = new Set(['value', 'slider'])
const DRAWING_INPUT_TYPES = new Set(['number', 'boolean', 'string'])
const DRAWING_INPUT_DIRECTIONS = new Set(['horizontal', 'vertical'])

/**
 * 交互输入：目标只来自绑定；协议仅保存输入控件、安全区和操作优先级。
 *
 * 安全区那一段（`safeMinimum` / `safeMaximum` 落在量程内、且不交叉）是**写侧**的
 * 硬边界：越过它的写入会被运行态拒绝，而在保存时放行意味着用户点了开关、
 * 界面弹了确认框、后端拒绝写入 —— 三处都不说清是什么问题。
 */
function validateDrawingInputs(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  const shapes = listOf(drawing.shapes)
  if (shapes === null) {
    return
  }
  for (const shapeValue of shapes) {
    const shape = drawingShapeOf(shapeValue)
    if (!present(shape.input)) {
      continue
    }
    if (!isRecord(shape.input)) {
      throw platformError('validation', '形状交互输入应为对象')
    }
    const input = shape.input
    if (!isRecord(shape.binding)) {
      throw platformError('validation', '交互输入必须绑定租户变量或设备点位')
    }
    const allowed = [
      'mode', 'valueType', 'direction', 'minimum', 'maximum', 'step',
      'safeMinimum', 'safeMaximum', 'travel', 'priority', 'confirm',
    ]
    if (Object.keys(input).some((key) => !allowed.includes(key))) {
      throw platformError('validation', '形状交互输入包含未支持字段')
    }
    const mode = present(input.mode) ? input.mode : 'value'
    const valueType = present(input.valueType) ? input.valueType : 'number'
    const direction = present(input.direction) ? input.direction : 'horizontal'
    const priority = present(input.priority) ? input.priority : 0
    const confirm = present(input.confirm) ? input.confirm : true
    const travel = present(input.travel) ? input.travel : 240
    const priorityNumber = doubleOf(priority)
    const travelNumber = doubleOf(travel)
    if (
      typeof mode !== 'string' || !DRAWING_INPUT_MODES.has(mode)
      || typeof valueType !== 'string' || !DRAWING_INPUT_TYPES.has(valueType)
      || typeof direction !== 'string' || !DRAWING_INPUT_DIRECTIONS.has(direction)
      || priorityNumber === null || !Number.isFinite(priorityNumber) || priorityNumber % 1 !== 0
      || trunc(priorityNumber) < 0 || trunc(priorityNumber) > 255
      || typeof confirm !== 'boolean'
      || travelNumber === null || !Number.isFinite(travelNumber) || travelNumber % 1 !== 0
      || trunc(travelNumber) < 80 || trunc(travelNumber) > 1000
    ) {
      throw platformError('validation', '形状交互输入格式不正确')
    }
    if (mode === 'slider' && valueType !== 'number') {
      throw platformError('validation', '滑动杆只支持模拟值')
    }
    const numericKeys = ['minimum', 'maximum', 'step', 'safeMinimum', 'safeMaximum']
    if (valueType !== 'number') {
      if (numericKeys.some((key) => hasKey(input, key))) {
        throw platformError('validation', '离散值或字符串输入不能配置数值范围')
      }
      continue
    }
    const minimum = inputNumber(input, 'minimum', 0)
    const maximum = inputNumber(input, 'maximum', 100)
    const step = inputNumber(input, 'step', 1)
    const safeMinimum = inputNumber(input, 'safeMinimum', minimum)
    const safeMaximum = inputNumber(input, 'safeMaximum', maximum)
    if (
      maximum <= minimum || step <= 0 || step > maximum - minimum
      || safeMinimum < minimum || safeMaximum > maximum || safeMaximum < safeMinimum
    ) {
      throw platformError('validation', '形状交互输入量程或安全区不正确')
    }
  }
}

/**
 * `Map<*, *>.number(key, default)`：缺键兜默认值，给了非数值/越界就报。
 *
 * `±1e15` 是「画布坐标与工程量都远远够用」的上界；超过它的数在 IEEE754 上已经
 * 只剩 15 位有效数字，而这类值一旦落库，前端显示与后端比较会开始不一致。
 */
function inputNumber(input: Content, key: string, fallback: number): number {
  const value = input[key]
  if (!present(value)) {
    return fallback
  }
  const number = doubleOf(value)
  if (number === null || !Number.isFinite(number) || number < -1e15 || number > 1e15) {
    throw platformError('validation', '形状交互输入数值不正确')
  }
  return number
}

const DRAWING_DECORATION_FIELDS = new Set(['enabled', 'opacity', 'color', 'background', 'border', 'shadow'])
const DRAWING_DECORATION_BACKGROUND_FIELDS = new Set(['color', 'radius', 'padding'])
const DRAWING_DECORATION_BORDER_FIELDS = new Set(['color', 'width', 'radius', 'dash'])
const DRAWING_DECORATION_SHADOW_FIELDS = new Set(['color', 'blur', 'x', 'y', 'alpha'])

/** 装饰段：未知字段一律拒绝，避免把导入数据里的脚本或渲染器参数透传给画布。 */
function decorationSection(
  decoration: Content,
  key: string,
  label: string,
  fields: ReadonlySet<string>,
): Content | null {
  const raw = decoration[key]
  if (!present(raw)) {
    return null
  }
  if (!isRecord(raw)) {
    throw platformError('validation', `装饰${label}应为对象`)
  }
  if (Object.keys(raw).some((item) => !fields.has(item))) {
    throw platformError('validation', `装饰${label}包含未支持字段`)
  }
  return raw
}

/** 装饰颜色：背景允许 `none` 表示透明衬底，边框与阴影只接受六位十六进制。 */
function decorationColor(section: Content, key: string, label: string, allowNone: boolean): void {
  if (!hasKey(section, key)) {
    return
  }
  const color = textOf(section[key])
  if (color === null || !DRAWING_COLOR.test(color) || (!allowNone && color === 'none')) {
    throw platformError('validation', `装饰${label}颜色只支持${allowNone ? 'none 或' : ''}六位十六进制`)
  }
}

/** 装饰数值只接受范围内的有限值；未给值时由画布补默认，保存侧不强制补齐。 */
function decorationNumber(
  section: Content,
  key: string,
  minimum: number,
  maximum: number,
  label: string,
): void {
  if (!hasKey(section, key)) {
    return
  }
  const number = doubleOf(section[key])
  if (number === null || !Number.isFinite(number) || number < minimum || number > maximum) {
    throw platformError('validation', `装饰${label}超出范围`)
  }
}

/**
 * 图元装饰：背景、边框、阴影与整体透明度只描述外框，不读读数，因此不需要绑定。
 *
 * 与 `appearanceRules` / `animations` 不同，**任意**图元（`nodes` 与 `shapes`）都能挂装饰。
 * 透明度下限 0.2 是刻意的：更小等于让图元从画布上消失，而那应该用隐藏。
 */
function validateDrawingDecorations(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  for (const objectValue of drawingObjects(drawing)) {
    const item = drawingObjectOf(objectValue)
    if (hasKey(item, 'hidden') && typeof item.hidden !== 'boolean') {
      throw platformError('validation', '图元的隐藏标记应为布尔值')
    }
    if (!present(item.decoration)) {
      continue
    }
    if (!isRecord(item.decoration)) {
      throw platformError('validation', '装饰配置应为对象')
    }
    const decoration = item.decoration
    if (Object.keys(decoration).some((key) => !DRAWING_DECORATION_FIELDS.has(key))) {
      throw platformError('validation', '装饰配置包含未支持字段')
    }
    if (hasKey(decoration, 'enabled') && typeof decoration.enabled !== 'boolean') {
      throw platformError('validation', '装饰可见性开关应为布尔值')
    }
    decorationNumber(decoration, 'opacity', 0.2, 1, '透明度')
    decorationColor(decoration, 'color', '图元', false)
    const background = decorationSection(decoration, 'background', '背景', DRAWING_DECORATION_BACKGROUND_FIELDS)
    if (background !== null) {
      decorationColor(background, 'color', '背景', true)
      decorationNumber(background, 'radius', 0, 64, '背景圆角')
      decorationNumber(background, 'padding', 0, 32, '背景内边距')
    }
    const border = decorationSection(decoration, 'border', '边框', DRAWING_DECORATION_BORDER_FIELDS)
    if (border !== null) {
      decorationColor(border, 'color', '边框', false)
      decorationNumber(border, 'width', 0, 16, '边框宽度')
      decorationNumber(border, 'radius', 0, 64, '边框圆角')
      decorationNumber(border, 'dash', 0, 32, '边框虚线段')
    }
    const shadow = decorationSection(decoration, 'shadow', '阴影', DRAWING_DECORATION_SHADOW_FIELDS)
    if (shadow !== null) {
      decorationColor(shadow, 'color', '阴影', false)
      decorationNumber(shadow, 'blur', 0, 64, '阴影模糊')
      decorationNumber(shadow, 'x', -64, 64, '阴影横向偏移')
      decorationNumber(shadow, 'y', -64, 64, '阴影纵向偏移')
      decorationNumber(shadow, 'alpha', 0, 1, '阴影透明度')
    }
  }
}

const DRAWING_VISIBILITY_OPERATORS = new Set(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'truthy', 'falsy'])
const DRAWING_VISIBILITY_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
/**
 * 表单取值键：`<图元 id>#<字段名>`。
 *
 * 用井号而不是点号分隔：节点 id 允许连字符与中文，点号会和 id 自带的点号混在一起，
 * 无法在求值处无歧义拆分。与前端 `runtime-state.mjs` 的 `FORM_KEY` 保持一致。
 */
const DRAWING_VISIBILITY_FORM_KEY = /^([^#\u0000-\u001f\u007f]{1,120})#([A-Za-z_][A-Za-z0-9_.-]{0,63})$/
const DRAWING_VISIBILITY_SOURCES = new Set(['state', 'form'])

/**
 * 显示条件：图元按画面级运行态决定是否参与渲染（弹窗、联动隐藏都走这里）。
 *
 * 与 `appearanceRules` 的数值比较是两套语义，不共用算子集合：
 * 那里是「读数落在阈值里就换色」，这里是「状态等于某值才渲染」。
 * `truthy` / `falsy` 不接受比较值 —— 它们本来就只有一个操作数。
 */
function validateDrawingVisibility(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  for (const objectValue of drawingObjects(drawing)) {
    const item = drawingObjectOf(objectValue)
    if (!present(item.visibleWhen)) {
      continue
    }
    if (!isRecord(item.visibleWhen)) {
      throw platformError('validation', '显示条件应为对象')
    }
    const condition = item.visibleWhen
    if (Object.keys(condition).some((key) => !['source', 'key', 'operator', 'value'].includes(key))) {
      throw platformError('validation', '显示条件包含未支持字段')
    }
    // 缺省来源是画面状态总线；旧文档不带 source，校验口径与告警文案保持不变。
    const source = present(condition.source) ? condition.source : 'state'
    if (typeof source !== 'string' || !DRAWING_VISIBILITY_SOURCES.has(source)) {
      throw platformError('validation', '显示条件的取值来源不支持')
    }
    const key2 = textOf(condition.key)
    const pattern = source === 'form' ? DRAWING_VISIBILITY_FORM_KEY : DRAWING_VISIBILITY_KEY
    if (key2 === null || !pattern.test(key2)) {
      throw platformError(
        'validation',
        source === 'form'
          ? '显示条件的表单键需写成「图元 id#字段名」'
          : '显示条件的状态键格式不正确',
      )
    }
    const operator = present(condition.operator) ? condition.operator : 'eq'
    if (typeof operator !== 'string' || !DRAWING_VISIBILITY_OPERATORS.has(operator)) {
      throw platformError('validation', '显示条件的比较方式不支持')
    }
    if (operator === 'truthy' || operator === 'falsy') {
      if (hasKey(condition, 'value')) {
        throw platformError('validation', '真值判断不接受比较值')
      }
      continue
    }
    if (!hasKey(condition, 'value')) {
      throw platformError('validation', '显示条件缺少比较值')
    }
    const value = condition.value
    const valid = value === null || typeof value === 'boolean'
      || (doubleOf(value) !== null && Number.isFinite(doubleOf(value)))
      || (typeof value === 'string' && value.length <= 2000)
    if (!valid) {
      throw platformError('validation', '显示条件的比较值只接受布尔、数值、文本或空')
    }
  }
}

// ---------------------------------------------------------------------------
// 画面：接口取值、功能块图、事件、数据来源
// ---------------------------------------------------------------------------

/** 接口资产标识（`DRAWING_API_CODE`）。 */
const DRAWING_API_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

/**
 * 接口取值路径。
 *
 * `$` 单独出现表示整个响应体：设备物模型点位接口返回裸标量（`777` / `true`），
 * 根就是读数。首段允许 `[n]`：响应根是数组时（列表类接口）字段路径天然从下标开始，
 * 试读面板摊平后第一条路径就是 `[0].name`；要求首段是标识符会让「点选字段 → 保存」
 * 必然失败。
 *
 * 与前端 `scene-core.mjs#API_VALUE_PATH`、`api-value.mjs#parseValuePath`、
 * `scada-runtime/assets.mjs#VARIABLE_API_PATH` 是同一套语法，四处必须一起改。
 */
const DRAWING_API_PATH = /^(?:\[[0-9]{1,4}\]|[A-Za-z_$][A-Za-z0-9_$]*)(?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[[0-9]{1,4}\])*$/

/** 接口取值脚本上限，与前端 `scene.mjs` 的 `API_SCRIPT_MAX` 一致。 */
const DRAWING_API_SCRIPT_MAX = 8192

/**
 * 图元的接口取值：`code` 指向接口资产，`path` 只做点/下标访问，不执行表达式。
 *
 * 最后一条（接口取值不能再绑位号/设备点位）是**互斥**：接口取值是图元唯一数据来源，
 * 同时写两路会让读数互相覆盖，而覆盖顺序取决于求值次序 —— 那不是作者能预期的。
 */
function validateDrawingApiBindings(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  for (const objectValue of drawingObjects(drawing)) {
    const item = drawingObjectOf(objectValue)
    if (!isRecord(item.binding)) {
      continue
    }
    const binding = item.binding
    if (!present(binding.api)) {
      continue
    }
    if (!isRecord(binding.api)) {
      throw platformError('validation', '接口取值应为对象')
    }
    const api = binding.api
    if (Object.keys(api).some((key) => !['code', 'path', 'script', 'maxAgeMillis'].includes(key))) {
      throw platformError('validation', '接口取值包含未支持字段')
    }
    const code = textOf(api.code)
    // Kotlin 对 path **trim** 之后再判空，对 script 只判 blank（不 trim）：
    // 路径的空白一定是复制粘贴带进来的，而脚本的缩进是语法的一部分。
    const pathText = textOf(api.path)?.trim() ?? null
    const path = pathText !== null && pathText.length > 0 ? pathText : null
    const scriptText = textOf(api.script)
    const script = scriptText !== null && !isBlank(scriptText) ? scriptText : null
    const maxAge = doubleOf(api.maxAgeMillis)
    // 取值方式二选一：字段路径（标量）或取值脚本（遍历/聚合），至少给一个。
    if (
      code === null || !DRAWING_API_CODE.test(code) || (path === null && script === null)
      || (path !== null && (path.length > 200 || !DRAWING_API_PATH.test(path)))
      || (script !== null && script.length > DRAWING_API_SCRIPT_MAX)
      || maxAge === null || maxAge % 1 !== 0 || maxAge < 1000 || maxAge > 3600000
    ) {
      throw platformError('validation', '接口取值的接口标识、取值方式或有效期不正确')
    }
    // 语法校验与 SCRIPT 资产同一条路径：解释器只有一份，Kotlin 侧不重复实现解析器。
    if (present(binding.variableId) || present(binding.deviceId) || present(binding.key)) {
      throw platformError('validation', '图元绑定接口取值时不能再绑定位号或设备点位')
    }
  }
}

/** 功能块图的端口类型表（`fbdInputs`）。 */
const FBD_INPUTS = new Map<string, ReadonlyMap<string, string>>([
  ['source', new Map()],
  ['constant', new Map()],
  ['boolean', new Map()],
  ['add', new Map([['a', 'number'], ['b', 'number']])],
  ['subtract', new Map([['a', 'number'], ['b', 'number']])],
  ['multiply', new Map([['a', 'number'], ['b', 'number']])],
  ['divide', new Map([['a', 'number'], ['b', 'number']])],
  ['clamp', new Map([['value', 'number'], ['min', 'number'], ['max', 'number']])],
  ['greater', new Map([['a', 'number'], ['b', 'number']])],
  ['and', new Map([['a', 'boolean'], ['b', 'boolean']])],
  ['or', new Map([['a', 'boolean'], ['b', 'boolean']])],
  ['not', new Map([['value', 'boolean']])],
  ['select', new Map([['condition', 'boolean'], ['yes', 'any'], ['no', 'any']])],
])

/**
 * 图元实例上的数据输入端口（`fbdInputs` 之外的第二种目标）。
 *
 * 这五个名字是**协议**：前端 `scene.mjs` 按它们把计算结果写到图元的对应通道。
 */
const FBD_SYMBOL_PORTS = new Map<string, string>([
  ['data:value', 'any'],
  ['data:fillFraction', 'number'],
  ['data:state', 'boolean'],
  ['data:speed', 'number'],
])

/** 文本形状的唯一数据输入端口。 */
const FBD_TEXT_PORTS = new Map<string, string>([['data:value', 'any']])

/** `symbol` 以 `fbd-` 开头时取块类型。 */
function blockType(node: Content): string | null {
  const symbol = textOf(node.symbol)
  return symbol !== null && symbol.startsWith('fbd-') ? symbol.slice(4) : null
}

/**
 * 功能块图（FBD）校验：JVM 只校验与保存计算图；求值由浏览器 BaklavaJS 执行，
 * 不调设备写入。
 *
 * 「只有数据源可以直接绑定数据」是这张图的**数据流**约束：其余块的值来自上游连线，
 * 再挂一个绑定就会出现两个来源。同理「计算结果不能连到可写输入控件」——
 * 那会让一个自动值和一个操作员输入争同一列。
 */
function validateDrawingFbd(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  const rawNodes = drawingObjects(drawing)
  const connections = listOf(drawing.connections) ?? []
  const relevant = rawNodes.some((node) => isRecord(node) && blockType(node) !== null)
    || connections.some((line) => isRecord(line) && hasKey(line, 'kind'))
  if (!relevant) {
    return
  }
  if (rawNodes.length > 500 || connections.length > 1000) {
    throw platformError('validation', '功能块图超过对象数量上限')
  }
  const nodes = rawNodes.map((node) => {
    if (!isRecord(node)) {
      throw platformError('validation', '图对象格式无效')
    }
    return node
  })
  const indexed = new Map<string, Content>()
  for (const node of nodes) {
    const id = textOf(node.id)
    if (id === null) {
      throw platformError('validation', '图对象缺少标识')
    }
    indexed.set(id, node)
  }
  if (indexed.size !== nodes.length) {
    throw platformError('validation', '图对象标识重复')
  }
  for (const node of nodes) {
    const type = blockType(node)
    if (type === null) {
      continue
    }
    if (!FBD_INPUTS.has(type)) {
      throw platformError('validation', '未知功能块类型')
    }
    if (type !== 'source' && present(node.binding)) {
      throw platformError('validation', '只有数据源功能块可直接绑定数据')
    }
    const value = isRecord(node.config) ? node.config.value : undefined
    if (type === 'constant' && present(value) && !(doubleOf(value) !== null && Number.isFinite(doubleOf(value)))) {
      throw platformError('validation', '数值常量无效')
    }
    if (type === 'boolean' && present(value) && typeof value !== 'boolean') {
      throw platformError('validation', '布尔常量无效')
    }
  }
  const inputs = new Set<string>()
  const outgoing = new Map<string, string[]>()
  for (const raw of connections) {
    if (!isRecord(raw)) {
      throw platformError('validation', '连线格式无效')
    }
    const line = raw
    if (!isRecord(line.from)) {
      throw platformError('validation', '连线缺少来源')
    }
    if (!isRecord(line.to)) {
      throw platformError('validation', '连线缺少目标')
    }
    const source = indexed.get(textOf(line.from.node) ?? '')
    if (source === undefined) {
      throw platformError('validation', '连线来源不存在')
    }
    const target = indexed.get(textOf(line.to.node) ?? '')
    if (target === undefined) {
      throw platformError('validation', '连线目标不存在')
    }
    if (!hasKey(line, 'kind')) {
      if (blockType(source) !== null || blockType(target) !== null) {
        throw platformError('validation', '功能块必须使用数据连线')
      }
      continue
    }
    if (line.kind !== 'data') {
      throw platformError('validation', '连线种类无效')
    }
    validateFbdConnection(source, target, line.from, line.to, inputs)
    const sourceId = textOf(source.id) ?? ''
    const list = outgoing.get(sourceId) ?? []
    list.push(textOf(target.id) ?? '')
    outgoing.set(sourceId, list)
  }
  // 三色标记的深度优先：`visiting` 里再遇到就是回边（环）。
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const visit = (id: string): void => {
    if (visiting.has(id)) {
      throw platformError('validation', '功能块图不能包含循环')
    }
    if (visited.has(id)) {
      return
    }
    visiting.add(id)
    for (const next of outgoing.get(id) ?? []) {
      visit(next)
    }
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of indexed.keys()) {
    visit(id)
  }
}

/** 一条数据连线（`validateFbdConnection`）。 */
function validateFbdConnection(
  source: Content,
  target: Content,
  from: Content,
  to: Content,
  inputs: Set<string>,
): void {
  const sourceType = blockType(source)
  if (sourceType === null || !FBD_INPUTS.has(sourceType) || from.port !== 'out') {
    throw platformError('validation', '数据来源必须是功能块输出')
  }
  const targetType = blockType(target)
  const ports = targetType !== null
    ? FBD_INPUTS.get(targetType) ?? new Map<string, string>()
    : present(target.symbol)
      ? FBD_SYMBOL_PORTS
      : target.kind === 'text'
        ? FBD_TEXT_PORTS
        : new Map<string, string>()
  const port = textOf(to.port)
  if (port === null) {
    throw platformError('validation', '数据输入端口无效')
  }
  const inputType = ports.get(port)
  if (inputType === undefined) {
    throw platformError('validation', '数据输入端口不存在')
  }
  const outputType = sourceType === 'source' || sourceType === 'select'
    ? 'any'
    : sourceType === 'boolean' || sourceType === 'greater' || sourceType === 'and' || sourceType === 'or' || sourceType === 'not'
      ? 'boolean'
      : 'number'
  if (!(inputType === 'any' || outputType === 'any' || inputType === outputType)) {
    throw platformError('validation', '数据端口类型不匹配')
  }
  const key = `${textOf(target.id) ?? ''}\u0000${port}`
  if (inputs.has(key)) {
    throw platformError('validation', '输入端口已有来源')
  }
  inputs.add(key)
  if (targetType === null && present(target.binding)) {
    throw platformError('validation', '计算输入不能与已有数据绑定同时使用')
  }
  if (present(target.input)) {
    throw platformError('validation', '计算结果不能连接可写输入控件')
  }
}

/** 画面支持的十种事件。 */
const DRAWING_EVENT_TYPES = new Set([
  'LOAD', 'CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD',
  'CHANGE', 'ENTER', 'LEAVE', 'TIMER',
])

/** 画面事件支持的十种动作。 */
const DRAWING_ACTION_TYPES = new Set([
  'WRITE_DEVICE', 'SET_VARIABLE', 'SET_STATE', 'RUN_FLOW', 'RUN_SCRIPT', 'OPEN_SCREEN',
  'SHOW_MESSAGE', 'SHOW_DIALOG', 'HTTP_REQUEST', 'DELAY',
])

/** 画面级状态键：与前端 `runtime-state` 共用同一条命名规则，避免两套校验。 */
const DRAWING_STATE_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/

/** 画面状态的写入方式。 */
const DRAWING_STATE_OPERATORS = new Set(['set', 'toggle'])

/** 接口资产标识（事件里的 `apiKey`）。 */
const DRAWING_API_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/

/**
 * 事件等价键：`Ctrl+KeyS` 这类**物理键位**名。
 *
 * 用物理键（`KeyA` / `Digit1`）而不是字符：等价键要跨键盘布局稳定，
 * 而 `Ctrl+Shift+1` 在不同布局上是不同的字符。
 */
const DRAWING_EQUIVALENT_KEY = /^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Meta\+)?(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Arrow(?:Up|Down|Left|Right)|Enter|Escape|Space|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Insert|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter))$/

/** 事件动作里可带文本的键与各自长度上限（`target` 500、`apiKey` 80、其余 2000）。 */
const DRAWING_ACTION_TEXT_KEYS: readonly (readonly [string, number])[] = [
  ['target', 500],
  ['expression', 2000],
  ['flowKey', 2000],
  ['scriptCode', 2000],
  ['title', 2000],
  ['screenKey', 2000],
  ['message', 2000],
  ['stateKey', 2000],
  ['apiKey', 80],
]

/** 事件动作允许出现的**全部**字段。 */
const DRAWING_ACTION_FIELDS = [
  'type', 'target', 'source', 'value', 'expression', 'flowKey', 'scriptCode',
  'title', 'screenKey', 'message', 'delayMillis', 'stateKey', 'operator', 'apiKey',
]

/**
 * 图纸事件：只接受共享画布声明式协议；执行权限与目标仍由运行宿主复核。
 *
 * 这里做两件事：**逐条判形状**（并把动作指向的资产码收集起来），最后**统一**查一遍
 * 那些资产在不在。分开做的理由是聚合后的文案更可读：「事件引用了不存在或不属于
 * 当前租户的 FLOW 资产：f_1」直接指出是哪一类、哪一个；逐条报会给出十几个「跑不了」
 * 而说不清缺什么。
 */
function validateDrawingEvents(content: Content, assets: readonly ScadaAssetLike[]): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  const references: DrawingActionReference[] = []
  for (const objectValue of drawingObjects(drawing)) {
    const item = drawingObjectOf(objectValue)
    if (!present(item.eventBindings)) {
      continue
    }
    const bindings = listOf(item.eventBindings)
    if (bindings === null) {
      throw platformError('validation', '事件绑定应为列表')
    }
    if (bindings.length > 20) {
      throw platformError('validation', '每个对象最多配置 20 个事件')
    }
    const identities = new Set<string>()
    let timerInterval: number | null = null
    for (const bindingValue of bindings) {
      if (!isRecord(bindingValue)) {
        throw platformError('validation', '事件绑定格式不正确')
      }
      const binding = bindingValue
      if (Object.keys(binding).some((key) => !['event', 'intervalMillis', 'reactionMillis', 'equivalentKey', 'actions'].includes(key))) {
        throw platformError('validation', '事件绑定包含未知字段')
      }
      const event = textOf(binding.event)
      if (event === null || !DRAWING_EVENT_TYPES.has(event)) {
        throw platformError('validation', '事件类型不在允许范围内')
      }
      const equivalentKey = textOf(binding.equivalentKey)
      const keyed = ['CLICK', 'DOUBLE_CLICK', 'POINTER_DOWN', 'POINTER_UP', 'POINTER_HOLD'].includes(event)
      if (hasKey(binding, 'equivalentKey') && (!keyed || equivalentKey === null || !DRAWING_EQUIVALENT_KEY.test(equivalentKey))) {
        throw platformError('validation', '事件等价键格式不正确')
      }
      const identity = `${event}\u0000${equivalentKey ?? ''}`
      if (identities.has(identity)) {
        throw platformError('validation', '事件绑定重复')
      }
      identities.add(identity)
      if (event === 'POINTER_HOLD') {
        const reaction = present(binding.reactionMillis) ? doubleOf(binding.reactionMillis) : 500
        if (reaction === null || !Number.isFinite(reaction) || reaction < 0 || reaction > 9999) {
          throw platformError('validation', '按住反应时间应为 0 至 9999 毫秒')
        }
      } else if (hasKey(binding, 'reactionMillis')) {
        throw platformError('validation', '只有按住事件可配置反应时间')
      }
      if (event === 'TIMER') {
        const interval = present(binding.intervalMillis) ? doubleOf(binding.intervalMillis) : 1000
        if (
          interval === null || !Number.isFinite(interval)
          || interval < 100 || interval > 86_400_000
          || (timerInterval !== null && timerInterval !== interval)
        ) {
          throw platformError('validation', '同一对象的定时事件周期应一致且在允许范围内')
        }
        timerInterval = interval
      } else if (hasKey(binding, 'intervalMillis')) {
        throw platformError('validation', '只有定时事件可配置周期')
      }
      const actions = listOf(binding.actions)
      if (actions === null) {
        throw platformError('validation', '事件动作应为列表')
      }
      if (actions.length > 20) {
        throw platformError('validation', '每个事件最多配置 20 个动作')
      }
      for (const actionValue of actions) {
        if (!isRecord(actionValue)) {
          throw platformError('validation', '事件动作格式不正确')
        }
        const action = actionValue
        if (Object.keys(action).some((key) => !DRAWING_ACTION_FIELDS.includes(key))) {
          throw platformError('validation', '事件动作包含未知字段')
        }
        const type = textOf(action.type)
        if (type === null || !DRAWING_ACTION_TYPES.has(type)) {
          throw platformError('validation', '事件动作类型不在允许范围内')
        }
        for (const [key, limit] of DRAWING_ACTION_TEXT_KEYS) {
          const value = action[key]
          if (!present(value)) {
            continue
          }
          if (typeof value !== 'string' || value.length > limit) {
            throw platformError('validation', `事件动作字段 ${key} 格式不正确`)
          }
        }
        if (present(action.delayMillis)) {
          const millis = doubleOf(action.delayMillis)
          if (millis === null || !Number.isFinite(millis) || millis < 0 || millis > 86_400_000) {
            throw platformError('validation', '事件延迟不在允许范围内')
          }
        }
        if (type === 'SET_STATE') {
          const stateKey = textOf(action.stateKey)
          const operator = present(action.operator) ? action.operator : 'set'
          if (stateKey === null || !DRAWING_STATE_KEY.test(stateKey)) {
            throw platformError('validation', '画面状态键格式不正确')
          }
          if (typeof operator !== 'string' || !DRAWING_STATE_OPERATORS.has(operator)) {
            throw platformError('validation', '画面状态写入方式不支持')
          }
          if (operator === 'set' && !hasKey(action, 'value')) {
            throw platformError('validation', '写入画面状态需要提供值')
          }
          if (operator === 'toggle' && hasKey(action, 'value')) {
            throw platformError('validation', '取反画面状态不能同时提供值')
          }
        } else if (hasKey(action, 'stateKey') || hasKey(action, 'operator')) {
          throw platformError('validation', '只有写入画面状态的动作可以配置状态字段')
        }
        const apiKey = textOf(action.apiKey)
        if (type === 'HTTP_REQUEST') {
          // 接口资产与直接 URL 二选一：同一个动作不允许两份地址来源。
          if ((apiKey === null) === (!present(action.target))) {
            throw platformError('validation', 'HTTP 动作需要且只能选择接口资产或填写地址')
          }
          if (apiKey !== null && !DRAWING_API_KEY.test(apiKey)) {
            throw platformError('validation', 'HTTP 动作的接口资产标识不合法')
          }
        } else if (apiKey !== null) {
          throw platformError('validation', '只有 HTTP 动作可以引用接口资产')
        }
        switch (type) {
          case 'RUN_FLOW':
            references.push({ type: 'FLOW', code: requireActionCode(action, 'flowKey') })
            break
          case 'RUN_SCRIPT':
            references.push({ type: 'SCRIPT', code: requireActionCode(action, 'scriptCode') })
            break
          case 'OPEN_SCREEN':
            references.push({ type: 'SCREEN', code: requireActionCode(action, 'screenKey') })
            break
          case 'HTTP_REQUEST':
            if (apiKey !== null) {
              references.push({ type: 'API', code: apiKey })
            }
            break
          default:
            break
        }
      }
    }
  }
  for (const reference of references) {
    if (!assets.some((asset) => asset.kind === reference.type && asset.code === reference.code)) {
      throw platformError(
        'validation',
        `事件引用了不存在或不属于当前租户的${reference.type}资产：${reference.code}`,
      )
    }
  }
}

/** 动作必填的资产码（`requireActionCode`）。 */
function requireActionCode(action: Content, key: string): string {
  const value = textOf(action[key])
  if (value === null || isBlank(value) || value.length > 160) {
    throw platformError('validation', `事件动作缺少 ${key}`)
  }
  return value
}

/** 业务数据 / 历史时序的来源字段名。 */
const DRAWING_SOURCE_FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/
const DRAWING_SOURCE_RESERVED = new Set(['__proto__', 'constructor', 'prototype'])

/** 来源里的文本字段：非空、100 字符以内、不含控制字符。 */
function sourceText(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && !hasControlCharacter(value)
}

/** 来源里的字段名：标识符形状且不是原型保留名。 */
function sourceField(value: unknown): boolean {
  return typeof value === 'string' && DRAWING_SOURCE_FIELD.test(value) && !DRAWING_SOURCE_RESERVED.has(value)
}

/** 来源里的整数字段：有限、整数、落在区间里。 */
function sourceInteger(value: unknown, minimum: number, maximum: number): boolean {
  const number = doubleOf(value)
  return number !== null && Number.isFinite(number) && number % 1 === 0 && number >= minimum && number <= maximum
}

/**
 * 图纸只保存业务资源或历史查询的**结构化引用**；读取权限由原有接口逐次复核。
 *
 * 「一个图元只能绑定一种数据来源」与接口取值那一条同一条理由：两路读数会互相覆盖，
 * 而覆盖顺序取决于求值次序。
 */
function validateDrawingDataSources(content: Content): void {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return
  }
  for (const raw of drawingObjects(drawing)) {
    if (!isRecord(raw)) {
      continue
    }
    if (!isRecord(raw.binding)) {
      continue
    }
    const binding = raw.binding
    if (hasKey(binding, 'openOnClick') && typeof binding.openOnClick !== 'boolean') {
      throw platformError('validation', '点击查看数据必须为布尔值')
    }
    if (!hasKey(binding, 'source')) {
      continue
    }
    if (!isRecord(binding.source)) {
      throw platformError('validation', '数据来源应为对象')
    }
    if (['api', 'deviceId', 'key', 'variableId'].some((key) => present(binding[key]))) {
      throw platformError('validation', '一个图元只能绑定一种数据来源')
    }
    if (present(raw.input)) {
      throw platformError('validation', '业务数据与历史时序绑定只支持读取')
    }
    validateDrawingDataSource(binding.source)
  }
}

/** 单条数据来源（`validateDrawingDataSource`）。 */
function validateDrawingDataSource(source: Content): void {
  const kind = source.kind
  const valid = kind === 'resource'
    ? Object.keys(source).every((key) => ['kind', 'code', 'mode', 'field', 'recordId'].includes(key))
      && sourceField(source.code)
      && inSet(source.mode, ['field', 'rows', 'count'])
      && (source.mode !== 'field' || (sourceField(source.field) && sourceText(source.recordId)))
    : kind === 'history'
      ? Object.keys(source).every((key) => ['kind', 'deviceId', 'key', 'windowMillis', 'limit'].includes(key))
        && sourceText(source.deviceId) && sourceText(source.key)
        && sourceInteger(source.windowMillis, 60_000, 2_678_400_000)
        && sourceInteger(source.limit, 1, 100)
      : false
  if (!valid) {
    throw platformError('validation', '数据来源的资源、字段、时间范围或条数不正确')
  }
}

// ---------------------------------------------------------------------------
// 引用集合与 validateDrawingReferences
// ---------------------------------------------------------------------------

/**
 * 图纸里带内联快照的图元实例（`drawingSymbolSnapshots`）。
 *
 * 「实例快照的 `code` 必须等于 `node.symbol`」是这条的唯一判据：两者不等时，
 * 前端按 `symbol` 查定义、按快照画图形，画面会画出**另一个**图元 —— 一个
 * 只在特定组合下复现的错，比画不出来难查得多。
 */
export function drawingSymbolSnapshots(content: Content): readonly Content[] {
  const drawing = drawingOf(content)
  if (drawing === null) {
    return []
  }
  const snapshots: Content[] = []
  for (const value of listOf(drawing.nodes) ?? []) {
    const node = asRecord(value, 'node')
    if (!hasKey(node, 'symbolSnapshot')) {
      continue
    }
    const snapshot = asRecord(node.symbolSnapshot, 'symbolSnapshot')
    if (snapshot.code !== node.symbol) {
      throw platformError('validation', '实例快照 code 必须等于 node.symbol')
    }
    snapshots.push(snapshot)
  }
  return snapshots
}

/**
 * 画面的全部引用校验（`validateDrawingReferences`）。
 *
 * 十一个校验器的**次序**照抄：符号快照 → FBD → 事件 → 接口取值 → 数据来源 →
 * 显示条件 → 属性规则 → 文本输出 → 几何动画 → 交互输入 → 装饰，最后才是三类
 * 「按 id/code 查表」的集合判定。
 *
 * 次序之所以是语义：先跑的形状类校验给出「你这个配置本身写错了」，
 * 后跑的集合类给出「你引用的东西不在了」。反过来会让「配置写错 + 引用也失效」
 * 报成后者，用户去修引用却仍然保存不了。
 *
 * 三条集合判定的**宽度**故意不同：
 *
 * | 判定 | 宽度 |
 * | --- | --- |
 * | 变量 | 只认**当前租户快照**里的 id（跨租户引用等于偷读别人点位） |
 * | 图元 | 只拦 `custom_*`：插件图元（`fbd-*` / `button-*` / `page-*`）由前端插件注册表提供，库里本来没有行 |
 * | 接口 | 全部按 code 拦（接口资产一定是库里的行） |
 */
export async function validateDrawingReferences(
  content: Content,
  assets: readonly ScadaAssetLike[],
): Promise<void> {
  const scene = content.industrialScene
  if (isRecord(scene) && Array.isArray(scene.equipment) && scene.equipment.some(item => isRecord(item) && item.symbol !== undefined)) {
    try {
      validateIndustrialScene(scene)
    } catch (error) {
      throw platformError('validation', `三维画面图元快照无效：${String(error)}`)
    }
  }
  // 与 `validateSymbolSnapshot` 同为异步：它内部的 `verify` 要回表核版本。
  // 这里**不传** `verify` —— Kotlin 同一处也不传：画面的版本核验在
  // `validateSnapshots(kind = "SCREEN")` 那一步做（错了会连着报两次同一句话）。
  for (const snapshot of drawingSymbolSnapshots(content)) {
    await validateSymbolSnapshot(snapshot)
  }
  validateDrawingFbd(content)
  validateDrawingEvents(content, assets)
  validateDrawingApiBindings(content)
  validateDrawingDataSources(content)
  validateDrawingVisibility(content)
  validateDrawingAppearanceRules(content)
  validateDrawingOutputs(content)
  validateDrawingAnimations(content)
  validateDrawingInputs(content)
  validateDrawingDecorations(content)
  const variables = new Set(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => asset.id))
  if (drawingVariables(content).some((id) => !variables.has(id))) {
    throw platformError('validation', '画面引用了不存在或不属于当前租户的变量')
  }
  const symbolCodes = new Set(assets.filter((asset) => asset.kind === 'SYMBOL').map((asset) => asset.code))
  // 插件图元由前端插件注册表提供，库里本来没有行；只有项目图元 custom_* 必须能在库里查到
  // —— 那是用户资产，缺了就是真的丢了。
  const missingSymbols = drawingSymbols(content)
    .filter((code) => code.startsWith(CUSTOM_SYMBOL_PREFIX) && !symbolCodes.has(code))
    .sort()
  if (missingSymbols.length > 0) {
    throw platformError('validation', `画面引用了不存在或不属于当前租户的图库图元：${missingSymbols.join(',')}`)
  }
  const apiCodes = new Set(assets.filter((asset) => asset.kind === 'API').map((asset) => asset.code))
  const missingApis = drawingApis(content).filter((code) => !apiCodes.has(code))
  if (missingApis.length > 0) {
    throw platformError('validation', `画面图元引用了不存在或不属于当前租户的接口：${missingApis.join(',')}`)
  }
}

// ---------------------------------------------------------------------------
// 图元源码包（ScadaSymbolSourcePackage.kt）
// ---------------------------------------------------------------------------

const SOURCE_PACKAGE_KEYS = new Set(['version', 'entry', 'dependencies', 'files'])
const SOURCE_FILE_KEYS = new Set(['path', 'content'])
const SOURCE_PATH_SEGMENT = /^[A-Za-z0-9_.-]+$/
const SOURCE_EXTENSIONS = new Set(['vue', 'ts', 'mts', 'tsx', 'jsx', 'html', 'js', 'mjs', 'css'])
const SOURCE_DEPENDENCIES = new Set(['vue', 'echarts'])
/** npm 包名（含 scope）。 */
const NPM_NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
/** 精确版本（`1.2.3` 或带预发布段），**不接受** `^` / `~` / `latest`。 */
const NPM_VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?$/

/**
 * 路径保留原文，不允许通过规范化掩盖越界、空段或重复文件。
 *
 * 不做 `path.normalize()`：`a/../b` 会被规范成 `b`，而那正是要拦的东西
 * （源码包解包到磁盘时 `..` 会写到包外）。
 */
function canonicalSourcePath(path: string): boolean {
  if (path.length > 240) {
    return false
  }
  return path.split('/').every((segment) => segment !== '.' && segment !== '..' && SOURCE_PATH_SEGMENT.test(segment))
}

/**
 * 图元源码包（Vue SFC + 依赖）的存储契约。
 *
 * 与 `canvas-kernel/template/source-package.mjs` 对齐：只校验存储契约，**不执行源码**。
 * 三条硬边界分别是体积（单文件 128 KiB / 总 768 KiB）、路径（无 `..`、扩展名白名单）、
 * 依赖（必须是精确版本，且 `vue` / `echarts` 用宿主单例 —— 让包自带一份 Vue 会
 * 在运行时出现两个实例，事件与响应式全断）。
 */
export function validateSymbolSourcePackage(value: unknown): void {
  if (!isRecord(value)) {
    throw platformError('validation', '图元源码包必须是对象')
  }
  const sourcePackage = value
  const keys = new Set(Object.keys(sourcePackage))
  keys.delete('npmDependencies')
  if (!sameMembers(keys, SOURCE_PACKAGE_KEYS) || sourcePackage.version !== 1) {
    throw platformError('validation', '图元源码包字段或版本无效')
  }
  const dependencies = listOf(sourcePackage.dependencies)
  if (dependencies === null) {
    throw platformError('validation', '源码包依赖必须是数组')
  }
  const dependencyCodes = dependencies.map((item) => textOf(item))
  if (
    dependencyCodes.some((item) => item === null || !SOURCE_DEPENDENCIES.has(item))
    || new Set(dependencyCodes).size !== dependencyCodes.length
    || !dependencyCodes.includes('vue')
  ) {
    throw platformError('validation', '源码包依赖只能是不重复的 vue、echarts，且必须包含 vue')
  }
  if (hasKey(sourcePackage, 'npmDependencies')) {
    if (!isRecord(sourcePackage.npmDependencies)) {
      throw platformError('validation', 'npmDependencies 必须为精确版本映射')
    }
    const npm = sourcePackage.npmDependencies
    const entries = Object.entries(npm)
    if (
      entries.length > 32
      || entries.some(([name, version]) => {
        if (!NPM_NAME.test(name) || name === 'vue' || name === 'echarts' || name.startsWith('@vue/')) {
          return true
        }
        return typeof version !== 'string' || !NPM_VERSION.test(version)
      })
    ) {
      throw platformError('validation', 'npm 依赖必须声明精确版本；Vue/ECharts 使用宿主单例')
    }
  }
  const files = listOf(sourcePackage.files)
  if (files === null) {
    throw platformError('validation', '源码包文件必须是数组')
  }
  if (files.length === 0 || files.length > 128) {
    throw platformError('validation', '源码包文件数必须为 1 至 128')
  }
  const paths = new Set<string>()
  let totalBytes = 0
  for (const fileValue of files) {
    if (!isRecord(fileValue)) {
      throw platformError('validation', '源码包文件必须是对象')
    }
    const file = fileValue
    if (!sameMembers(new Set(Object.keys(file)), SOURCE_FILE_KEYS)) {
      throw platformError('validation', '源码包文件字段无效')
    }
    const path = textOf(file.path)
    if (path === null) {
      throw platformError('validation', '源码包路径必须是文本')
    }
    const extension = path.slice(path.lastIndexOf('.') + 1)
    if (!canonicalSourcePath(path) || !SOURCE_EXTENSIONS.has(extension) || paths.has(path)) {
      throw platformError('validation', '源码包文件路径无效、扩展名不支持或路径重复')
    }
    paths.add(path)
    const content = textOf(file.content)
    if (content === null) {
      throw platformError('validation', '源码包文件内容必须是文本')
    }
    const fileBytes = utf8.encode(content).length
    totalBytes += fileBytes
    if (fileBytes > 128 * 1024 || totalBytes > 768 * 1024) {
      throw platformError('validation', '源码包超过单文件 128 KiB 或总源码 768 KiB 限额')
    }
  }
  const entry = textOf(sourcePackage.entry)
  if (entry === null) {
    throw platformError('validation', '源码包入口必须是文本')
  }
  if (!canonicalSourcePath(entry) || !entry.endsWith('.vue') || !paths.has(entry)) {
    throw platformError('validation', '源码包入口必须是文件集内的 Vue SFC')
  }
}
