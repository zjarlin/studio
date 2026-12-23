<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowDown, Bell, Box, Collection, Connection, Cpu, DataLine, Document, EditPen,
  FolderAdd, FolderOpened, Grid, HomeFilled, List, Monitor, Operation, Picture, Plus,
  Postcard, QuestionFilled, Refresh, Search, SetUp, Switch, User,
} from '@element-plus/icons-vue'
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
  { value: 'ep:box', icon: Box },
  { value: 'ep:collection', icon: Collection },
  { value: 'ep:cpu', icon: Cpu },
  { value: 'ep:document', icon: Document },
  { value: 'ep:edit-pen', icon: EditPen },
  { value: 'ep:folder-add', icon: FolderAdd },
  { value: 'ep:folder-opened', icon: FolderOpened },
  { value: 'ep:grid', icon: Grid },
  { value: 'ep:home', icon: HomeFilled },
  { value: 'ep:list', icon: List },
  { value: 'ep:monitor', icon: Monitor },
  { value: 'ep:plus', icon: Plus },
  { value: 'ep:question-filled', icon: QuestionFilled },
  { value: 'ep:user', icon: User },
  { value: 'activity', icon: DataLine },
  { value: 'alert', icon: Bell },
  { value: 'blocks', icon: SetUp },
  { value: 'box', icon: Box },
  { value: 'desktop', icon: Monitor },
  { value: 'drafting', icon: EditPen },
  { value: 'function', icon: Operation },
  { value: 'gallery', icon: Picture },
  { value: 'home', icon: HomeFilled },
  { value: 'layers', icon: Collection },
  { value: 'market', icon: Grid },
  { value: 'network', icon: Switch },
  { value: 'pen', icon: EditPen },
  { value: 'text', icon: Postcard },
  { value: 'workflow', icon: Connection },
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
    ElMessage.success('视图缓存已刷新')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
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
    ElMessage.error(error instanceof Error ? error.message : String(error))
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
  if (!form.value.name.trim()) { ElMessage.error('视图名称不能为空'); return }
  saving.value = true
  try {
    await views.saveOverride({
      viewId: row.id,
      name: form.value.name.trim(),
      icon: form.value.icon.trim() || null,
      sort: Number.isFinite(Number(form.value.sort)) ? Number(form.value.sort) : 0,
      hidden: !form.value.visible,
      permission: form.value.permission.trim() || null,
    })
    ElMessage.success('视图已更新')
    editing.value = undefined
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  } finally { saving.value = false }
}

async function removeView(row: ViewTreeNode) {
  if (!row.id) return
  const confirmed = await ElMessageBox.confirm(`确定删除视图「${row.name}」？`, '删除视图', {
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
      ElMessage.success('视图已删除')
    } else if (views.overrides.value[row.id]) {
      await views.removeOverride(row.id)
      ElMessage.success('已恢复默认视图配置')
    } else {
      ElMessage.warning('该视图由插件声明，不能在这里删除')
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}

function goCreate() {
  void router.push('/system/metadata')
  ElMessage.info('请在「元数据管理」中新建或登记页面，保存后自动出现在视图列表')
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
    ElMessage.error(error instanceof Error ? error.message : String(error))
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
      <ElInput v-model="keyword" placeholder="请输入视图名称" clearable style="width: 200px" @keyup.enter="search" />
      <ElButton :icon="Search" @click="search">搜索</ElButton>
      <ElButton :icon="Refresh" @click="reset">重置</ElButton>
      <ElButton :icon="Plus" type="primary" @click="goCreate">新增</ElButton>
      <ElButton :icon="ArrowDown" @click="toggleExpand">{{ expandAll ? '折叠' : '展开' }}</ElButton>
      <ElButton :icon="Refresh" :loading="loading" @click="refreshCache">刷新视图缓存</ElButton>
      <ElButton @click="openRoles">角色授权</ElButton>
    </div>
    <ElTable :key="expandKey" :data="tree" row-key="key" :default-expand-all="expandAll"
      :tree-props="{ children: 'children' }" border empty-text="暂无视图">
      <ElTableColumn label="视图名称" min-width="200">
        <template #default="{ row }">{{ row.name }}</template>
      </ElTableColumn>
      <ElTableColumn label="图标" width="110">
        <template #default="{ row }">{{ row.icon || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn prop="order" label="排序" width="80" />
      <ElTableColumn label="权限标识" min-width="160">
        <template #default="{ row }">{{ row.permission || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="组件路径" min-width="220">
        <template #default="{ row }">{{ row.componentPath || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="组件名称" min-width="180">
        <template #default="{ row }">{{ row.componentName || '—' }}</template>
      </ElTableColumn>
      <ElTableColumn label="导航栏显示" width="100" align="center">
        <template #default="{ row }">
          <ElSwitch v-if="!row.directory" :model-value="row.visible" @change="(value: string | number | boolean) => toggleVisible(row, Boolean(value))" />
          <span v-else>—</span>
        </template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="190" fixed="right">
        <template #default="{ row }">
          <ElButton size="small" link type="primary" :disabled="row.directory" @click="edit(row)">修改</ElButton>
          <ElButton size="small" link type="primary" @click="goCreate">新增</ElButton>
          <ElButton size="small" link type="danger" :disabled="row.directory" @click="removeView(row)">删除</ElButton>
        </template>
      </ElTableColumn>
    </ElTable>
  </section>

  <ElDialog :model-value="editing !== undefined" :title="`修改视图 · ${editing?.name ?? ''}`" width="min(520px, 94vw)"
    append-to-body :close-on-click-modal="false" @update:model-value="(value: boolean) => { if (!value) editing = undefined }">
    <ElForm label-position="top">
      <ElFormItem label="视图名称" required>
        <ElInput v-model="form.name" maxlength="120" />
      </ElFormItem>
      <ElFormItem label="图标">
        <ElAutocomplete
          v-model="form.icon"
          :fetch-suggestions="suggestIcons"
          placeholder="输入图标名称，如 ep:grid"
          clearable
          class="w-full"
        >
          <template #default="{ item }">
            <div class="flex items-center gap-2">
              <ElIcon><component :is="item.icon" /></ElIcon>
              <span>{{ item.value }}</span>
            </div>
          </template>
        </ElAutocomplete>
      </ElFormItem>
      <ElFormItem label="排序">
        <ElInputNumber v-model="form.sort" :step="1" />
      </ElFormItem>
      <ElFormItem label="权限标识">
        <ElInput v-model="form.permission" />
      </ElFormItem>
      <ElFormItem label="导航栏显示">
        <ElSwitch v-model="form.visible" />
      </ElFormItem>
    </ElForm>
    <template #footer>
      <ElButton @click="editing = undefined">取消</ElButton>
      <ElButton type="primary" :loading="saving" @click="saveEdit">保存</ElButton>
    </template>
  </ElDialog>

  <ElDialog v-model="rolesOpen" title="角色授权" width="min(420px, 94vw)" append-to-body>
    <div v-if="!roles.length" class="text-sm text-gray-500">暂无可用角色</div>
    <div v-for="role in roles" :key="role.code" class="flex items-center justify-between py-2">
      <span>{{ role.name }}（{{ role.code }}）</span>
      <span class="flex gap-2">
        <ElButton type="primary" link @click="authorize(role)">视图权限</ElButton>
        <ElButton type="primary" link @click="authorizePermissions(role)">权限码</ElButton>
      </span>
    </div>
  </ElDialog>
</template>
