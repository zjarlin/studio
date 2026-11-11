<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  ArrowRight,
  FolderOpened,
  Monitor,
  Grid,
  DataAnalysis,
  Connection,
  SetUp,
  Operation,
  Share,
  StarFilled,
  WarningFilled,
  Link
} from '@element-plus/icons-vue'
import { useI18n } from '../host/i18n'
import type { ScadaView } from './desktop'
import type { WorkshopTab, WorkspaceTool } from './useProjectWorkspace'
import WorkspaceContextMenu from './WorkspaceContextMenu.vue'
import type { ContextMenuItem } from './context-menu'

const props = defineProps<{
  views: ScadaView[]
  selectedViewId: string
  startViewId: string
  tool: WorkspaceTool
  /** 工作台内当前的页签；两个入口共用 tool=workshop，只能靠页签区分选中态。 */
  workshopTab: WorkshopTab
  /** 当前宿主实际提供的工具；未提供的入口不渲染，避免点了必失败。 */
  tools: WorkspaceTool[]
  disabled: boolean
  canManage: boolean
  /** 宿主有没有画面回收站；没有时不显示入口。 */
  canRecycle?: boolean
}>()
const emit = defineEmits<{
  selectView: [id: string]
  selectTool: [tool: WorkspaceTool, tab?: WorkshopTab]
  create: []
  recycle: []
  viewCommand: [command: ViewAction, view: ScadaView]
}>()

type ViewAction = 'rename' | 'duplicate' | 'delete'
const viewActions: ViewAction[] = ['rename', 'duplicate', 'delete']
const isViewAction = (command: string): command is ViewAction =>
  viewActions.includes(command as ViewAction)

const { t } = useI18n()
const drawingExpanded = ref(true)
// 图元工坊与接口库各自是一个侧栏入口（与大屏/变量/函数同级），
// 顶栏的页签切换只是同一 URL 状态的第二个视图，不另存一份选择。
// 变量 / 函数 / 设备工作台 / 流程编排暂不开放（2026-11-11 用户决定先只用接口库），
// 入口从这里撤掉但工具本身保留：旧的 tool= 深链接仍能打开，不静默落到别的页面。
// 恢复时把 `hidden` 去掉即可，不需要再改导航结构。
const entries = [
  { tool: 'workshop', tab: 'symbols', label: 'scada.workshopSymbols', icon: Grid },
  { tool: 'workshop', tab: 'apis', label: 'scada.workshopApis', icon: Link },
  { tool: 'variables', label: 'scada.variables', icon: Operation, hidden: true },
  { tool: 'functions', label: 'scada.functions', icon: SetUp, hidden: true },
  { tool: 'devices', label: 'scada.toolDevices', icon: Connection, hidden: true },
  { tool: 'flows', label: 'scada.toolFlows', icon: Share, hidden: true }
] as const

// 工作台两个入口只在宿主真的提供工作台时出现（子集宿主可能没有图元库）。
const visibleEntries = computed(() =>
  entries.filter((entry) => !('hidden' in entry && entry.hidden) && props.tools.includes(entry.tool))
)

/** 入口是否命中当前工具：工作台还要比对页签，否则两个入口会同时高亮。 */
function isEntryActive(entry: (typeof entries)[number]) {
  if (props.tool !== entry.tool) return false
  return !entry.tab || props.workshopTab === entry.tab
}

type MenuTarget = 'group' | 'view'
interface MenuState {
  open: boolean
  x: number
  y: number
  target: MenuTarget
  view: ScadaView | null
}
const menu = ref<MenuState>({
  open: false,
  x: 0,
  y: 0,
  target: 'group',
  view: null
})

const menuItems = computed<ContextMenuItem[]>(() => {
  if (!menu.value.open) return []
  if (menu.value.target === 'group') {
    return [
      {
        command: 'create',
        label: t('scada.viewCreate'),
        disabled: props.disabled || !props.canManage
      },
      ...(props.canRecycle === false
        ? []
        : [
            {
              command: 'recycle' as const,
              label: t('scada.viewRecycleShort'),
              disabled: props.disabled || !props.canManage
            }
          ])
    ]
  }
  const view = menu.value.view
  if (!view) return []
  return [
    { command: 'rename', label: t('scada.viewRename'), disabled: props.disabled },
    {
      command: 'duplicate',
      label: t('scada.viewDuplicate'),
      disabled: props.disabled || view.editor !== 'drawing'
    },
    {
      command: 'delete',
      label: t('scada.viewDelete'),
      disabled: props.disabled,
      danger: true,
      divided: true
    }
  ]
})

function openMenu(x: number, y: number, target: MenuTarget, view: ScadaView | null = null) {
  menu.value = { open: true, x, y, target, view }
}

function closeMenu() {
  if (!menu.value.open) return
  menu.value = { ...menu.value, open: false, view: null }
}

function openGroupMenu(event: Event) {
  event.preventDefault()
  const pointer = event as MouseEvent
  openMenu(pointer.clientX, pointer.clientY, 'group')
}

function openViewMenu(event: Event, view: ScadaView) {
  event.preventDefault()
  const pointer = event as MouseEvent
  openMenu(pointer.clientX, pointer.clientY, 'view', view)
}

function openFromKeyboard(event: Event, target: MenuTarget, view: ScadaView | null = null) {
  if (!(event instanceof KeyboardEvent)) return
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect()
  if (!rect) return
  openMenu(rect.left + 8, rect.bottom, target, view)
}

function handleCommand(command: string) {
  const { target, view } = menu.value
  closeMenu()
  if (target === 'group') {
    if (command === 'create') emit('create')
    if (command === 'recycle') emit('recycle')
    return
  }
  if (view && isViewAction(command)) emit('viewCommand', command, view)
}

function menuOpenFor(target: MenuTarget, view: ScadaView | null = null) {
  if (!menu.value.open || menu.value.target !== target) return false
  return target === 'group' || menu.value.view?.id === view?.id
}

watch(
  () => [props.tool, props.selectedViewId],
  () => {
    if (props.tool === 'drawing') {
      drawingExpanded.value = true
    }
  }
)
</script>

<template>
  <nav class="workspace-navigation" :aria-label="t('scada.workspaceTools')">
    <ul class="navigation-tree">
      <li>
        <button
          type="button"
          class="tree-entry drawing-group"
          :class="{ 'menu-target': menuOpenFor('group') }"
          :title="`${t('scada.views')} · ${t('scada.viewGroupMenuHint')}`"
          :aria-expanded="drawingExpanded"
          aria-haspopup="menu"
          @click="drawingExpanded = !drawingExpanded"
          @contextmenu="openGroupMenu"
          @keydown="openFromKeyboard($event, 'group')"
        >
          <ArrowRight class="disclosure" :class="{ expanded: drawingExpanded }" />
          <FolderOpened />
          <span class="entry-label">{{ t('scada.views') }}</span>
          <span class="view-count">{{ views.length }}</span>
        </button>
        <ul v-if="drawingExpanded" class="drawing-children">
          <li
            v-for="view in views"
            :key="view.id"
            class="view-row"
            :class="{
              selected:
                (view.editor === 'dashboard' ? tool === 'dashboards' : tool === 'drawing') &&
                view.id === selectedViewId,
              'menu-target': menuOpenFor('view', view)
            }"
            @contextmenu="view.editor === 'drawing' && openViewMenu($event, view)"
          >
            <button
              type="button"
              class="tree-entry view-entry"
              :title="
                view.editor === 'dashboard'
                  ? `${view.name} · ${t('scada.dashboardViewHint')}`
                  : `${view.name} · ${t('scada.viewRowMenuHint')}`
              "
              :aria-label="view.editor === 'dashboard' ? `${view.name} ${t('scada.dashboardView')}` : view.name"
              :aria-haspopup="view.editor === 'drawing' ? 'menu' : undefined"
              :aria-current="
                (view.editor === 'dashboard' ? tool === 'dashboards' : tool === 'drawing') &&
                view.id === selectedViewId
                  ? 'page'
                  : undefined
              "
              :disabled="disabled"
              @click="$emit('selectView', view.id)"
              @keydown="view.editor === 'drawing' && openFromKeyboard($event, 'view', view)"
            >
              <DataAnalysis v-if="view.editor === 'dashboard'" />
              <Monitor v-else />
              <span class="entry-label">{{ view.name }}</span>
              <span v-if="view.editor === 'dashboard'" class="view-kind">{{
                t('scada.dashboardView')
              }}</span>
              <WarningFilled
                v-else-if="view.editor !== 'drawing'"
                :aria-label="t('scada.legacyView')"
              />
              <StarFilled
                v-if="view.id === startViewId"
                class="startup-icon"
                :aria-label="t('scada.startupView')"
              />
            </button>
          </li>
          <!-- 没有大屏时保留唯一入口：点进大屏编辑器，从它的工具栏菜单新建第一张。 -->
          <li v-if="!views.some((view) => view.editor === 'dashboard')">
            <button
              type="button"
              class="tree-entry view-entry"
              :class="{ selected: tool === 'dashboards' }"
              :title="t('scada.dashboardEmptyHint')"
              :aria-current="tool === 'dashboards' ? 'page' : undefined"
              :disabled="disabled"
              @click="$emit('selectTool', 'dashboards')"
            >
              <DataAnalysis />
              <span class="entry-label">{{ t('scada.dashboardView') }}</span>
            </button>
          </li>
          <li v-if="!views.length" class="empty-views">{{ t('scada.noViewsHint') }}</li>
        </ul>
      </li>
      <li v-for="entry in visibleEntries" :key="entry.label">
        <button
          type="button"
          class="tree-entry tool-entry"
          :class="{ selected: isEntryActive(entry) }"
          :aria-current="isEntryActive(entry) ? 'page' : undefined"
          :disabled="disabled"
          @click="$emit('selectTool', entry.tool, entry.tab)"
        >
          <component :is="entry.icon" />
          <span class="entry-label">{{ t(entry.label) }}</span>
        </button>
      </li>
    </ul>
    <WorkspaceContextMenu
      v-if="menu.open"
      :x="menu.x"
      :y="menu.y"
      :items="menuItems"
      :label="t('scada.viewActions')"
      @command="handleCommand"
      @close="closeMenu"
    />
  </nav>
</template>

<style scoped src="./WorkspaceNavigation.css" />
