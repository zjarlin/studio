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
import { computed, defineAsyncComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { groupModels, modelCatalog } from './models.catalog.mjs'
import { filterModels, type ModelEntry } from './models.core.mjs'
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
      <nav class="model-library__list" :aria-label="t('title')">
        <p v-if="!visible.length" class="model-library__empty">{{ t('empty') }}</p>
        <button v-for="model in visible" :key="model.id" type="button" class="model-library__item"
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

.model-library__body {
  display: grid;
  grid-template-columns: minmax(200px, 268px) minmax(0, 1fr);
  gap: 12px;
  flex: 1 1 auto;
  min-height: 0;
}

.model-library__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding-right: 2px;
  overflow-y: auto;
  border-right: 1px solid var(--el-border-color-lighter);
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

.model-library__placeholder {
  grid-column: 1 / -1;
  align-self: center;
}
</style>
