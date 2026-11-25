// 图表图元的草稿模型：把「图表类型 + 示例数据」变成图元 content。
// 与模板 / HTML / SVG 并列，共用同一份部件协议；几何在 canvas-kernel 的
// template/chart-symbol.mjs，这里只做「编辑器状态 ↔ 资产 content」。
import {
    chartSymbolParts,
    chartSymbolSvg,
    normalizeChartSpec
} from '@studio/common/components/canvas-kernel/frontend/template/chart-symbol.mjs'
import { svgSymbolParts } from '@studio/common/components/canvas-kernel/frontend/template/svg-symbol.mjs'

export { normalizeChartSpec }

/** 五种图表的起步示例：打开就能看到形状，数据换成接口取值即可。 */
export const CHART_PRESETS = {
    LINE: { kind: 'LINE', label: '趋势', decimals: 1, data: [12, 18, 15, 24, 21, 30] },
    BAR: {
        kind: 'BAR',
        label: '分类',
        decimals: 1,
        data: [
            { label: 'A', value: 12 },
            { label: 'B', value: 20 },
            { label: 'C', value: 8 }
        ]
    },
    PIE: {
        kind: 'PIE',
        label: '占比',
        decimals: 1,
        data: [
            { label: '运行', value: 60 },
            { label: '停机', value: 25 },
            { label: '告警', value: 15 }
        ]
    },
    GAUGE: { kind: 'GAUGE', label: '液位', unit: '%', decimals: 1, min: 0, max: 100, data: [42] },
    RADAR: {
        kind: 'RADAR',
        label: '指标',
        decimals: 1,
        data: [
            { label: '压力', value: 0.6 },
            { label: '流量', value: 0.8 },
            { label: '温度', value: 0.4 }
        ]
    }
}

export function emptyChartSpec(kind = 'LINE') {
    return { ...CHART_PRESETS[kind] ?? CHART_PRESETS.LINE }
}

/** 声明 + 尺寸 → 预览部件；数据可以是接口取值，用同一个函数重新生成。 */
export function chartPreview(spec, width = 320, height = 180, data) {
    const normalized = normalizeChartSpec(spec)
    return chartSymbolParts(normalized, width, height, data)
}

/** 声明 → 图元 content；parts 是设计态快照，chart 声明保留给运行态重算。 */
export function symbolContentFromChart(input) {
    const spec = normalizeChartSpec(input?.spec)
    const width = input?.width ?? 320
    const height = input?.height ?? 180
    const { parts } = svgSymbolParts(chartSymbolSvg(spec, width, height), { width, height })
    if (!parts.length) throw new Error('图表没有生成任何图形：请检查类型与示例数据')
    return {
        category: input?.category,
        width,
        height,
        parts,
        ports: input?.ports ?? [],
        signals: input?.signals ?? [],
        chart: spec
    }
}
