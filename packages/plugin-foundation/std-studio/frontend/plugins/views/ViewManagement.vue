<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { UiMessage, UiMessageBox, UiInput, UiButton, UiTable, UiTableColumn, UiSwitch, UiDialog, UiForm, UiFormItem, UiAutocomplete, UiIcon, UiInputNumber } from '@zjarlin/ui-overlay'
import { service, type Registry } from '../../kernel/registry'
import type { ViewsService } from './index'
import { openRolePermissionsDialog, openRoleViewsDialog } from './index'
import { filterViewTree, viewTreeOf, type RoleRef, type ViewTreeNode } from './model'

type RuntimeCrudLike = {
  listResources?: () => Promise<Array<{ code: string; label?: string }>>
  refresh?: () => Promise<void>
}

const registry = service<Registry>('std:layout')
const views = service<ViewsService>('std:views')
const router = useRouter()

const keyword = ref('')
const appliedKeyword = ref('')
const loading = ref(false)
const expandAll = ref(true)
const expandKey = ref(0)
const editing = ref<ViewTreeNode>()
const form = ref({ name: '', icon: '', sort: 0, permission: '', visible: true })
const iconSuggestions = [
  { value: 'ep:box', icon: 'ep:box' },
  { value: 'ep:collection', icon: 'ep:collection' },
  { value: 'ep:cpu', icon: 'ep:cpu' },
  { value: 'ep:document', icon: 'ep:document' },
  { value: 'ep:edit-pen', icon: 'ep:edit-pen' },
  { value: 'ep:folder-add', icon: 'ep:folder-add' },
  { value: 'ep:folder-opened', icon: 'ep:folder-opened' },
  { value: 'ep:grid', icon: 'ep:grid' },
  { value: 'ep:home', icon: 'ep:home-filled' },
  { value: 'ep:list', icon: 'ep:list' },
  { value: 'ep:monitor', icon: 'ep:monitor' },
  { value: 'ep:plus', icon: 'ep:plus' },
  { value: 'ep:question-filled', icon: 'ep:question-filled' },
  { value: 'ep:user', icon: 'ep:user' },
  { value: 'activity', icon: 'ep:data-line' },
  { value: 'alert', icon: 'ep:bell' },
  { value: 'blocks', icon: 'ep:set-up' },
  { value: 'box', icon: 'ep:box' },
  { value: 'desktop', icon: 'ep:monitor' },
  { value: 'drafting', icon: 'ep:edit-pen' },
  { value: 'function', icon: 'ep:operation' },
  { value: 'gallery', icon: 'ep:picture' },
  { value: 'home', icon: 'ep:home-filled' },
  { value: 'layers', icon: 'ep:collection' },
  { value: 'market', icon: 'ep:grid' },
  { value: 'network', icon: 'ep:switch' },
  { value: 'pen', icon: 'ep:edit-pen' },
  { value: 'text', icon: 'ep:postcard' },
  { value: 'workflow', icon: 'ep:connection' },
]
const saving = ref(false)
const rolesOpen = ref(false)
const roles = ref<RoleRef[]>([])

const tree = computed<ViewTreeNode[]>(() =>
  filterViewTree(viewTreeOf(Array.from(registry.pages.values()), views.overrides.value), appliedKeyword.value))

function runtimeCrudService(): RuntimeCrudLike | undefined {
  try { return service<RuntimeCrudLike>('std:runtime-crud') } catch { return undefined }
}

function suggestIcons(queryString: string) {
  const query = queryString.trim().toLowerCase()
  return iconSuggestions.filter(({ value }) => !query || value.toLowerCase().includes(query))
}

function search() {
  appliedKeyword.value = keyword.value.trim()
}

function reset() {
  keyword.value = ''
  appliedKeyword.value = ''
}

function toggleExpand() {
  expandAll.value = !expandAll.value
  expandKey.value += 1
}

async function refreshCache() {
  loading.value = true
  try {
    await views.refresh()
    UiMessage.success('视图缓存已刷新')
  } catch (error) {
    UiMessage.error(error instanceof Error ? error.message : String(error))
  } finally { loading.value = false }
}

async function toggleVisible(row: ViewTreeNode, visible: boolean) {
  if (!row.id) return
  try {
    await views.saveOverride({
      viewId: row.id, name: row.name, icon: row.icon || null, sort: row.order,
      hidden: !visible, permission: row.permission || null,
    })
  } catch (error) {
    UiMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function edit(row: ViewTreeNode) {
  if (!row.id) return
  editing.value = row
  form.value = { name: row.name, icon: row.icon, sort: row.order, permission: row.permission, visible: row.visible }
}

async function saveEdit() {
  const row = editing.value
  if (!row?.id || saving.value) return
  if (!form.value.name.trim()) { UiMessage.error('视图名称不能为空'); return }
  saving.value = true
  try {
    await views.saveOverride({
      viewId: row.id,
      name: form.value.name.trim(),
      icon: form.value.icon.trim() || null,
      sort: Number.isFinite(Number(form.value.sort)) ? Number(form.value.sort) : 0,
      hidden: !form.value.visible,
      permission: form.value.permission.trim() || '',
    })
    UiMessage.success('视图已更新')
    editing.value = undefined
  } catch (error) {
    UiMessage.error(error instanceof Error ? error.message : String(error))
  } finally { saving.value = false }
}

async function removeView(row: ViewTreeNode) {
  if (!row.id) return
  const confirmed = await UiMessageBox.confirm(`确定删除视图「${row.name}」？`, '删除视图', {
    type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消',
  }).then(() => true, () => false)
  if (!confirmed) return
  const code = row.id.startsWith('lc_') ? row.id.slice(3) : ''
  const runtime = runtimeCrudService()
  try {
    const resource = code && runtime?.listResources
      ? (await runtime.listResources()).find((item) => item.code === code)
      : undefined
    if (resource && code !== 'runtime_resource') {
      const response = await fetch(`/api/plugins/runtime-crud/runtime_resource/delete?id=${encodeURIComponent(code)}`, { method: 'DELETE' })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        const message = typeof body === 'string' ? body : body?.msg
        throw Error(message ?? `删除失败（${response.status}）`)
      }
      await views.removeOverride(row.id).catch(() => undefined)
      // 元数据删除后重新自举页面，否则侧栏会留着一个取不到数据的空页面。
      await runtime?.refresh?.()
      await views.refresh()
      UiMessage.success('视图已删除')
    } else if (views.overrides.value[row.id]) {
      await views.removeOverride(row.id)
      UiMessage.success('已恢复默认视图配置')
    } else {
      UiMessage.warning('该视图由插件声明，不能在这里删除')
    }
  } catch (error) {
    UiMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function goCreate() {
  void router.push('/system/metadata')
  UiMessage.info('请在「元数据管理」中新建或登记页面，保存后自动出现在视图列表')
}

async function openRoles() {
  try {
    const response = await fetch('/api/plugins/runtime-crud/system_role/page?pageNo=1&pageSize=50')
    const body = await response.json().catch(() => null)
    if (!response.ok) throw Error(typeof body === 'string' ? body : body?.msg ?? `加载角色失败（${response.status}）`)
    roles.value = (body.list ?? [])
      .filter((role: { code?: string }) => role.code && role.code !== 'admin')
      .map((role: { code: string; name?: string }) => ({ code: role.code, name: role.name || role.code }))
    rolesOpen.value = true
  } catch (error) {
    UiMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function authorize(role: RoleRef) {
  rolesOpen.value = false
  openRoleViewsDialog(views, registry, role)
}

function authorizePermissions(role: RoleRef) {
  rolesOpen.value = false
  openRolePermissionsDialog(role)
}
</script>

<template>
  <section class="p-4">
    <div class="flex flex-wrap items-center gap-2 mb-3">
      <span class="text-sm">视图名称</span>
      <UiInput v-model="keyword" placeholder="请输入视图名称" clearable style="width: 200px" @keyup.enter="search" />
      <UiButton :icon="'ep:search'" @click="search">搜索</UiButton>
      <UiButton :icon="'ep:refresh'" @click="reset">重置</UiButton>
      <UiButton :icon="'ep:plus'" type="primary" @click="goCreate">新增</UiButton>
      <UiButton :icon="'ep:arrow-down'" @click="toggleExpand">{{ expandAll ? '折叠' : '展开' }}</UiButton>
      <UiButton :icon="'ep:refresh'" :loading="loading" @click="refreshCache">刷新视图缓存</UiButton>
      <UiButton @click="openRoles">角色授权</UiButton>
    </div>
    <UiTable :key="expandKey" :data="tree" row-key="key" :default-expand-all="expandAll"
      :tree-props="{ children: 'children' }" border empty-text="暂无视图">
      <UiTableColumn label="视图名称" min-width="200">
        <template #default="{ row }">{{ row.name }}</template>
      </UiTableColumn>
      <UiTableColumn label="图标" width="110">
        <template #default="{ row }">{{ row.icon || '—' }}</template>
      </UiTableColumn>
      <UiTableColumn prop="order" label="排序" width="80" />
      <UiTableColumn label="权限标识" min-width="160">
        <template #default="{ row }">{{ row.permission || '—' }}</template>
      </UiTableColumn>
      <UiTableColumn label="组件路径" min-width="220">
        <template #default="{ row }">{{ row.componentPath || '—' }}</template>
      </UiTableColumn>
      <UiTableColumn label="组件名称" min-width="180">
        <template #default="{ row }">{{ row.componentName || '—' }}</template>
      </UiTableColumn>
      <UiTableColumn label="导航栏显示" width="100" align="center">
        <template #default="{ row }">
          <UiSwitch v-if="!row.directory" :model-value="row.visible" @change="(value: string | number | boolean) => toggleVisible(row, Boolean(value))" />
          <span v-else>—</span>
        </template>
      </UiTableColumn>
      <UiTableColumn label="操作" width="190" fixed="right">
        <template #default="{ row }">
          <UiButton size="small" link type="primary" :disabled="row.directory" @click="edit(row)">修改</UiButton>
          <UiButton size="small" link type="primary" @click="goCreate">新增</UiButton>
          <UiButton size="small" link type="danger" :disabled="row.directory" @click="removeView(row)">删除</UiButton>
        </template>
      </UiTableColumn>
    </UiTable>
  </section>

  <UiDialog :model-value="editing !== undefined" :title="`修改视图 · ${editing?.name ?? ''}`" width="min(520px, 94vw)"
    append-to-body :close-on-click-modal="false" @update:model-value="(value: boolean) => { if (!value) editing = undefined }">
    <UiForm label-position="top">
      <UiFormItem label="视图名称" required>
        <UiInput v-model="form.name" maxlength="120" />
      </UiFormItem>
      <UiFormItem label="图标">
        <UiAutocomplete
          v-model="form.icon"
          :fetch-suggestions="suggestIcons"
          placeholder="输入图标名称，如 ep:grid"
          clearable
          class="w-full"
        >
          <template #default="{ item }">
            <div class="flex items-center gap-2">
              <UiIcon><component :is="item.icon" /></UiIcon>
              <span>{{ item.value }}</span>
            </div>
          </template>
        </UiAutocomplete>
      </UiFormItem>
      <UiFormItem label="排序">
        <UiInputNumber v-model="form.sort" :step="1" />
      </UiFormItem>
      <UiFormItem label="权限标识">
        <UiInput v-model="form.permission" />
      </UiFormItem>
      <UiFormItem label="导航栏显示">
        <UiSwitch v-model="form.visible" />
      </UiFormItem>
    </UiForm>
    <template #footer>
      <UiButton @click="editing = undefined">取消</UiButton>
      <UiButton type="primary" :loading="saving" @click="saveEdit">保存</UiButton>
    </template>
  </UiDialog>

  <UiDialog v-model="rolesOpen" title="角色授权" width="min(420px, 94vw)" append-to-body>
    <div v-if="!roles.length" class="text-sm text-gray-500">暂无可用角色</div>
    <div v-for="role in roles" :key="role.code" class="flex items-center justify-between py-2">
      <span>{{ role.name }}（{{ role.code }}）</span>
      <span class="flex gap-2">
        <UiButton type="primary" link @click="authorize(role)">视图权限</UiButton>
        <UiButton type="primary" link @click="authorizePermissions(role)">权限码</UiButton>
      </span>
    </div>
  </UiDialog>
</template>
