import { validateSourcePackage } from '@studio/common/components/canvas-kernel/frontend/template/source-package.mjs'
// HTML 图元的草稿模型：把一段 HTML+CSS 变成图元 content。
// 与「模板」模式并列，共用同一份参数表与表达式求值；HTML 求值、清洗与快照都在
// canvas-kernel 的 template/html-symbol.mjs，这里只做「编辑器状态 ↔ 资产 content」。
import {
    HTML_SYMBOL_RUNTIME_VARIABLES,
    HTML_SYMBOL_SAMPLE_VALUES,
    evaluateHtmlSymbolScript,
    htmlScriptLocalNames,
    htmlSymbolSavable,
    htmlSymbolVariables,
    htmlSymbolVisible,
    htmlSymbolWarnings,
    renderHtmlSymbol,
    sanitizeHtmlSymbolLive
} from '@studio/common/components/canvas-kernel/frontend/template/html-symbol.mjs'
import { guessParameter } from './symbol-template-model.mjs'

/**
 * 新 HTML 图元的起步源码：一个卡片 + 随 level 变宽的进度条 + 标题。
 * 直接用 CSS 变量取色，切主题或节点状态时无需改源码。
 */
export const HTML_STARTER_TEMPLATE = `<div style="width:100%;height:100%;border:2px solid var(--sym-outline);
  border-radius:12px;background:var(--sym-body);color:var(--sym-outline);padding:8px;
  display:flex;flex-direction:column;justify-content:space-between;font-size:13px">
  <span>{{ label }}</span>
  <div style="height:10px;border:1px solid var(--sym-outline);border-radius:5px;overflow:hidden">
    <div style="height:100%;width:{{ level > 100 ? 100 : level }}%;background:var(--sym-accent)"></div>
  </div>
</div>`

/** HTML 图元仍要存一份静态 parts：校验、SVG 导出与老宿主都按它兜底。 */
export function htmlPlaceholderParts(width = 128, height = 128) {
    return [
        {
            id: 'html_frame',
            d: `M0 0H${width}V${height}H0Z`,
            fill: 'none',
            stroke: 'none',
            strokeWidth: 0
        }
    ]
}

/**
 * 源码里的变量 → 参数表；保留同名旧参数的值与类型。
 * `value / state / label / quality / fillFraction` 由运行期直接注入，
 * 不生成参数，作者写 `{{ value > 80 }}` 这类自定义取值逻辑即可。
 */
export function htmlParameters(source, previous = [], script = '') {
    const runtime = new Set(HTML_SYMBOL_RUNTIME_VARIABLES)
    const derived = new Set(htmlScriptLocalNames(script))
    const names = htmlSymbolVariables(String(source ?? ''))
        .map((entry) => entry.name)
        .filter((name) => !runtime.has(name) && !derived.has(name))
    const known = new Map((previous ?? []).map((entry) => [entry.name, entry]))
    return names.map((name) => {
        const saved = known.get(name)
        return saved ? { name, type: saved.type ?? 'number', value: saved.value } : { name, ...guessParameter(name) }
    })
}

/** 按当前参数与样例运行值渲染一次；语法或表达式错误原样抛出，编辑器显示行列。 */
export function htmlPreview(source, parameters, runtime = {}, script = '', size = {}) {
    const scope = {
        ...HTML_SYMBOL_SAMPLE_VALUES,
        ...parameterScope(parameters),
        ...runtime
    }
    const values = evaluateHtmlSymbolScript(script, scope)
    // 尺寸只影响「裸 SVG 片段」的兜底 viewBox，正常 HTML 与之无关。
    const box = { width: size.width ?? 128, height: size.height ?? 128 }
    return sanitizeHtmlSymbolLive(renderHtmlSymbol(source, { ...scope, ...values }, box)).html
}

/**
 * 静态排版的必然空框提示（canvas / 表单控件 / 插槽）：清洗能过，但画出来是空的。
 * 编辑器据此在源码下方给可执行建议，不阻塞保存——作者可能确实只要静态外观。
 */
export function htmlWarnings(source) {
    try {
        return htmlSymbolWarnings(source)
    } catch {
        return []
    }
}

/** 源码 + 参数 → 图元 content；parts 只是静态兜底，真实外观由 html 决定。 */
export function symbolContentFromHtml(input) {
    const source = String(input?.source ?? '')
    const runtime = new Set(HTML_SYMBOL_RUNTIME_VARIABLES)
    const parameters = (input?.parameters ?? [])
        .filter((entry) => !runtime.has(entry.name))
        .map(({ name, type, value }) => ({ name, type, value }))
    const script = typeof input?.script === 'string' ? input.script : ''
    const derived = new Set(htmlScriptLocalNames(script))
    const scope = { ...HTML_SYMBOL_SAMPLE_VALUES, ...parameterScope(parameters) }
    const width = input?.width ?? 128
    const height = input?.height ?? 128
    const box = { width, height }
    const rendered = renderHtmlSymbol(source, { ...scope, ...evaluateHtmlSymbolScript(script, scope) }, box)
    // 有脚本的图元由 iframe 实时文档显示，静态快照只是缩略图兜底：快照清洗失败
    // （例如引用了远程样式）不能拦住保存，否则「HTML + 脚本 + 远程图片」存不进去。
    // 没有脚本时快照是唯一的显示路径，必须真的画得出东西。
    const saved = htmlSymbolSavable(rendered, box)
    if (saved.error) throw saved.error
    if (!saved.live && !htmlSymbolVisible(saved.html)) throw new Error('HTML 图元没有可见内容')
    const html = saved.html
    const content = {
        category: input?.category,
        width,
        height,
        parts: htmlPlaceholderParts(width, height),
        ports: input?.ports ?? [],
        signals: input?.signals ?? [],
        html: {
            source,
            ...(input?.vueSource ? { vueSource: input.vueSource } : {}),
            ...(input?.sourcePackage ? { sourcePackage: validateSourcePackage(input.sourcePackage) } : {}),
            parameters: parameters.filter((entry) => !derived.has(entry.name)),
            ...(script.trim() ? { script } : {})
        }
    }
    if (input?.sourcePackage && new TextEncoder().encode(JSON.stringify(content)).length > 4 * 1024 * 1024) {
        throw new Error('源码包与编译结果的总资产大小超过 4 MiB，请缩减源码或产物后重试')
    }
    return content
}

/** 从已保存 content 还原编辑器状态；非 HTML 图元返回空源码，不伪造。 */
export function htmlStateFromContent(content) {
    const html = content?.html
    return {
        source: typeof html?.source === 'string' ? html.source : '',
        script: typeof html?.script === 'string' ? html.script : '',
        ...(html?.sourcePackage ? { sourcePackage: JSON.parse(JSON.stringify(html.sourcePackage)) } : {}),
        parameters: Array.isArray(html?.parameters)
            ? html.parameters.map(({ name, type, value }) => ({ name, type, value }))
            : []
    }
}

function parameterScope(parameters) {
    return Object.fromEntries((parameters ?? []).map((entry) => [entry.name, entry.value]))
}
