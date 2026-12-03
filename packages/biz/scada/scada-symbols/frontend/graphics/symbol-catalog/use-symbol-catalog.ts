// 组件库的数据层：把「内置插件图元 + 租户已保存图元」收敛成一份可浏览的条目表，
// 并按需算出每个条目的最小可用 SFC 源码。
//
// 组件只负责布局；筛选、排序、配方识别与源码生成都留在这里，
// 与图元工坊的编辑/保存链路共用同一份 `symbolRecipePackage`，不产生第二套导出规则。
import { validateSymbolDefinition, type SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { computed, reactive, ref, watch } from 'vue'
import { symbolRecipePackage } from '../symbol-editor/symbol-sfc-recipe.mjs'

/**
 * 图元的配方种类。
 *
 * 与 `symbolContentFromDraft` 的落库优先级一致：组件 > 图表 > 源码 > 模板 > 静态。
 * 组件库按它给条目打标签，让人一眼看出"这个图元是靠什么画出来的"。
 */
export type SymbolRecipeKind = 'component' | 'chart' | 'html' | 'template' | 'static'

/** 条目来源：内置插件图元只读，租户图元可在图元工坊里改。 */
export type SymbolOrigin = 'builtin' | 'tenant'

export interface SymbolCatalogEntry {
    /** 在画布 catalog 里的图元标识；内置图元是插件里的 `id`。 */
    code: string
    name: string
    category: string
    width: number
    height: number
    origin: SymbolOrigin
    recipe: SymbolRecipeKind
    /** 图元声明的参数个数；模板与 HTML 才有。 */
    parameterCount: number
    /** 归一化后的定义，直接喂给预览与导出。 */
    definition: SymbolDefinition
    /** 内置图元的插件标识；租户图元为空。 */
    plugin: string
    /** 租户图元的资产主键；内置图元为空。 */
    assetId: string
}

/**
 * 插件图元的形状：`{ id, name, category, width, height, parts, template?, ... }`。
 *
 * `symbols` 收 `readonly unknown[]` 而不是 `Record<string, unknown>[]`：真实来源是
 * `CanvasPlugin`（它的 `symbols` 是声明好的 `SymbolPlugin[]` 接口）。接口没有隐式索引签名，
 * 所以 `SymbolPlugin[]` **不能**赋给 `Record<string, unknown>[]`（TS2322，报在这里而不是
 * 在调用点，症状是「图库页面根本编译不过」）。这里按「未知形状」收下，逐条在循环里
 * 用 `asRecord` 收窄 —— 与它本来就在做的运行期形状检查同一口径。
 */
export interface SymbolPluginLike {
    id?: string
    symbols?: readonly unknown[]
}

/** 把一条未知值收成可读属性表；非对象返回 `null`（跳过，与「脏图元跳过」同一策略）。 */
export function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

/** 列表筛选条件；空串表示不筛。 */
export interface SymbolCatalogFilter {
    keyword: string
    category: string
    origin: '' | SymbolOrigin
    recipe: '' | SymbolRecipeKind
}

export const RECIPE_LABELS: Record<SymbolRecipeKind, string> = {
    component: '组件',
    chart: '图表',
    html: '源码',
    template: '模板',
    static: '静态'
}

export const ORIGIN_LABELS: Record<SymbolOrigin, string> = {
    builtin: '内置',
    tenant: '租户'
}

/** 从图元定义识别配方种类；顺序即落库优先级，不能随意调换。 */
export function recipeKindOf(symbol: Record<string, unknown> | null | undefined): SymbolRecipeKind {
    if (!symbol || typeof symbol !== 'object') return 'static'
    if (symbol.component && typeof symbol.component === 'object') return 'component'
    if (symbol.chart && typeof symbol.chart === 'object') return 'chart'
    const html = symbol.html as { source?: unknown; vueSource?: unknown; sourcePackage?: unknown } | undefined
    if (html && (typeof html.source === 'string' || typeof html.vueSource === 'string' || html.sourcePackage)) {
        return 'html'
    }
    const template = symbol.template as { source?: unknown } | undefined
    if (template && typeof template.source === 'string' && template.source.trim()) return 'template'
    return 'static'
}

/** 图元参数个数：模板看 `template.parameters`，HTML 看 `html.parameters`。 */
export function parameterCountOf(symbol: Record<string, unknown> | null | undefined): number {
    const template = (symbol?.template as { parameters?: unknown } | undefined)?.parameters
    if (Array.isArray(template)) return template.length
    const html = (symbol?.html as { parameters?: unknown } | undefined)?.parameters
    return Array.isArray(html) ? html.length : 0
}

/**
 * 插件清单 → 条目表。
 *
 * 插件里的图元用 `id` 而不是 `code`（那是画布注册表的字段），这里补齐 `code`
 * 让人一眼看出「画布上的 catalog 标识就是这个 id」。
 */
export function catalogFromPlugins(plugins: readonly SymbolPluginLike[]): SymbolCatalogEntry[] {
    const entries: SymbolCatalogEntry[] = []
    const seen = new Set<string>()
    for (const plugin of plugins ?? []) {
        const pluginId = typeof plugin?.id === 'string' ? plugin.id : ''
        for (const item of plugin?.symbols ?? []) {
            const raw = asRecord(item)
            if (!raw) continue
            const code = typeof raw.id === 'string' ? raw.id : ''
            // 插件标识重复会在画布注册期抛错；组件库只做展示，跳过重复条目而不是整页失败。
            if (!code || seen.has(code)) continue
            seen.add(code)
            const definition = asDefinition({ ...raw, code, name: raw.name ?? code })
            entries.push({
                code,
                name: definition.name ?? code,
                category: definition.category,
                width: definition.width,
                height: definition.height,
                origin: 'builtin',
                recipe: recipeKindOf(raw),
                parameterCount: parameterCountOf(raw),
                definition,
                plugin: pluginId,
                assetId: ''
            })
        }
    }
    return entries.sort(compareEntries)
}

/**
 * 租户图元资产 → `{ entries, rejected }`。
 *
 * 内容不合法的资产跳过并记进 `rejected`（如"分类为空""部件超限"这类历史脏数据）。
 * 返回一个对象而不是"条目数组 + 出参数组"：两条派生结果来自同一次解析，
 * 页面上就不必为了拿诊断信息再解析一遍。
 */
export function catalogFromAssets(assets: readonly ScadaResource[]): {
    entries: SymbolCatalogEntry[]
    rejected: string[]
} {
    const entries: SymbolCatalogEntry[] = []
    const rejected: string[] = []
    for (const asset of assets ?? []) {
        if (asset?.kind !== 'SYMBOL') continue
        try {
            const definition = validateSymbolDefinition({
                code: asset.code,
                name: asset.name,
                ...(asset.content ?? {})
            })
            entries.push({
                code: definition.code,
                name: definition.name ?? definition.code,
                category: definition.category,
                width: definition.width,
                height: definition.height,
                origin: 'tenant',
                recipe: recipeKindOf(asset.content),
                parameterCount: parameterCountOf(asset.content),
                definition,
                plugin: '',
                assetId: asset.id
            })
        } catch (cause) {
            // 库里的历史数据可能停在旧协议上；组件库不该因为一条坏数据整页空白。
            rejected.push(`${asset.code}：${cause instanceof Error ? cause.message : String(cause)}`)
        }
    }
    return { entries: entries.sort(compareEntries), rejected }
}

/**
 * 插件图元 → 严格定义。
 *
 * 插件里的几何是"宽松形状"（颜色是任意十六进制、parts 可能超过协议上限），
 * 而 `validateSymbolDefinition` 是按**落库协议**校验的。组件库既要能预览内置图元，
 * 又不能因为校验失败而让 297 条全部消失，所以校验失败时退回形状收敛后的定义：
 * 只保留渲染与导出真正读的字段，不伪造通过校验。
 */
function asDefinition(raw: Record<string, unknown>): SymbolDefinition {
    try {
        return validateSymbolDefinition(raw)
    } catch {
        return {
            code: String(raw.code ?? ''),
            ...(raw.name === undefined ? {} : { name: String(raw.name) }),
            category: typeof raw.category === 'string' && raw.category ? raw.category : '未分类',
            width: Number(raw.width) || 128,
            height: Number(raw.height) || 128,
            parts: Array.isArray(raw.parts) ? (raw.parts as SymbolDefinition['parts']) : [],
            ports: Array.isArray(raw.ports) ? (raw.ports as SymbolDefinition['ports']) : [],
            signals: Array.isArray(raw.signals) ? (raw.signals as string[]) : [],
            ...(raw.template && typeof raw.template === 'object'
                ? { template: raw.template as SymbolDefinition['template'] }
                : {}),
            ...(raw.html && typeof raw.html === 'object' ? { html: raw.html as SymbolDefinition['html'] } : {}),
            ...(raw.chart && typeof raw.chart === 'object'
                ? { chart: raw.chart as SymbolDefinition['chart'] }
                : {}),
            ...(raw.component && typeof raw.component === 'object'
                ? { component: raw.component as SymbolDefinition['component'] }
                : {})
        } as SymbolDefinition
    }
}

/** 排序：先按分类（中文按 Unicode 码位稳定排序），再按名称，最后按标识。 */
function compareEntries(left: SymbolCatalogEntry, right: SymbolCatalogEntry): number {
    return (
        left.category.localeCompare(right.category, 'zh-Hans-CN') ||
        left.name.localeCompare(right.name, 'zh-Hans-CN') ||
        left.code.localeCompare(right.code)
    )
}

/** 分类树：`{ category, count }`，按分类名排序；空分类不出现。 */
export function categoriesOf(entries: readonly SymbolCatalogEntry[]): { category: string; count: number }[] {
    const counts = new Map<string, number>()
    for (const entry of entries) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1)
    return [...counts]
        .map(([category, count]) => ({ category, count }))
        .sort((left, right) => left.category.localeCompare(right.category, 'zh-Hans-CN'))
}

/** 关键词匹配：标识、名称、分类三处任一命中即可，忽略大小写与首尾空白。 */
function matchesKeyword(entry: SymbolCatalogEntry, keyword: string): boolean {
    const needle = keyword.trim().toLowerCase()
    if (!needle) return true
    return (
        entry.code.toLowerCase().includes(needle) ||
        entry.name.toLowerCase().includes(needle) ||
        entry.category.toLowerCase().includes(needle)
    )
}

export function filterEntries(
    entries: readonly SymbolCatalogEntry[],
    filter: SymbolCatalogFilter
): SymbolCatalogEntry[] {
    return entries.filter(
        (entry) =>
            (!filter.category || entry.category === filter.category) &&
            (!filter.origin || entry.origin === filter.origin) &&
            (!filter.recipe || entry.recipe === filter.recipe) &&
            matchesKeyword(entry, filter.keyword)
    )
}

/**
 * 条目的最小可用源码。
 *
 * **不缓存**：一个条目的产物只有几百字节到几 KB，而缓存要为 297 条各存一份字符串、
 * 还要在切换格式时失效。点了才算是更简单也更省内存的选择。
 */
export function recipeOf(entry: SymbolCatalogEntry | null | undefined) {
    if (!entry) return { ok: false as const, error: '', source: '' }
    try {
        const pkg = symbolRecipePackage(entry.definition)
        const file = pkg.files.find((item) => item.path === pkg.entry) ?? pkg.files[0]
        return { ok: true as const, error: '', source: file?.content ?? '', package: pkg }
    } catch (cause) {
        return { ok: false as const, error: cause instanceof Error ? cause.message : String(cause), source: '' }
    }
}

// 预览不在这一层实现：`SymbolPreview.vue` 是画布、图库与组件库共用的**唯一**渲染入口，
// 它已经按 code + catalog 处理了模板求值、HTML 快照、图表重算与组件回退。
// 在这里再写一份 `previewPartsOf` 只会让"组件库看到的"和"画布上看到的"慢慢分叉。

export interface SymbolCatalogIo {
    /** 内置插件清单；宿主已在别处装配好，这里不重复 import 一遍。 */
    plugins: () => readonly SymbolPluginLike[]
    /** 租户图元资产；可为空（未登录或未取数）。 */
    assets?: () => readonly ScadaResource[]
}

/**
 * 组件库状态。
 *
 * `warehouse` 汇总内置与租户两份来源；筛选是纯计算，不做二次取数。
 * 没有任何异步请求：内置图元来自构建期插件，租户图元由宿主注入。
 */
export function useSymbolCatalog(io: SymbolCatalogIo) {
    // 内置与租户两份来源在同一个 computed 里合并：分辨率（分类计数、筛选、选中项）
    // 全都从这份结果派生，不会出现"列表已更新、诊断还停在上一次"的两份状态。
    const merged = computed(() => {
        const tenant = catalogFromAssets(io.assets?.() ?? [])
        return {
            entries: [...catalogFromPlugins(io.plugins()), ...tenant.entries],
            rejected: tenant.rejected
        }
    })
    const entries = computed(() => merged.value.entries)
    const rejected = computed(() => merged.value.rejected)
    const filter = reactive<SymbolCatalogFilter>({ keyword: '', category: '', origin: '', recipe: '' })
    const visible = computed(() => filterEntries(entries.value, filter))
    const categories = computed(() => categoriesOf(entries.value))
    const selectedCode = ref('')
    const selected = computed(
        () => visible.value.find((entry) => entry.code === selectedCode.value) ?? visible.value[0] ?? null
    )

    // 筛选变化后选中项可能被筛掉：跟随到可见列表的第一条，避免右栏停在看不见的条目上。
    watch(
        () => visible.value.map((entry) => entry.code).join('\u0000'),
        () => {
            if (!visible.value.some((entry) => entry.code === selectedCode.value)) {
                selectedCode.value = visible.value[0]?.code ?? ''
            }
        },
        { immediate: true }
    )

    const summary = computed(() => ({
        total: entries.value.length,
        builtin: entries.value.filter((entry) => entry.origin === 'builtin').length,
        tenant: entries.value.filter((entry) => entry.origin === 'tenant').length,
        visible: visible.value.length
    }))

    function select(code: string) {
        selectedCode.value = code
    }

    function reset() {
        filter.keyword = ''
        filter.category = ''
        filter.origin = ''
        filter.recipe = ''
    }

    return { entries, visible, categories, filter, selected, selectedCode, summary, rejected, select, reset }
}
