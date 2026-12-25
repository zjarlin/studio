<template>
  <Dialog v-model="visible" :title="tr('sidebarMenuAdmin.groupTitle')" width="520px">
    <UiForm label-width="96px" @submit.prevent>
      <UiFormItem :label="tr('sidebarMenuAdmin.currentView')">
        <UiTag>{{ targetLabel }}</UiTag>
      </UiFormItem>
      <UiFormItem v-if="!createGroup" :label="tr('sidebarMenuAdmin.targetGroup')">
        <UiTreeSelect
          v-model="parentValue"
          :data="groupTree"
          :props="treeProps"
          node-key="id"
          check-strictly
          clearable
          class="w-full"
          :placeholder="tr('sidebarMenuAdmin.rootGroup')"
        />
      </UiFormItem>
      <UiFormItem :label="tr('sidebarMenuAdmin.groupMode')">
        <UiCheckbox v-model="createGroup">{{ tr('sidebarMenuAdmin.createGroup') }}</UiCheckbox>
      </UiFormItem>
      <template v-if="createGroup">
        <UiFormItem :label="tr('sidebarMenuAdmin.groupName')" required>
          <UiInput v-model="groupName" :placeholder="tr('sidebarMenuAdmin.groupName')" />
        </UiFormItem>
        <UiFormItem :label="tr('sidebarMenuAdmin.groupPath')" required>
          <UiInput v-model="groupPath" placeholder="maintenance" />
        </UiFormItem>
      </template>
    </UiForm>
    <template #footer>
      <UiButton :disabled="busy" type="primary" @click="submit">确 定</UiButton>
      <UiButton @click="visible = false">取 消</UiButton>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { UiForm, UiFormItem, UiTag, UiTreeSelect, UiCheckbox, UiInput, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { createTranslator } from '@zjarlin/i18n/host'
import { toIntText } from '@zjarlin/ui-foundation/value/id'
import { MenuService, type MenuVO, type MenuWriteForm } from '@zjarlin/system-user-ui/shared'
import { RuntimeCrudService } from '@zjarlin/runtime-crud-ui/shared'
import { ref } from 'vue'
import {
  applyGroupToDefinition,
  directoryTreeOf,
  groupPathOf,
  type MenuGroupNode
} from './menu-group.mjs'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarMenuTarget } from './types'
/**
 * 「移入分组」弹窗：系统菜单改 `parent_id`，运行期资源改
 * `definition.menu.parentPath`（目录绝对路径）。
 *
 * 新建分组时先建目录、再挂靠；挂靠失败会把刚建的目录删掉，避免侧栏留下
 * 一个看得见点不动的空目录。目录候选只收 `type = 1`，且排除目标自身子树，
 * 否则后端会拒绝，用户却要等保存后才知道。
 */
const menu = useService(MenuService)
const runtimeCrud = useService(RuntimeCrudService, { optional: true })
const message = useMessage()
const translate = createTranslator()
const zh = sidebarMenuAdminMessages['zh-CN'] as Record<string, string>
const tr = (key: keyof (typeof sidebarMenuAdminMessages)['zh-CN']): string =>
  translate(key, zh[key])
const visible = ref(false)
const busy = ref(false)
const target = ref<SidebarMenuTarget>()
const targetLabel = ref('')
const groupTree = ref<MenuGroupNode[]>([])
const parentValue = ref('0')
const createGroup = ref(false)
const groupName = ref('')
const groupPath = ref('')
let rows: MenuVO[] = []
const treeProps = { label: 'name', children: 'children' } as const
const open = async (next: SidebarMenuTarget) => {
  visible.value = true
  busy.value = true
  target.value = { ...next }
  targetLabel.value = next.label
  parentValue.value = '0'
  createGroup.value = false
  groupName.value = ''
  groupPath.value = ''
  try {
    rows = await menu.getMenuList({})
    // 把目标自身与整棵子树从候选里去掉：后端 `change-parent` 会拒绝成环，
    // 提前不展示比保存后报错更好。
    const excluded = next.runtimeResource ? new Set<string>() : subtreeIdsOf(next.menuId)
    const candidates = rows.filter((row) => !excluded.has(String(row.id)))
    groupTree.value = [{
      id: '0',
      name: tr('sidebarMenuAdmin.rootGroup'),
      path: '',
      children: directoryTreeOf(candidates)
    }]
    if (next.runtimeResource) {
      if (!runtimeCrud) {
        message.error('运行期资源服务不可用')
        visible.value = false
        return
      }
      const row = await runtimeCrud.definition(next.runtimeResource)
      parentValue.value = groupIdOfPath(row.definition) || '0'
    } else {
      parentValue.value = toIntText(next.menuParentId) ?? '0'
      if (!directoryIdsOf(rows).has(parentValue.value)) parentValue.value = '0'
    }
  } catch (error) {
    visible.value = false
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    busy.value = false
  }
}
defineExpose({ open })
const emit = defineEmits<{ success: [] }>()
const submit = async () => {
  const node = target.value
  if (!node) return
  busy.value = true
  let createdId: string | undefined
  try {
    let groupId = String(parentValue.value ?? '0')
    let groupAbsolutePath = ''
    if (createGroup.value) {
      const name = groupName.value.trim()
      if (name === '') throw new Error(tr('sidebarMenuAdmin.groupNameRequired'))
      const path = rootPathOf(groupPath.value)
      if (path === '') throw new Error(tr('sidebarMenuAdmin.groupPathRequired'))
      const existing = rows.find((row) =>
        Number(row.type) === 1 &&
        (toIntText(row.parentId) ?? '0') === '0' &&
        String(row.path ?? '') === path
      )
      if (existing) throw new Error(`分组地址已存在：${path}`)
      const roots = rows.filter((row) =>
        Number(row.type) === 1 && (toIntText(row.parentId) ?? '0') === '0'
      )
      const sort = Math.max(0, ...roots.map((row) => Number(row.sort) || 0)) + 1
      const result = await menu.createMenu({
        name,
        path,
        type: 1,
        parentId: 0,
        sort,
        permission: '',
        icon: '',
        component: '',
        componentName: '',
        visible: true,
        keepAlive: true
      } satisfies MenuWriteForm)
      createdId = createdMenuId(result)
      // 创建接口在真实后端回 `modifiedEntity`（带 id），夹具可能只回 `true`；
      // 两条路都以重新取回的行作为唯一事实：编号与绝对路径不能靠猜。
      rows = await menu.getMenuList({})
      const created = (createdId
        ? rows.find((row) => String(row.id) === createdId)
        : undefined) ?? rows.find((row) =>
        Number(row.type) === 1 &&
        (toIntText(row.parentId) ?? '0') === '0' &&
        String(row.path ?? '') === path &&
        String(row.name ?? '') === name
      )
      if (!created) throw new Error('新建分组后未能取到分组编号')
      createdId = String(created.id)
      groupId = createdId
      groupAbsolutePath = groupPathOf(rows, groupId)
    } else if (groupId !== '0') {
      if (!directoryIdsOf(rows).has(groupId)) {
        throw new Error(tr('sidebarMenuAdmin.groupSelectRequired'))
      }
      groupAbsolutePath = groupPathOf(rows, groupId)
      if (groupAbsolutePath === '') throw new Error(tr('sidebarMenuAdmin.groupSelectRequired'))
    }
    if (node.runtimeResource) {
      if (!runtimeCrud) throw new Error('运行期资源服务不可用')
      const parentPath = groupId === '0' ? '' : groupAbsolutePath
      const row = await runtimeCrud.definition(node.runtimeResource)
      const next = applyGroupToDefinition(String(row.definition ?? ''), parentPath)
      await runtimeCrud.saveDefinition(node.runtimeResource, JSON.parse(next) as Record<string, unknown>)
    } else {
      const nodeId = toIntText(node.menuId)
      if (nodeId === undefined) throw new Error('菜单编号缺失，请刷新后重试')
      await menu.changeParent({
        nodeId,
        parentId: groupId === '0' ? 0 : groupId
      })
    }
    createdId = undefined
    visible.value = false
    message.success(tr('sidebarMenuAdmin.groupSaved'))
    emit('success')
  } catch (error) {
    // 先建组后挂靠：挂靠失败不能留下空目录。删除失败也不掩盖原始错误。
    if (createdId !== undefined) {
      try {
        await menu.deleteMenu(createdId)
      } catch {
        // 原错误更重要。
      }
    }
    message.error(error instanceof Error ? error.message : tr('sidebarMenuAdmin.groupSaveFailed'))
    console.error(error)
  } finally {
    busy.value = false
  }
}
/** 新建接口的真实响应是 `modifiedEntity`；夹具可能回 `true`。 */
function createdMenuId(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined
  return toIntText((result as { id?: unknown }).id)
}
/** 目标节点与全部后代编号；目标不是系统菜单行时为空集合。 */
function subtreeIdsOf(menuId: unknown): Set<string> {
  const root = toIntText(menuId)
  const excluded = new Set<string>()
  if (root === undefined) return excluded
  excluded.add(root)
  let changed = true
  while (changed) {
    changed = false
    for (const row of rows) {
      const id = String(row.id)
      if (excluded.has(id)) continue
      if (excluded.has(toIntText(row.parentId) ?? '0')) {
        excluded.add(id)
        changed = true
      }
    }
  }
  return excluded
}
function directoryIdsOf(source: readonly MenuVO[]): Set<string> {
  return new Set(source.filter((row) => Number(row.type) === 1).map((row) => String(row.id)))
}
/** 运行期资源定义里的 `menu.parentPath` → 目录行编号；没有或不存在时回根。 */
function groupIdOfPath(definitionText: unknown): string {
  try {
    const definition = JSON.parse(String(definitionText ?? '{}')) as {
      menu?: { parentPath?: unknown }
    }
    const parentPath = String(definition.menu?.parentPath ?? '')
    if (parentPath === '') return ''
    const targetRow = rows.find((row) =>
      Number(row.type) === 1 && groupPathOf(rows, row.id) === parentPath
    )
    return targetRow ? String(targetRow.id) : ''
  } catch {
    return ''
  }
}
/** 根目录地址统一成以 `/` 开头、不带尾斜杠；空白仍是空串。 */
function rootPathOf(value: string): string {
  const text = value.trim().replace(/\/+$/, '')
  if (text === '') return ''
  return text.charAt(0) === '/' ? text : `/${text}`
}
</script>
