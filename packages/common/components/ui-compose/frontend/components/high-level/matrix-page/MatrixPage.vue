<script setup lang="ts" generic="T, K extends string = string">
import { UiEmpty, UiPagination } from '@zjarlin/ui-overlay'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import CardMatrix from '../card-matrix/CardMatrix.vue'
import SectionList from '../section-list/SectionList.vue'
import type { SectionListSection } from '../section-list/types.ts'
import {
  MATRIX_PAGE_SIZES,
  flattenMatrixSections,
  pageMatrixSections
} from './matrix-page.mjs'

defineOptions({ name: 'MatrixPage' })

const props = withDefaults(
  defineProps<{
    /** 已按分组（或已筛选）分好的小节；`items` 空时可传 []。 */
    sections?: readonly SectionListSection<T>[]
    /** 当前页页码（1 起）。 */
    page?: number
    /** 每页条数；可选范围是 `MATRIX_PAGE_SIZES`。 */
    pageSize?: number
    /** 每页条数下拉；不传只显示上一页/下一页。 */
    pageSizes?: number[]
    /** 分页条 `aria-label`：同页多个分页条时靠它区分。 */
    pagerLabel?: string
    /** 空态文案。 */
    emptyText?: string
    /** 是否显示小节头；纯列表（无分组）时由调用方把 section.label 留空即可。 */
    collapsible?: boolean
    /** 卡片列最小宽度；缺省 260px。 */
    minColumnWidth?: string
    /** 卡片间距；缺省 16px。 */
    gap?: string
    /** 条目行标识。 */
    keyOf?: (item: T, index: number) => string | number
    /** 滚动容器高度；缺省由父级 flex 决定。 */
    loading?: boolean
    /** 外部选中定位：代码 / id；变化时翻到所在页并滚进视野。 */
    selectedKey?: string
    /** 重新定位的令牌（同一 key 重复点选时递增）。 */
    revealToken?: number
    /** 把 `selectedKey` / `revealToken` 映射到条目上用于定位的键。 */
    itemKey?: (item: T) => string
    /** 滚动容器：外部可传自己的 ref 读取 DOM。 */
    scrollRef?: HTMLElement
  }>(),
  {
    sections: () => [],
    page: 1,
    pageSize: undefined,
    pagerLabel: '分页',
    emptyText: '暂无数据',
    collapsible: true,
    minColumnWidth: '260px',
    gap: '16px',
    loading: false,
    selectedKey: '',
    revealToken: 0
  }
)

const emit = defineEmits<{
  'update:page': [page: number]
  'update:page-size': [size: number]
  /** 卡片被点选（选中 / 打开由调用方决定；组件只转发）。 */
  select: [item: T]
}>()

const root = ref<HTMLElement>()
const listRoot = ref<HTMLElement>()

const resolvedSize = computed(() => Number(props.pageSize ?? MATRIX_PAGE_SIZES[1]))
const view = computed(() => pageMatrixSections(props.sections, props.page, resolvedSize.value))
const allItems = computed(() => flattenMatrixSections(props.sections))

function keyOfItem(item: T, index: number): string | number {
  return props.keyOf?.(item, index) ?? index
}

function keyOfSelection(item: T): string {
  return props.itemKey?.(item) ?? ''
}

/** 翻页后回到容器顶部，否则第 2 页从上次的滚动位置开始。 */
function scrollToTop() {
  listRoot.value?.scrollTo({ top: 0 })
}

watch(
  () => [view.value.page, view.value.pageCount] as const,
  ([page]) => {
    if (page !== props.page) emit('update:page', page)
  }
)

// 分页事件：翻页后回顶。
function onPageChange(page: number) {
  emit('update:page', page)
  void nextTick(scrollToTop)
}
function onPageSizeChange(size: number) {
  emit('update:pageSize', size)
  emit('update:page', 1)
  void nextTick(scrollToTop)
}

/**
 * 外部选中定位：先翻到所在页（被筛选挡住时不动页码），再滚到卡片。
 * 顺序不能反：卡片不在本页时 DOM 里根本没有它。
 */
async function reveal(key: string) {
  if (!key) return
  const index = props.itemKey
    ? allItems.value.findIndex((item) => props.itemKey!(item) === key)
    : -1
  if (index < 0) return
  const targetPage = Math.floor(index / resolvedSize.value) + 1
  if (targetPage !== view.value.page) emit('update:page', targetPage)
  await nextTick()
  const cards = Array.from(listRoot.value?.querySelectorAll<HTMLElement>('[data-matrix-key]') ?? [])
  const card = cards.find((element) => element.dataset.matrixKey === key)
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  card?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' })
}

watch(
  () => [props.selectedKey, props.revealToken] as const,
  ([key]) => {
    void reveal(key ?? '')
  },
  { immediate: true, flush: 'post' }
)

onMounted(() => {
  if (props.selectedKey) void reveal(props.selectedKey)
})

/** 滚到某个小节头（左侧分栏点分类时用）；先翻到该小节第一张卡片所在页。 */
async function revealSection(key: string) {
  if (!key) return
  const sections = props.sections ?? []
  const first = sections.find((section) => section.key === key)
  const firstItem = first?.items?.[0] ?? first?.groups?.[0]?.items?.[0]
  if (firstItem && props.itemKey) {
    const index = allItems.value.indexOf(firstItem)
    if (index >= 0) {
      const targetPage = Math.floor(index / resolvedSize.value) + 1
      if (targetPage !== view.value.page) emit('update:page', targetPage)
      await nextTick()
    }
  }
  const section = Array.from(listRoot.value?.querySelectorAll<HTMLElement>('[data-section]') ?? [])
    .find((element) => element.dataset.section === key)
  section?.scrollIntoView({ block: 'start' })
}

defineExpose({ reveal, revealSection, scrollToTop, root, listRoot })
</script>

<template>
  <section ref="root" class="matrix-page flex min-h-0 min-w-0 flex-1 flex-col gap-[10px] overflow-hidden">
    <div ref="listRoot" class="matrix-page__body min-h-0 flex-1 overflow-y-auto pr-[4px]" :aria-busy="loading">
      <SectionList v-if="view.items.length" :sections="view.sections" :collapsible="collapsible">
        <template #section="{ items: sectionItems }">
          <CardMatrix :items="sectionItems" :key-of="keyOfItem" :min-column-width="minColumnWidth" :gap="gap">
            <template #default="{ item, index }">
              <div :data-matrix-key="keyOfSelection(item)" class="min-w-0">
                <slot name="item" :item="item" :index="index">
                  {{ '' }}
                </slot>
              </div>
            </template>
          </CardMatrix>
        </template>
      </SectionList>
      <UiEmpty v-else :description="emptyText" :image-size="60" />
    </div>
    <div v-if="view.pageCount > 1 || pageSizes?.length"
      class="matrix-page__pager flex flex-none flex-wrap items-center justify-between gap-[8px]">
      <span class="matrix-page__range text-[11px] text-muted">
        第 {{ view.start }}–{{ view.end }} 条 / 共 {{ view.total }} 条
      </span>
      <UiPagination :current-page="view.page" :page-size="resolvedSize" :page-sizes="pageSizes"
        :total="view.total" layout="sizes, prev, pager, next" background :aria-label="pagerLabel"
        @update:current-page="onPageChange" @size-change="onPageSizeChange" />
    </div>
  </section>
</template>
