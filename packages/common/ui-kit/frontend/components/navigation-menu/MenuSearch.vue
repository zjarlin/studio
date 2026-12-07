<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElDialog, ElIcon, ElOption, ElSelect } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { createNavigationSearchEntries, filterNavigationEntries } from './search.mjs'
import type { NavigationItem } from './types'

/**
 * 菜单搜索：常驻图标按钮 + `Ctrl/Cmd+K`，弹窗里按名称 / 路径 / 上级目录过滤叶子项。
 *
 * 只做「找哪一条」「点了哪一条」，不跳转也不读权限 —— `select(id)` 交给宿主，
 * 与 `NavigationMenu` 消费同一份 `items`，所以搜索结果不会出现侧栏里没有的入口。
 *
 * 顶部那一行是**原生按钮 + `.icon-button`** 而不是 `ElButton`：它要和顶栏里
 * 全屏 / 设置 / 主题这些图标按钮逐像素并排（宽 38、高 50，都是 `--top-icon-*` 令牌），
 * `ElButton` 自带的内边距与行高会让它高矮不齐。
 *
 * 快捷键的三条边界（都有反例）：
 * - **焦点在输入框里不抢键**：用户正在打字时 `Ctrl/Cmd+K` 可能另有含义（浏览器默认是
 *   「在地址栏搜索」）；本仓 `element-picker` 的全局快捷键也是同一条判据。
 * - **必须恰好一个修饰键**：`Ctrl+Shift+K`、`Ctrl+Alt+K`、`Ctrl+Meta+K` 都不算命中，
 *   否则编辑器 / 输入法的组合键会被它静默吃掉。
 * - 组装（IME）中与按住不放（`repeat`）不响应，避免中文输入时弹层乱开。
 */
const props = defineProps<{
  items: NavigationItem[]
  title: string
  placeholder: string
  emptyText: string
}>()
const emit = defineEmits<{ select: [id: string] }>()
const visible = ref(false)
const query = ref('')
const selected = ref<string>()
const select = ref<InstanceType<typeof ElSelect>>()
const entries = computed(() => createNavigationSearchEntries(props.items))
const matches = computed(() => filterNavigationEntries(entries.value, query.value))

const openSearch = () => {
  query.value = ''
  selected.value = undefined
  visible.value = true
}

const focusSearch = async () => {
  await nextTick()
  select.value?.focus()
}

const closeSearch = () => {
  visible.value = false
}

const selectItem = (id: string) => {
  closeSearch()
  emit('select', id)
}

/** 焦点是否落在可编辑控件里：命中时全局快捷键让位（与 `element-picker` 同一判据）。 */
const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (/^(input|textarea|select)$/i.test(target.tagName)) return true
  return target.isContentEditable
}

const listenShortcut = (event: KeyboardEvent) => {
  // `ctrlKey === metaKey` 同时覆盖「都没按」与「都按了」（Ctrl+Meta+K 不是任何平台的语义）。
  if (event.ctrlKey === event.metaKey) return
  if (event.altKey || event.shiftKey) return
  if (event.key.toLowerCase() !== 'k') return
  if (event.isComposing || event.repeat) return
  if (isEditableTarget(event.target)) return
  event.preventDefault()
  openSearch()
  void focusSearch()
}

onMounted(() => window.addEventListener('keydown', listenShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', listenShortcut))
</script>

<template>
  <button
    type="button"
    class="icon-button menu-search-trigger"
    :aria-label="title"
    :title="title"
    aria-keyshortcuts="Control+k Meta+k"
    @click="openSearch"
  >
    <ElIcon>
      <Search />
    </ElIcon>
  </button>
  <ElDialog
    v-model="visible"
    :title="title"
    width="min(520px, calc(100vw - 32px))"
    append-to-body
    destroy-on-close
    @opened="focusSearch"
    @keydown.esc.capture="closeSearch"
  >
    <ElSelect
      ref="select"
      v-model="selected"
      class="menu-search-select"
      filterable
      automatic-dropdown
      default-first-option
      :aria-label="title"
      :placeholder="placeholder"
      :filter-method="(value: string) => (query = value)"
      :no-match-text="emptyText"
      :no-data-text="emptyText"
      @change="selectItem"
    >
      <ElOption
        v-for="entry in matches"
        :key="entry.id"
        :value="entry.id"
        :label="entry.breadcrumb"
        :title="entry.breadcrumb"
      />
    </ElSelect>
  </ElDialog>
</template>

<style scoped>
/* 窄屏（与移动壳同一个断点）不占顶栏：顶栏宽度实测 390px 时已经没有第二个图标位，
   而手机上 `Ctrl/Cmd+K` 也不会出现。隐藏用 CSS 而不是 `v-if`：根节点保持单元素，
   宿主透传的 class 才落得上（`v-if` 为假时根是注释节点，Vue 会报 Extraneous attributes）。 */
@media (max-width: 767.9px) {
  .menu-search-trigger {
    display: none;
  }
}

.menu-search-select {
  width: 100%;
}
</style>
