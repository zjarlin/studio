<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElButton, ElDialog, ElOption, ElSelect } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { createNavigationSearchEntries, filterNavigationEntries } from './search.mjs'
import type { NavigationItem } from './types'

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

const listenShortcut = (event: KeyboardEvent) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') {
    return
  }
  if (event.isComposing || event.repeat) {
    return
  }
  event.preventDefault()
  openSearch()
  void focusSearch()
}

onMounted(() => window.addEventListener('keydown', listenShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', listenShortcut))
</script>

<template>
  <ElButton
    class="menu-search-trigger"
    text
    :icon="Search"
    :aria-label="title"
    aria-keyshortcuts="Control+k Meta+k"
    @click="openSearch"
  >
    <span class="menu-search-trigger__label">{{ title }}</span>
  </ElButton>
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
.menu-search-trigger {
  flex-shrink: 0;
  color: var(--top-header-text-color, var(--el-text-color-primary));
}

.menu-search-select {
  width: 100%;
}

@media (max-width: 640px) {
  .menu-search-trigger__label {
    display: none;
  }
}
</style>
