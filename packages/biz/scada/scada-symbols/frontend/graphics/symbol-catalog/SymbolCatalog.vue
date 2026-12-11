<script setup lang="ts">
import { getGlobalSymbols } from '@scada-host/api/scadaApi.ts'
import { canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { SCADA_SYMBOL_PLUGINS } from '@scada-widgets/workspace/symbol-plugins.ts'
import { usePermission } from '@zjarlin/ui-ports/host'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import SymbolPreview from '../SymbolPreview.vue'
import {
    ORIGIN_LABELS,
    RECIPE_LABELS,
    recipeOf,
    useSymbolCatalog,
    type SymbolCatalogEntry
} from './use-symbol-catalog.ts'

// 组件库：一页看完「有哪些图元、每个最小可用长什么样、源码怎么写」。
//
// 与图元工坊的分工：工坊负责**改**（编辑、保存、归档），组件库负责**读**。
// 同一份图元定义在这里被翻译成一条普通 Vue 工程能直接 import 的 SFC，
// 让人不用读懂画布内部协议就能拿走一个图元。
//
// 参考 vuejs/core 的 sfc-playground：左边选、中间看、右边读源码。区别只在
// 右侧给的不是"可运行的编辑器"，而是一份只读的最小实现——组件库的读者是
// 想把图元搬进自己工程的人，不是要在图元工坊里改它的人。

const { hasPermi } = usePermission()
const allowed = hasPermi(['scada:symbol:access', 'scada:engineering:access', '*:*'])

// 租户图元：与图元工坊共用同一个全局图元端点，但这里只读，
// 不持有草稿也不发保存请求，所以不进 `scada-asset-cache` 那份可变状态。
const assets = ref<ScadaResource[]>([])
const loading = ref(false)
const loadError = ref('')
let request = 0

async function load() {
    const current = ++request
    if (!allowed.value) return
    loading.value = true
    loadError.value = ''
    try {
        const result = await getGlobalSymbols()
        if (current !== request) return
        assets.value = Array.isArray(result) ? result : []
    } catch (cause) {
        if (current === request) loadError.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (current === request) loading.value = false
    }
}

// 身份变化（登录/切租户）后旧异步结果不能写进新会话的界面。
watch(
    () => canvasIdentityRevision().value,
    () => {
        request++
        assets.value = []
        loading.value = false
        loadError.value = ''
        void load()
    },
    { immediate: true, flush: 'sync' }
)

const {
    entries,
    visible,
    categories,
    filter,
    selected,
    selectedCode,
    summary,
    rejected,
    select,
    reset
} = useSymbolCatalog({
    plugins: () => SCADA_SYMBOL_PLUGINS,
    assets: () => assets.value
})

/**
 * 预览的图元状态。
 *
 * 只影响强调色（运行绿 / 告警红 / 离线灰），与画布上选中节点的状态是同一个维度：
 * 让读者看到"同一个图元在不同状态下长什么样"，而不是只看静止态。
 */
const previewState = ref<'idle' | 'running' | 'alarm' | 'offline'>('idle')

/**
 * `SymbolPreview` 按 code + catalog 取图元（那是画布与缩略图共用的唯一渲染实现）。
 *
 * 传单条目录而不是全量 297 条：组件库每次只画一两张图元，全量传进去会让
 * `findSymbol` 线性扫一遍大数组，而且那种"反正能查到"的偶然正确会掩盖
 * code 重名问题——单条目录下查不到就是当场报错。
 */
function catalogOf(entry: SymbolCatalogEntry) {
    return [entry.definition]
}

// 源码只算选中的那一条：297 条全算一遍没有必要，逐条点开才是真实使用路径。
const recipe = computed(() => recipeOf(selected.value))

/**
 * 复制源码。
 *
 * 只在成功后提示：`navigator.clipboard` 在非安全上下文（http 且非 localhost）
 * 直接是 undefined，静默失败会让用户以为复制成功了。
 */
async function copySource() {
    if (!recipe.value.ok) return
    try {
        await navigator.clipboard.writeText(recipe.value.source)
        ElMessage.success('源码已复制')
    } catch {
        ElMessage.error('复制失败：浏览器拒绝了剪贴板写入，请手动选中复制')
    }
}

/** 参数表：让人看清"这个图元的 props 是什么"，与右侧 props 声明逐行对应。 */
const parameters = computed(() => {
    const entry = selected.value
    if (!entry) return []
    const list = entry.definition.template?.parameters ?? entry.definition.html?.parameters ?? []
    return list.map((parameter) => ({
        name: parameter.name,
        type: parameter.type,
        value: String(parameter.value)
    }))
})

/** 分类下拉的「全部」选项：分类名可能叫任何名字，用一个不可能撞上的哨兵值。 */
const ALL_CATEGORIES = '__all__'
const categoryValue = computed({
    get: () => filter.category || ALL_CATEGORIES,
    set: (value: string) => {
        filter.category = value === ALL_CATEGORIES ? '' : value
    }
})

function entryKey(entry: SymbolCatalogEntry) {
    return `${entry.origin}:${entry.code}`
}
</script>

<template>
    <section class="symbol-catalog" :aria-busy="loading">
        <ElAlert v-if="!allowed" title="当前角色未获图元菜单权限" type="warning" :closable="false" />
        <template v-else>
            <header class="symbol-catalog__header">
                <div class="symbol-catalog__title">
                    <h2>组件库</h2>
                    <p>
                        每个图元都是可独立复制的最小 Vue 单文件组件；
                        <span class="symbol-catalog__counts">
                            共 {{ summary.total }} 个（内置 {{ summary.builtin }}、租户 {{ summary.tenant }}）
                        </span>
                    </p>
                </div>
                <div class="symbol-catalog__toolbar">
                    <ElInput v-model="filter.keyword" placeholder="搜索标识 / 名称 / 分类" clearable
                        class="symbol-catalog__search" />
                    <ElSelect v-model="categoryValue" class="symbol-catalog__select" aria-label="分类">
                        <ElOption :label="`全部分类（${summary.total}）`" :value="ALL_CATEGORIES" />
                        <ElOption v-for="item in categories" :key="item.category"
                            :label="`${item.category}（${item.count}）`" :value="item.category" />
                    </ElSelect>
                    <ElSelect v-model="filter.recipe" class="symbol-catalog__select" aria-label="配方">
                        <ElOption label="全部配方" value="" />
                        <ElOption v-for="(label, kind) in RECIPE_LABELS" :key="kind" :label="label" :value="kind" />
                    </ElSelect>
                    <ElSelect v-model="filter.origin" class="symbol-catalog__select" aria-label="来源">
                        <ElOption label="全部来源" value="" />
                        <ElOption v-for="(label, origin) in ORIGIN_LABELS" :key="origin" :label="label"
                            :value="origin" />
                    </ElSelect>
                    <!-- 文案保持静态：`permission-meta` 采集按钮权限项时只认静态文本，
               写成插值会被判成"没有静态文案"，这个入口就拿不到权限项。 -->
                    <ElButton :disabled="loading" :loading="loading" @click="load">刷新</ElButton>
                    <ElButton @click="reset">重置</ElButton>
                </div>
            </header>

            <ElAlert v-if="loadError" :title="loadError" type="error" :closable="false" show-icon>
                <ElButton :disabled="loading" @click="load">重试</ElButton>
            </ElAlert>

            <!-- 坏数据只提示条数：一条历史脏数据不该让整页变成错误页。 -->
            <ElAlert v-if="rejected.length" :title="`有 ${rejected.length} 个租户图元内容不合法，已从列表跳过`" type="warning"
                :closable="false" show-icon>
                <details>
                    <summary>查看明细</summary>
                    <ul class="symbol-catalog__rejected">
                        <li v-for="item in rejected" :key="item">{{ item }}</li>
                    </ul>
                </details>
            </ElAlert>

            <div class="symbol-catalog__body">
                <!-- 左：清单。清单本身不虚拟化：297 条的 DOM 规模仍在可接受范围，
             而虚拟列表会让"按分类浏览"这种滚动定位变得难以实现。 -->
                <nav class="symbol-catalog__list" aria-label="图元清单">
                    <p v-if="!visible.length" class="symbol-catalog__empty">
                        {{ entries.length ? '没有符合筛选条件的图元' : '尚未导入图元' }}
                    </p>
                    <button v-for="entry in visible" :key="entryKey(entry)" type="button" class="symbol-catalog__item"
                        :class="{ 'is-active': entry.code === selectedCode }"
                        :aria-current="entry.code === selectedCode ? 'true' : undefined" @click="select(entry.code)">
                        <span class="symbol-catalog__thumb">
                            <SymbolPreview :code="entry.code" :catalog="catalogOf(entry)" />
                        </span>
                        <span class="symbol-catalog__meta">
                            <strong :title="entry.name">{{ entry.name }}</strong>
                            <small :title="entry.code">{{ entry.code }}</small>
                        </span>
                        <span class="symbol-catalog__tags">
                            <span class="symbol-catalog__tag">{{ RECIPE_LABELS[entry.recipe] }}</span>
                            <span v-if="entry.origin === 'tenant'" class="symbol-catalog__tag is-tenant">
                                {{ ORIGIN_LABELS[entry.origin] }}
                            </span>
                        </span>
                    </button>
                </nav>

                <!-- 中 + 右：选中项的预览与源码。 -->
                <section v-if="selected" class="symbol-catalog__detail">
                    <header class="symbol-catalog__detail-head">
                        <div>
                            <h3>{{ selected.name }}</h3>
                            <p>
                                <code>{{ selected.code }}</code>
                                · {{ selected.category }}
                                · {{ RECIPE_LABELS[selected.recipe] }}图元
                                · {{ selected.width }}×{{ selected.height }}
                                · {{ parameters.length }} 个参数
                            </p>
                        </div>
                        <ElSelect v-model="previewState" size="small" class="symbol-catalog__state">
                            <ElOption label="静止" value="idle" />
                            <ElOption label="运行" value="running" />
                            <ElOption label="告警" value="alarm" />
                            <ElOption label="离线" value="offline" />
                        </ElSelect>
                    </header>

                    <div class="symbol-catalog__panes">
                        <section class="symbol-catalog__pane">
                            <header class="symbol-catalog__pane-head">
                                <span>预览</span>
                                <small>按图元默认参数求值，与画布一致</small>
                            </header>
                            <div class="symbol-catalog__stage">
                                <SymbolPreview :code="selected.code" :catalog="catalogOf(selected)"
                                    :state="previewState" />
                            </div>

                            <section class="symbol-catalog__params">
                                <header class="symbol-catalog__pane-head">
                                    <span>参数（就是组件的 props）</span>
                                </header>
                                <ElTable v-if="parameters.length" :data="parameters" size="small" max-height="220">
                                    <ElTableColumn prop="name" label="名称" min-width="120" />
                                    <ElTableColumn prop="type" label="类型" width="90" />
                                    <ElTableColumn prop="value" label="默认值" min-width="120" />
                                </ElTable>
                                <p v-else class="symbol-catalog__hint">
                                    该图元没有参数：几何是固定的，直接复制源码即可。
                                </p>
                            </section>
                        </section>

                        <section class="symbol-catalog__pane symbol-catalog__pane--code">
                            <header class="symbol-catalog__pane-head">
                                <span>最小可用源码</span>
                                <ElButton v-if="recipe.ok" link type="primary" @click="copySource">
                                    复制
                                </ElButton>
                            </header>
                            <pre v-if="recipe.ok" class="symbol-catalog__code"><code>{{ recipe.source }}</code></pre>
                            <ElAlert v-else :title="recipe.error" type="warning" :closable="false" show-icon />
                            <p class="symbol-catalog__hint">
                                把它存成 <code>{{ recipe.package?.entry ?? 'Symbol.vue' }}</code> 就能在普通 Vue
                                工程里 import：参数是 props，调色板语义键是 <code>--sym-*</code> CSS 变量，
                                主题由使用方注入。
                            </p>
                            <p class="symbol-catalog__hint">
                                依赖声明：<code>{{ (recipe.package?.dependencies ?? ['vue']).join(', ') }}</code>
                            </p>
                        </section>
                    </div>
                </section>
                <ElEmpty v-else description="从左侧选一个图元查看它的源码" />
            </div>
        </template>
    </section>
</template>

<style scoped>
.symbol-catalog {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
    padding: 14px 16px;
    overflow: hidden;
}

.symbol-catalog__header {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex: 0 0 auto;
}

.symbol-catalog__title h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
}

.symbol-catalog__title p {
    margin: 2px 0 0;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.symbol-catalog__counts {
    font-family: monospace;
}

.symbol-catalog__toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.symbol-catalog__search {
    width: 208px;
}

.symbol-catalog__select {
    width: 148px;
}

.symbol-catalog__rejected {
    margin: 4px 0 0;
    padding-left: 18px;
    font-size: 11px;
    line-height: 1.6;
}

.symbol-catalog__body {
    display: grid;
    grid-template-columns: minmax(200px, 268px) minmax(0, 1fr);
    gap: 12px;
    flex: 1 1 auto;
    min-height: 0;
}

.symbol-catalog__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    padding-right: 2px;
    overflow-y: auto;
    border-right: 1px solid var(--el-border-color-lighter);
}

.symbol-catalog__empty {
    margin: 8px 2px;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.symbol-catalog__item {
    display: grid;
    grid-template-columns: 30px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 6px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    text-align: left;
    cursor: pointer;
}

.symbol-catalog__item:hover {
    background: var(--el-fill-color-light);
}

/* 选中态与图元工坊的列表保持一致：主色边框 + 极浅主色底，不用整块反色。 */
.symbol-catalog__item.is-active {
    border-color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
}

.symbol-catalog__thumb {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    overflow: hidden;
    border-radius: 4px;
    background: #0f1b28;
}

.symbol-catalog__thumb :deep(svg) {
    width: 100%;
    height: 100%;
}

.symbol-catalog__meta {
    display: grid;
    min-width: 0;
}

.symbol-catalog__meta strong,
.symbol-catalog__meta small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.symbol-catalog__meta strong {
    font-size: 11px;
    font-weight: 500;
}

.symbol-catalog__meta small {
    color: var(--el-text-color-secondary);
    font: 9px monospace;
}

.symbol-catalog__tags {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
}

.symbol-catalog__tag {
    padding: 0 3px;
    border-radius: 3px;
    background: var(--el-fill-color);
    color: var(--el-text-color-secondary);
    font-size: 9px;
    white-space: nowrap;
}

.symbol-catalog__tag.is-tenant {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
}

.symbol-catalog__detail {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.symbol-catalog__detail-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    flex: 0 0 auto;
}

.symbol-catalog__detail-head h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
}

.symbol-catalog__detail-head p {
    margin: 2px 0 0;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.symbol-catalog__detail-head code,
.symbol-catalog__hint code {
    font-family: monospace;
}

.symbol-catalog__state {
    width: 96px;
    flex: 0 0 auto;
}

.symbol-catalog__panes {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    gap: 12px;
    flex: 1 1 auto;
    min-height: 0;
}

.symbol-catalog__pane {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
}

.symbol-catalog__pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex: 0 0 auto;
    font-size: 11px;
    font-weight: 600;
}

.symbol-catalog__pane-head small {
    color: var(--el-text-color-secondary);
    font-weight: 400;
}

.symbol-catalog__stage {
    display: grid;
    place-items: center;
    flex: 1 1 auto;
    min-height: 160px;
    padding: 10px;
    overflow: hidden;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    background: #0b1218;
}

.symbol-catalog__stage :deep(svg) {
    max-width: 100%;
    max-height: 100%;
    height: auto;
}

.symbol-catalog__stage-error {
    margin: 6px 0 0;
    color: var(--el-color-warning);
    font-size: 10px;
    text-align: center;
}

.symbol-catalog__params {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 0 0 auto;
    max-height: 38%;
    min-height: 0;
    overflow: auto;
}

/* 右侧源码区独立滚动：一个 200 行的模板不该把中间预览挤出视口。 */
.symbol-catalog__pane--code {
    overflow: auto;
}

.symbol-catalog__code {
    flex: 1 1 auto;
    margin: 0;
    padding: 10px;
    border: 1px solid var(--el-border-color);
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
    font: 11px/1.6 monospace;
    white-space: pre;
    overflow: auto;
    tab-size: 2;
}

.symbol-catalog__hint {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 10px;
    line-height: 1.6;
}

@media (max-width: 1100px) {
    .symbol-catalog__body {
        grid-template-columns: minmax(168px, 220px) minmax(0, 1fr);
    }

    .symbol-catalog__panes {
        grid-template-columns: minmax(0, 1fr);
        overflow: auto;
    }
}

@media (max-width: 760px) {
    .symbol-catalog {
        overflow: auto;
    }

    .symbol-catalog__body {
        grid-template-columns: minmax(0, 1fr);
    }

    .symbol-catalog__list {
        max-height: 220px;
        border-right: 0;
        border-bottom: 1px solid var(--el-border-color-lighter);
    }
}
</style>
