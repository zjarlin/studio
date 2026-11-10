<script setup lang="ts">
import { computed, ref } from 'vue'
import { MoreFilled } from '@element-plus/icons-vue'
import { useI18n } from 'vue-i18n'
import { dashboardMessages } from './messages'
import WorkspaceContextMenu from '../workspace/WorkspaceContextMenu.vue'
import type { ContextMenuItem } from '../workspace/context-menu'

export interface ToolbarDashboard {
  id: string
  code: string
  name: string
}
export interface ToolbarTemplate {
  id: string
  name: string
}

const props = defineProps<{
  dashboards: ToolbarDashboard[]
  templates: ToolbarTemplate[]
  currentCode: string
  currentId: string
  mode: 'edit' | 'run'
  saving: boolean
  legacy: { key: string; name: string } | null
  /** 嵌在画面工作台时由导航树选择大屏，工具栏不再放第二个选择框。 */
  showSelect?: boolean
}>()
const emit = defineEmits<{
  select: [code: string]
  create: [templateId: string]
  rename: []
  save: []
  remove: []
  toggleMode: []
  fullscreen: []
  publish: []
}>()

const { t } = useI18n({ useScope: 'local', messages: dashboardMessages })
const menu = ref({ open: false, x: 0, y: 0 })
const legacy = computed(() => props.legacy)

// 工具栏只留选择框与菜单按钮：新建、改名、删除、运行相关操作统一走右键菜单，
// 与画面树共用同一套菜单组件与键盘行为（Shift+F10 / 菜单键）。
const items = computed<ContextMenuItem[]>(() => {
  if (!menu.value.open || props.legacy) return []
  return [
    ...props.templates.map((template) => ({
      command: `create:${template.id}`,
      label: `${t('newDashboard')} · ${template.name}`
    })),
    { command: 'rename', label: t('rename'), disabled: !props.currentCode, divided: true },
    { command: 'save', label: t('save'), disabled: !props.currentId || props.saving },
    { command: 'remove', label: t('remove'), disabled: !props.currentId, danger: true },
    {
      command: 'toggle-mode',
      label: props.mode === 'edit' ? t('modeRun') : t('modeEdit'),
      divided: true
    },
    { command: 'fullscreen', label: t('fullscreen') },
    { command: 'publish', label: t('publish') }
  ]
})

function openMenu(x: number, y: number) {
  menu.value = { open: true, x, y }
}

function closeMenu() {
  menu.value = { ...menu.value, open: false }
}

function openFromPointer(event: Event) {
  event.preventDefault()
  if (props.legacy) return
  const pointer = event as MouseEvent
  openMenu(pointer.clientX, pointer.clientY)
}

function openFromKeyboard(event: Event) {
  if (!(event instanceof KeyboardEvent) || props.legacy) return
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect()
  if (!rect) return
  openMenu(rect.left, rect.bottom)
}

function run(command: string) {
  closeMenu()
  if (command.startsWith('create:')) {
    emit('create', command.slice('create:'.length))
    return
  }
  if (command === 'publish') return emit('publish')
  if (command === 'fullscreen') return emit('fullscreen')
  if (command === 'toggle-mode') return emit('toggleMode')
  if (command === 'rename') return emit('rename')
  if (command === 'save') return emit('save')
  if (command === 'remove') return emit('remove')
}
</script>

<template>
  <header
    class="dashboard-toolbar"
    :title="t('menuHint')"
    @contextmenu="openFromPointer"
    @keydown="openFromKeyboard"
  >
    <el-select
      v-if="showSelect !== false"
      class="dashboard-select"
      :model-value="legacy ? `legacy:${legacy.key}` : currentCode"
      :placeholder="t('dashboards')"
      @change="emit('select', $event)"
    >
      <el-option v-if="legacy" :label="legacy.name" :value="`legacy:${legacy.key}`" />
      <el-option
        v-for="item in dashboards"
        :key="item.id"
        :label="item.name"
        :value="item.code"
      />
    </el-select>
    <el-button
      :icon="MoreFilled"
      :aria-label="t('menu')"
      :title="t('menuHint')"
      :disabled="Boolean(legacy)"
      size="small"
      aria-haspopup="menu"
      @click="openFromPointer"
    />
    <WorkspaceContextMenu
      v-if="menu.open"
      :x="menu.x"
      :y="menu.y"
      :items="items"
      :label="t('menu')"
      @command="run"
      @close="closeMenu"
    />
  </header>
</template>

<style scoped>
.dashboard-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dashboard-select {
  width: 240px;
}
</style>
