<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiDialog, UiButton, UiAlert, UiSwitch, UiTree } from '@zjarlin/ui-overlay'
import { computed, nextTick, onMounted, ref } from 'vue'
import type { RoleRef } from './model'
type MenuNode = {
  metaId: string
  name: string
  permission: string
  type: number
  parentMetaId: string | null
}
type TreeNode = {
  key: string
  label: string
  permission: string
  disabled: boolean
  children: TreeNode[]
}
const props = defineProps<{
  role: RoleRef
  onSaved?: () => void
  onClosed?: () => void
}>()
const tree = ref<TreeNode[]>([])
const allPermissions = computed(() => {
  const codes: string[] = []
  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      if (node.permission) codes.push(node.permission)
      walk(node.children)
    }
  }
  walk(tree.value)
  return [...new Set(codes)]
})
const treeRef = ref<{ setCheckedKeys: (keys: string[]) => void; getCheckedKeys: () => string[]; getHalfCheckedKeys: () => string[] }>()
const checkedKeys = ref<string[]>([])
const loading = ref(true)
const saving = ref(false)
const open = ref(true)
const expandAll = ref(true)
const treeKey = ref(0)
const nodeAll = ref(false)
/** 把扁平的菜单目录按 parentMetaId 组树；没有权限码的节点只作目录、不可勾选。 */
function buildTree(menus: MenuNode[]): TreeNode[] {
  const byMeta = new Map<string, TreeNode>()
  for (const menu of menus) {
    byMeta.set(menu.metaId, {
      key: menu.metaId,
      label: menu.permission ? `${menu.name} · ${menu.permission}` : menu.name,
      permission: menu.permission,
      disabled: !menu.permission,
      children: [],
    })
  }
  const roots: TreeNode[] = []
  for (const menu of menus) {
    const node = byMeta.get(menu.metaId)!
    const parent = menu.parentMetaId ? byMeta.get(menu.parentMetaId) : undefined
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}
function checkedPermissions(): string[] {
  if (!treeRef.value) return []
  const keys = [...treeRef.value.getCheckedKeys(), ...treeRef.value.getHalfCheckedKeys()]
  const metaToPermission = new Map<string, string>()
  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      if (node.permission) metaToPermission.set(node.key, node.permission)
      walk(node.children)
    }
  }
  walk(tree.value)
  return [...new Set(keys.map((key) => metaToPermission.get(key)).filter((code): code is string => !!code))]
}
function syncChecked() {
  checkedKeys.value = treeRef.value?.getCheckedKeys() ?? []
  nodeAll.value = allPermissions.value.length > 0 && checkedPermissions().length === allPermissions.value.length
}
function setChecked(keys: string[]) {
  checkedKeys.value = [...keys]
  treeRef.value?.setCheckedKeys(keys)
}
function toggleAll(value: boolean | string | number) {
  const on = Boolean(value)
  const keys: string[] = []
  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      if (node.permission && on) keys.push(node.key)
      walk(node.children)
    }
  }
  walk(tree.value)
  nodeAll.value = on
  setChecked(keys)
  syncChecked()
}
async function toggleExpand(value: boolean | string | number) {
  expandAll.value = Boolean(value)
  treeKey.value += 1
  await nextTick()
  treeRef.value?.setCheckedKeys(checkedKeys.value)
}
function close() {
  open.value = false
  props.onClosed?.()
}
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    const response = await fetch('/api/role-permissions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: props.role.code, permissions: checkedPermissions() }),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) throw Error(typeof body === 'string' ? body : body?.msg ?? `保存失败（${response.status}）`)
    useMessage().success('角色权限码已保存，下次登录或刷新会话后生效')
    props.onSaved?.()
    close()
  } catch (error) {
    useMessage().error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}
onMounted(async () => {
  try {
    const [catalogResponse, permsResponse] = await Promise.all([
      fetch('/api/menu-catalog'),
      fetch(`/api/role-permissions?role=${encodeURIComponent(props.role.code)}`),
    ])
    const catalog = await catalogResponse.json().catch(() => null)
    const perms = await permsResponse.json().catch(() => null)
    if (!catalogResponse.ok || !permsResponse.ok) {
      throw Error(typeof catalog === 'string' ? catalog : typeof perms === 'string' ? perms : '加载权限数据失败')
    }
    tree.value = buildTree((catalog?.menus ?? []) as MenuNode[])
    const selected = new Set<string>((perms?.permissions ?? []) as string[])
    const keys: string[] = []
    const walk = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (node.permission && selected.has(node.permission)) keys.push(node.key)
        walk(node.children)
      }
    }
    walk(tree.value)
    await nextTick()
    setChecked(keys)
    syncChecked()
  } catch (error) {
    useMessage().error(error instanceof Error ? error.message : String(error))
  } finally {
    loading.value = false
  }
})
</script>
<template>
  <UiDialog :model-value="open" :title="`权限码 · ${role.name}（${role.code}）`" width="min(720px, 94vw)"
    append-to-body :close-on-click-modal="saving" @update:model-value="(value: boolean) => { if (!value) close() }">
    <UiAlert type="info" :closable="false" class="mb-3"
      title="勾选的角色权限码会在下次登录或刷新会话后下发到前端 checkPermi；admin 无需配置，始终拥有全部权限。" />
    <div class="flex flex-wrap items-center gap-3 mb-2">
      <span class="text-sm">全选/全不选</span>
      <UiSwitch v-model="nodeAll" inline-prompt active-text="是" inactive-text="否" @change="toggleAll" />
      <span class="text-sm">全部展开/折叠</span>
      <UiSwitch v-model="expandAll" inline-prompt active-text="展开" inactive-text="折叠" @change="toggleExpand" />
    </div>
    <div v-loading="loading" class="max-h-420px overflow-auto border rounded p-2">
      <UiTree :key="treeKey" ref="treeRef" :data="tree" node-key="key" show-checkbox :default-expand-all="expandAll"
        :props="{ label: 'label', children: 'children', disabled: 'disabled' }"
        empty-text="暂无权限码声明，请先同步菜单目录" @check="syncChecked" />
    </div>
    <template #footer>
      <UiButton :disabled="loading || saving" @click="close">取消</UiButton>
      <UiButton type="primary" :loading="saving" :disabled="loading" @click="save">确定</UiButton>
    </template>
  </UiDialog>
</template>
