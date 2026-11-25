// 图元模板的草稿模型：把模板源码变成「参数表 + parts」，再组装成图元 content。
// 纯数据，不碰 DOM；真正的语法与求值在 canvas-kernel 的 symbol-template 里。
import {
    compileSymbolTemplate,
    renderSymbolParts,
    symbolTemplateVariables
} from '@studio/common/components/canvas-kernel/frontend/template/symbol-template.mjs'

/** 与 JVM 的 SYMBOL_PALETTE 保持一致；图元只存调色板 token，不存任意色值。 */
export const PALETTE_TOKENS = ['none', 'body', 'outline', 'muted', 'accent', 'accentDim', 'warm']

/**
 * 新图元的起步模板：一个面板 + 一条随 level 变化的进度条 + 标题。
 * 外层 <template> 只是 SFC 风格的透明容器（坐标仍按图元 128×128），
 * 让写惯了 Vue 的人一眼看出这是模板而不是裸 SVG。
 */
export const STARTER_TEMPLATE = `<template>
  <rect x="8" y="8" width="112" height="112" rx="12" fill="body" stroke="outline" stroke-width="2"/>
  <rect x="24" y="88" width="80" height="10" rx="5" fill="none" stroke="outline" stroke-width="1"/>
  <rect x="24" y="88" :width="80 * level / 100" height="10" rx="5" fill="accent" v-if="level < 80"/>
  <rect x="24" y="88" :width="80 * level / 100" height="10" rx="5" fill="warm" v-else/>
  <text x="64" y="70" font-size="14" fill="outline">{{ label }}</text>
</template>`

const TEXT_NAMES = /label|text|name|unit|caption|title/i
const FLAG_NAMES = /^(is|has|show|enable|visible|alarm|active|running|online|on)/i

/** 变量名 → 参数类型与默认值；已有参数由调用方保留，不覆盖用户改过的值。 */
export function guessParameter(name) {
    if (TEXT_NAMES.test(name)) return { type: 'string', value: '' }
    if (FLAG_NAMES.test(name)) return { type: 'boolean', value: false }
    return { type: 'number', value: 0 }
}

/** 模板里的自由变量 → 参数表；按首次出现排序，保留同名旧参数的值与类型。 */
export function templateParameters(source, previous = []) {
    const names = symbolTemplateVariables(compileSymbolTemplate(source)).map((entry) => entry.name)
    const known = new Map((previous ?? []).map((entry) => [entry.name, entry]))
    return names.map((name) => {
        const saved = known.get(name)
        return saved
            ? { name, type: saved.type ?? 'number', value: saved.value }
            : { name, ...guessParameter(name) }
    })
}

export function parameterScope(parameters) {
    return Object.fromEntries((parameters ?? []).map((entry) => [entry.name, entry.value]))
}

/** 按当前参数求值；语法或表达式错误原样抛出，由编辑器显示行列。 */
export function templateParts(source, parameters) {
    return renderSymbolParts(compileSymbolTemplate(source), parameterScope(parameters))
}

/** 图元只接受调色板 token；提前给出可读的提示，而不是等到落库报「路径部件无效」。 */
export function assertPaletteParts(parts) {
    for (const part of parts) {
        for (const key of ['fill', 'stroke']) {
            const value = part[key]
            if (value !== undefined && !PALETTE_TOKENS.includes(value)) {
                throw new Error(`颜色只接受调色板 ${PALETTE_TOKENS.join(' / ')}，当前为 ${value}`)
            }
        }
    }
}

/** 模板 + 参数 → 图元 content；parts 是默认参数下的静态表示，供图库与导出使用。 */
export function symbolContentFromTemplate(input) {
    const parameters = (input.parameters ?? []).map(({ name, type, value }) => ({ name, type, value }))
    const parts = templateParts(input.source, parameters)
    if (parts.length === 0) throw new Error('模板没有生成任何部件')
    assertPaletteParts(parts)
    return {
        category: input.category,
        width: input.width ?? 128,
        height: input.height ?? 128,
        parts,
        ports: input.ports ?? [],
        signals: input.signals ?? [],
        template: { source: input.source, parameters }
    }
}

/** 从已保存的 content 还原编辑器状态；老图元没有 template 时给空白，不伪造。 */
export function templateStateFromContent(content) {
    const template = content?.template
    return {
        source: typeof template?.source === 'string' ? template.source : '',
        parameters: Array.isArray(template?.parameters)
            ? template.parameters.map(({ name, type, value }) => ({ name, type, value }))
            : []
    }
}
