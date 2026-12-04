<script setup lang="ts">
/**
 * 模型素材库：浏览 `@zjarlin/scada-resource` 里的 GLB 实体模型。
 *
 * 与「组件库」（`scada-symbols` 的 SymbolCatalog）的分工：那边读的是**图元**——
 * 画布上可放、可绑定、可改参数的 SVG/HTML/Vue 组件；这边读的是**素材**——
 * 与同名 SVG 同源的三维网格，用来核对「图纸上的符号长成实体是多少面」。
 * 两者不互相预览，也不共享缓存：图元存在租户库里，素材是随包发布的静态文件。
 *
 * 为什么按需载入而不是一次载入：整包 GLB 合计十几 MB，同时建几十上百个
 * geometry 与 WebGL 上下文会直接触发浏览器上限。视口只保留当前这一个。
 */
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { groupModels, modelCatalog } from './models.catalog.mjs'
import { MODEL_PAGE_SIZE, filterModels, pageModels, pageOfModel, type ModelEntry } from './models.core.mjs'
import { modelLibraryMessages } from './messages.ts'
import type { ModelInfo } from './types.ts'

// `three` 与 GLTFLoader 只在这一个组件里用到：异步边界让「打开图元工坊」不必为
// 3D 预览付首屏代价（本包是唯一 import three 的地方，这条边界要守住）。
const ModelViewport = defineAsyncComponent(() => import('./ModelViewport.vue'))

const props = withDefaults(
  defineProps<{
    /** 允许外部预先选中一个模型（分栏点进来时用）。 */
    selectedId?: string
  }>(),
  { selectedId: '' }
)

const { t } = useI18n({ useScope: 'local', messages: modelLibraryMessages })

const keyword = ref('')
// 空字符串在 `ElSelect` 里等于「没选」，会退回 placeholder「请选择」——用户选了
// 「全部分类」之后又看到「请选择」，读起来像筛选被清掉了。所以用一个显式的 all。
const ALL_CATEGORIES = 'all'
const category = ref(ALL_CATEGORIES)
const activeId = ref(props.selectedId)
const groups = computed(() => groupModels(modelCatalog))

// 词条占位符是 `{count}` / `{listed}`，这里的键必须同名：写成 `total` 会让整句里
// 那个数字渲染成空，看起来像「素材一个都没有」。
const summary = computed(() => ({
  count: modelCatalog.length,
  listed: modelCatalog.filter((model) => model.listed).length
}))

// 筛选规则与用例共用同一个纯函数：搜索匹配哪些字段只在 `models.core.mjs` 里定义一次。
const visible = computed(() =>
  filterModels(modelCatalog, {
    keyword: keyword.value,
    cat: category.value === ALL_CATEGORIES ? '' : category.value
  })
)

/**
 * 左侧清单分页。
 *
 * 素材 99 条、每条约 42px，不分页时这一列 4156px 高（实测），整个工作台被它撑出
 * 视口之外：右侧三维视口、右上角统计全都要先滚过一百条素材才看得到。分页把清单
 * 锁在一屏内，栏底常驻「第几页 / 共几页」。
 *
 * 页码只对「筛选后的列表」有意义：改关键字或分类后回到第 1 页（否则会停在
 * 一个已经没有内容的页上，看起来像筛选结果是空的）。
 */
// 初始页跟着外部选中走：分栏点进来的模型可能在第 7 页，首帧就得在可见范围里。
const firstPage = pageOfModel(visible.value, props.selectedId)
const page = ref(firstPage > 0 ? firstPage : 1)
const view = computed(() => pageModels(visible.value, page.value))

watch([keyword, category], () => {
  page.value = 1
}, { flush: 'sync' })

/** 筛选把当前页挤没了（末页删到只剩 2 页时人在第 3 页）：收敛回最后一页。 */
watch(
  () => view.value.page,
  (current) => {
    if (current !== page.value) page.value = current
  }
)

/**
 * 外部选中（分栏点进来的素材）可能不在当前页：先翻到它所在的页再高亮，
 * 否则右侧画着它、左侧列表里找不到它。
 */
watch(
  () => props.selectedId,
  (id) => {
    if (!id || !modelCatalog.some((model) => model.id === id)) return
    activeId.value = id
    info.value = null
    if (!visible.value.some((model) => model.id === id)) {
      keyword.value = ''
      category.value = ALL_CATEGORIES
    }
    const target = pageOfModel(visible.value, id)
    if (target > 0 && target !== page.value) page.value = target
  }
)

/**
 * 详情只在**当前可见**的条目里取。
 *
 * 选中项在筛选后被排除（例如先点了一个管道件、再把分类切到阀门）时，若详情仍指着它，
 * 左边一列全是阀门、右边却画着弯头，用户会以为筛选没生效。这里退回「未选中」，
 * 但 `activeId` 保留原值：清掉筛选后那个选择自己会回来。
 */
const selected = computed(() => visible.value.find((model) => model.id === activeId.value))

/** 分类下拉：按组给出「标签（数量）」，与左侧清单的分组顺序一致。 */
const categoryOptions = computed(() =>
  groups.value.map((group) => ({
    value: group.cat,
    label: `${group.label}（${group.models.length}）`
  }))
)

/** 载入回报的统计；只描述当前模型，切换时先清空避免显示上一个的数字。 */
const info = ref<ModelInfo | null>(null)

function select(model: ModelEntry) {
  if (model.id === activeId.value) return
  activeId.value = model.id
  info.value = null
}

function onLoaded(next: NonNullable<typeof info.value>) {
  info.value = next
}

/** 包围盒按素材规范「长边 2.0」，两位小数足够看清比例，不必显示更多。 */
function formatSize(size: readonly number[]) {
  return size.map((value) => value.toFixed(2)).join(' × ')
}
</script>

<template>
  <section class="model-library">
    <header class="model-library__header">
      <div class="model-library__title">
        <h2>{{ t('title') }}</h2>
        <p>
          {{ t('subtitle') }}
          <span class="model-library__counts">{{ t('count', summary) }}</span>
        </p>
      </div>
      <div class="model-library__toolbar">
        <ElInput v-model="keyword" :placeholder="t('search')" clearable class="model-library__search" />
        <ElSelect v-model="category" class="model-library__select" :aria-label="t('category')">
          <ElOption :label="t('allCategories')" :value="ALL_CATEGORIES" />
          <ElOption v-for="item in categoryOptions" :key="item.value" :label="item.label" :value="item.value" />
        </ElSelect>
      </div>
    </header>

    <div class="model-library__body">
      <div class="model-library__column">
        <nav class="model-library__list" :aria-label="t('title')">
          <p v-if="!visible.length" class="model-library__empty">{{ t('empty') }}</p>
          <button v-for="model in view.items" :key="model.id" type="button" class="model-library__item"
            :class="{ 'is-active': model.id === activeId }"
            :aria-current="model.id === activeId ? 'true' : undefined" @click="select(model)">
            <span class="model-library__meta">
              <strong :title="model.name">{{ model.name }}</strong>
              <small :title="model.id">{{ model.slug }}</small>
            </span>
            <span class="model-library__tags">
              <span class="model-library__tag">{{ model.category }}</span>
              <span v-if="!model.listed" class="model-library__tag is-unlisted">{{ t('unlisted') }}</span>
            </span>
          </button>
        </nav>
        <!-- 一列只有 200–268px：完整分页条（条数选择 + 跳页）在这里会折行，
             所以只给「上一页 / 页码 / 下一页」，本页区间并进可访问名称。 -->
        <footer v-if="view.total" class="model-library__pager">
          <span class="model-library__range">{{ t('range', { start: view.start, end: view.end, total: view.total }) }}</span>
          <ElPagination v-if="view.pageCount > 1" v-model:current-page="page" :page-size="MODEL_PAGE_SIZE"
            :total="view.total" :pager-count="5" layout="prev, pager, next" size="small" background
            :aria-label="t('pager')" />
        </footer>
      </div>

      <section v-if="selected" class="model-library__detail">
        <header class="model-library__detail-head">
          <div>
            <h3>{{ selected.name }}</h3>
            <p>
              <code>{{ selected.id }}</code>
              · {{ selected.category }}
            </p>
          </div>
        </header>

        <div class="model-library__panes">
          <section class="model-library__pane">
            <header class="model-library__pane-head">
              <span>{{ t('info') }}</span>
              <small>{{ t('hint') }}</small>
            </header>
            <div class="model-library__stage">
              <ModelViewport :url="selected.url" :label="selected.name" @loaded="onLoaded"
                @error="info = null" />
            </div>
            <ElAlert v-if="!selected.listed" :title="t('unlistedHint')" type="warning" :closable="false"
              show-icon class="model-library__notice" />
          </section>

          <aside class="model-library__facts">
            <ElDescriptions v-if="info" :column="1" size="small" border>
              <ElDescriptionsItem :label="t('meshes')">{{ info.meshes }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('geometries')">{{ info.geometries }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('materials')">{{ info.materials }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('textures')">{{ info.textures }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('triangles')">{{ info.triangles }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('vertices')">{{ info.vertices }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('size')">{{ formatSize(info.size) }}</ElDescriptionsItem>
              <ElDescriptionsItem :label="t('animations')">
                {{ info.animations.length ? info.animations.join('、') : t('none') }}
              </ElDescriptionsItem>
            </ElDescriptions>
            <p v-else class="model-library__hint">{{ t('pick') }}</p>
          </aside>
        </div>
      </section>

      <ElEmpty v-else class="model-library__placeholder" :description="t('pick')" />
    </div>
  </section>
</template>

<style scoped>
.model-library {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 14px 16px;
  overflow: hidden;
}

.model-library__header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex: 0 0 auto;
}

.model-library__title h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.model-library__title p {
  margin: 2px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.model-library__counts {
  margin-left: 6px;
  font-family: monospace;
}

.model-library__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.model-library__search {
  width: 208px;
}

.model-library__select {
  width: 168px;
}

/* 显式给一行 `1fr`：只有 `grid-template-columns` 时隐式行是 `auto`，
   左列会按内容收缩（1440×900 下只有 323px 高、分页条被挤到半屏），
   而不是吃满 `.model-library__body` 的 629px。 */
.model-library__body {
  display: grid;
  grid-template-columns: minmax(200px, 268px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
}

/* 左列 = 可翻页的清单 + 常驻栏底的分页条。清单本身仍可纵向滚动：
   12 条在 1165px 高的视口里放得下，但窗口被压到 700px 时得有兜底。 */
.model-library__column {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--el-border-color-lighter);
}

.model-library__list {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding-right: 2px;
  overflow-y: auto;
}

/* 栏底分页条与栏顶标题同一条视觉通道：不参与滚动，翻页永远够得着。
   267px 一列里「区间 + 5 个页码」放不进一行：分两行（区间一行、页码一行居中），
   行高收到 20px，避免一条 46px 的分页条把清单挤掉两条。 */
.model-library__pager {
  display: flex;
  flex-wrap: wrap;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 2px 4px;
  padding: 4px 2px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}

.model-library__range {
  color: var(--el-text-color-secondary);
  font-size: 10px;
  white-space: nowrap;
}

/* 页码整块独占一行（`flex-basis: 100%`），区间留在上一行左端。 */
.model-library__pager :deep(.el-pagination) {
  flex-basis: 100%;
  justify-content: flex-end;
}

/* 一列 200–268px：`ElPagination` 缩小到只放 5 个页码，否则整排会溢出到右栏。 */
.model-library__pager :deep(.el-pagination) {
  flex-wrap: nowrap;
  gap: 2px;
}

.model-library__pager :deep(.el-pagination button),
.model-library__pager :deep(.el-pager li) {
  min-width: 20px;
  height: 20px;
  border-radius: 3px;
  font-size: 11px;
}

.model-library__empty {
  margin: 8px 2px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.model-library__item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 5px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.model-library__item:hover {
  background: var(--el-fill-color-light);
}

/* 选中态与组件库、图元工坊一致：主色边框 + 极浅主色底，不做整块反色。 */
.model-library__item.is-active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.model-library__meta {
  display: grid;
  min-width: 0;
}

.model-library__meta strong {
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-library__meta small {
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-family: monospace;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-library__tags {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: flex-end;
}

.model-library__tag {
  padding: 0 5px;
  border-radius: 3px;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
  font-size: 10px;
  white-space: nowrap;
}

.model-library__tag.is-unlisted {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
}

.model-library__detail {
  display: flex;
  grid-row: 1;
  grid-column: 2;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
}

.model-library__detail-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.model-library__detail-head p {
  margin: 2px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.model-library__detail-head code {
  font-size: 11px;
}

.model-library__panes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 280px);
  gap: 10px;
  flex: 1 1 auto;
  min-height: 0;
}

.model-library__pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.model-library__pane-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 4px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.model-library__stage {
  flex: 1 1 auto;
  min-height: 320px;
  overflow: hidden;
  border-radius: 6px;
}

.model-library__notice {
  margin-top: 8px;
}

.model-library__facts {
  min-width: 0;
  overflow-y: auto;
}

.model-library__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

/* 右栏空态就地占住第 1 行第 2 列。
   写成 `grid-column: 1 / -1` 会与左列抢第 1 行，自动排布把它挤到**隐式第 2 行**：
   显式行 1fr 只剩 323px（.model-library__body 是 629px），分页条被顶到半屏，
   左列明明占满一行却只画了半行高。网格里只有两个格子，两个子元素都显式定位。 */
.model-library__placeholder {
  grid-row: 1;
  grid-column: 2;
  align-self: center;
  margin: 0;
}
</style>
