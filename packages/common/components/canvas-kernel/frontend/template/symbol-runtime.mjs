// 模板图元的运行态解析：数据库里的图元保存「模板源码 + 参数默认值」，
// 画布上的每个节点用节点 config 覆盖参数后再求值，因此同一份图元拖两次可以有不同外观。
// 纯函数：不读 DOM、不写文档；求值失败时退回已保存的静态 parts，绝不让画布整块报错。
//
// 两种定义写法：`template` 求值成 SVG parts（画布直接画），`html` 求值成 HTML 片段
// （宿主排版后截快照）。二者共用同一份参数与节点覆盖，选择一个即可，不允许同时存在。

import { compileSymbolTemplate, renderSymbolParts, symbolTemplateContextRefs } from './symbol-template.mjs'
import { chartSymbolParts } from './chart-symbol.mjs'
import {
  HTML_SYMBOL_RUNTIME_DEFAULTS,
  evaluateHtmlSymbolScript,
  renderHtmlSymbol,
  sanitizeHtmlSymbol,
  sanitizeHtmlSymbolLive
} from './html-symbol.mjs'

/** 参数 + 节点配置 → 模板作用域；节点没写的参数用图元默认值。 */
export function templateScope(symbol, config) {
  const scope = {}
  for (const parameter of symbol?.template?.parameters ?? []) {
    if (parameter?.name) scope[parameter.name] = parameter.value
  }
  for (const parameter of symbol?.html?.parameters ?? []) {
    if (parameter?.name && scope[parameter.name] === undefined) scope[parameter.name] = parameter.value
  }
  for (const [key, value] of Object.entries(config ?? {})) {
    if (value !== undefined) scope[key] = value
  }
  return scope
}

/**
 * 运行期只读字段：模板可以直接用 value / state / label，不必先把读数复制成参数。
 * 这些名字由内核保留；参数表里同名项会被运行期值覆盖，避免出现两份真相。
 */
export const RUNTIME_SCOPE_KEYS = ['value', 'quality', 'state', 'label', 'fillFraction']

/** 模板里 `ctx.标识` 的引用列表；图元没有写 `ctx.x` 时不产生任何额外依赖。 */
export function templateContextRefs(symbol) {
  const source = symbol?.template?.source
  if (typeof source !== 'string' || !source.trim()) return []
  try {
    return symbolTemplateContextRefs(compileSymbolTemplate(source))
  } catch {
    return []
  }
}

function runtimeScope(symbol, config, runtime) {
  const scope = templateScope(symbol, config)
  for (const key of RUNTIME_SCOPE_KEYS) {
    const value = runtime?.[key]
    if (value !== undefined) scope[key] = value
  }
  // 接口取值脚本产出的派生变量：宿主按节点算好后随运行值一起传进来，
  // 模板/HTML 里直接写 {{ 变量名 }} 就能用，不需要再声明参数。
  if (runtime?.variables && typeof runtime.variables === 'object') {
    for (const [key, value] of Object.entries(runtime.variables)) {
      if (key && !(key in scope)) scope[key] = value
    }
  }
  // 运行态 ctx：图元模板里写 `ctx.温度` 直接读到宿主推送的变量/函数快照。
  // 设计态没有 runtimeContext：ctx 仍然存在（空对象），模板可以先写 `ctx.温度 ?? 0` 直接拿到图元。
  scope.ctx = runtime?.runtimeContext && typeof runtime.runtimeContext === 'object'
    ? runtime.runtimeContext
    : {}
  return scope
}

/**
 * 模板 → 该节点应显示的 parts。没有模板的图元直接返回静态 parts；
 * 模板求值失败（历史数据、参数类型不对）时同样退回静态 parts，并标记 failed 供宿主提示。
 */
export function resolveSymbolParts(symbol, config, runtime) {
  // 图表图元：数据来自接口/点位读数（runtime.value），设计态退回图元自带的示例数据。
  // 与模板、HTML 一样只走一条求值入口，画布/缩略图/导出不会各画一套。
  if (symbol?.chart) {
    const data = runtime?.value
    try {
      return { parts: chartSymbolParts(symbol.chart, symbol.width, symbol.height, data), failed: false }
    } catch {
      return { parts: symbol?.parts ?? [], failed: true }
    }
  }
  const source = symbol?.template?.source
  if (typeof source !== 'string' || !source.trim()) {
    return { parts: symbol?.parts ?? [], failed: false }
  }
  try {
    const parts = renderSymbolParts(compileSymbolTemplate(source), runtimeScope(symbol, config, runtime))
    return parts.length ? { parts, failed: false } : { parts: symbol?.parts ?? [], failed: true }
  } catch {
    return { parts: symbol?.parts ?? [], failed: true }
  }
}

/**
 * 图元源码里有没有脚本块。
 *
 * 「有脚本」是走实时 iframe 的唯一判据：静态快照路径会把 `<script>` 清掉，
 * 作者写了脚本却看不到任何效果（而且是静默的），所以这里必须能提前分辨。
 * 只看源码文本，不求值、不解析 JS——判定应该便宜且不依赖作者的代码能跑通。
 */
export function hasHtmlScript(symbol) {
  return /<script\b/i.test(String(symbol?.html?.source ?? ''))
}

/**
 * 设计态要不要用实时 iframe 渲染这个 HTML 图元。
 *
 * 判据是「源码里带着 Vue 组件的活体」：单文件 Vue 存 `html.vueSource`，
 * 多文件源码包存 `html.sourcePackage`。两者都意味着真实外观只在浏览上下文里
 * 跑得出来（组件挂载 + 运行时脚本），静态快照只会得到空壳。
 * 与 catalog.mjs 的 `liveVue` 校验判据保持同源：那边接受 `sourcePackage`，
 * 这里也必须接受，否则「保存得进、画布画不出」。
 */
export function isLiveVueSymbol(symbol) {
  return Boolean(symbol?.html?.vueSource || symbol?.html?.sourcePackage)
}

/** 图元是不是 HTML 图元：有 html.source 才算，空串按没有处理。 */
export function isHtmlSymbol(symbol) {
  return typeof symbol?.html?.source === 'string' && Boolean(symbol.html.source.trim())
}

/**
 * HTML 图元 → 该节点应渲染的 HTML 片段。失败返回空串并标记 failed，
 * 宿主据此回退到静态 parts（缩略图/导出仍可用），不让在制画面出现空白。
 *
 * `options.keepScripts` 是实时文档（沙箱 iframe）用的：静态快照必须把脚本清掉，
 * 否则「一张图片里的脚本」既跑不了、又会把正文当成可见文字排出来；而实时文档正好相反，
 * 脚本是它存在的理由。两条路径共用同一份插值与白名单，只有脚本这一处不同。
 */
export function resolveSymbolHtml(symbol, config, runtime, options) {
  if (!isHtmlSymbol(symbol)) return { html: '', failed: false }
  try {
    const scope = runtimeScope(symbol, config, runtime)
    // 设计态或未绑定节点没有读数：用缺省值补齐运行变量，避免 `{{ value }}` 整块失败。
    for (const [key, value] of Object.entries(HTML_SYMBOL_RUNTIME_DEFAULTS)) {
      if (scope[key] === undefined) scope[key] = value
    }
    // 取值脚本先算出派生变量，再交给 HTML 插值；脚本出错按失败回退静态 parts。
    if (typeof symbol.html.script === 'string' && symbol.html.script.trim()) {
      Object.assign(scope, evaluateHtmlSymbolScript(symbol.html.script, scope))
    }
    // 尺寸只影响「裸 SVG 片段」的兜底 viewBox：算得出包围盒时与尺寸无关。
    const box = { width: symbol.width ?? 128, height: symbol.height ?? 128 }
    const rendered = renderHtmlSymbol(symbol.html.source, scope, box)
    if (options?.keepScripts) {
      const live = sanitizeHtmlSymbolLive(rendered)
      return {
        html: live.html,
        failed: false,
        scripts: live.scripts,
        externalScripts: live.externalScripts
      }
    }
    return { html: sanitizeHtmlSymbol(rendered, box), failed: false }
  } catch {
    return { html: '', failed: true }
  }
}

/**
 * 模板变量 → 画布属性面板的 schema。模板里写 `{{ label }}` 就自动得到「标题」输入框，
 * 不需要另写一份 props 声明，也不存在第二套参数定义。
 */
export function templateProperties(symbol) {
  const parameters = [
    ...(symbol?.template?.parameters ?? []),
    ...(symbol?.html?.parameters ?? []).filter(
      (parameter) => !(symbol?.template?.parameters ?? []).some((known) => known?.name === parameter?.name)
    )
  ]
  // 图元可以用 `properties` 声明参数的中文名等面板元数据；参数名只是变量标识符，不该直接当标签显示。
  const declared = new Map(
    (Array.isArray(symbol?.properties) ? symbol.properties : [])
      .filter((item) => item && typeof item.key === 'string')
      .map((item) => [item.key, item])
  )
  return parameters
    .filter((parameter) => typeof parameter?.name === 'string' && parameter.name)
    .map((parameter) => {
      const kind =
        parameter.type === 'boolean' ? 'boolean' : parameter.type === 'string' ? 'text' : parameter.type === 'array' ? 'json' : 'number'
      const extra = declared.get(parameter.name)
      return {
        ...(extra ?? {}),
        key: parameter.name,
        label: extra?.label ?? parameter.name,
        kind: extra?.kind ?? kind,
        default: extra?.default !== undefined ? extra.default : parameter.value
      }
    })
}
