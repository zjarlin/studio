<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { z } from 'zod'
import { ElMessage } from 'element-plus'
import { Plus, Refresh } from '@element-plus/icons-vue'
import { service } from '../../kernel/registry'
import type { Session } from './index'
import { identityReview } from '../../../shared/identity-review'
import PluginRoles from './PluginRoles.vue'
import DepartmentMemberships from './DepartmentMemberships.vue'

defineEmits<{ closed: [] }>()
const { request } = service<Session>('std:auth')
const tab = ref('accounts')
const account = z.object({
  tenant: z.string(), user: z.string(), role: z.enum(['viewer', 'operator']), enabled: z.boolean(),
  pending:z.boolean().optional(),
})
type Account = z.infer<typeof account>
const listing = z.object({ d: account.array(), t: z.number().int().nonnegative() })
const roles = { viewer: '只读用户', operator: '操作员' }
const pageSize = 20
const page = ref(1)
const total = ref(0)
const rows = ref<Account[]>([])
const loading = ref(false)
const loadError = ref('')
const draft = ref<Account>()
const member = ref<Account>()
const creating = ref(false)
const password = ref('')
const saving = ref(false)
const error = ref('')
const history = ref<z.infer<typeof identityReview>>()
const confirmed = ref(false)
const reviewing = ref(false)

async function load(next = page.value) {
  if (loading.value) {
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    const result = await request(`accounts?o=${(next - 1) * pageSize}&s=${pageSize}`)
    const { d, t } = listing.parse(result)
    rows.value = d
    total.value = t
    page.value = next
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}
onMounted(() => load())

async function edit(row?: Account) {
  creating.value = !row
  error.value = ''
  password.value = ''
  draft.value = row ? { ...row } : { tenant: 'default', user: '', role: 'viewer', enabled: true }
  history.value = undefined
  confirmed.value = false
  reviewing.value = !!row
  if (!row) { return }
  const current = draft.value
  try {
    const result = await request(`accounts?${new URLSearchParams({tenant:row.tenant,user:row.user})}`)
    if (current !== draft.value) { return }
    if (result) { history.value = identityReview.parse(result) }
    else if (row.pending) { error.value = '找不到迁移记录，无法启用账号' }
  } catch (e) {
    if (current === draft.value) { error.value = e instanceof Error ? e.message : String(e) }
  } finally {
    if (current === draft.value) { reviewing.value = false }
  }
}

function closeEditor() {
  draft.value = undefined
  password.value = ''
}

async function save() {
  if (saving.value || !draft.value) {
    return
  }
  const { tenant, user, role, enabled } = draft.value
  const identifier = /^[a-zA-Z0-9_-]{1,64}$/
  if (!identifier.test(tenant) || !identifier.test(user)) {
    error.value = '租户和账号限 1 至 64 位字母、数字、下划线或短横线'
    return
  }
  if (user.toLowerCase() === 'admin') {
    error.value = 'admin 是保留账号，请使用其他名称'
    return
  }
  const activating = draft.value.pending && enabled
  if (activating && (!confirmed.value || !history.value)) {
    error.value = '请先核对迁移记录及同名画面授权'
    return
  }
  if ((creating.value || activating || password.value) && (password.value.length < 8 || password.value.length > 128)) {
    error.value = '密码长度应为 8 至 128 位'
    return
  }
  const body = JSON.stringify({ tenant, user, role, enabled: creating.value ? undefined : enabled,
    reviewed:activating || undefined, password:password.value || undefined })
  saving.value = true
  error.value = ''
  try {
    await request('accounts', body, creating.value ? 'POST' : 'PATCH')
    closeEditor()
    ElMessage.success(creating.value ? '账号已创建' : '账号已更新')
    await load()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ElDrawer :model-value="true" title="账号管理" size="min(680px, 100%)" @closed="$emit('closed')">
    <ElTabs v-model="tab">
      <ElTabPane name="accounts" label="账号列表">
        <template v-if="tab === 'accounts'">
    <div class="flex items-center justify-between mb-4">
      <ElButton type="primary" :icon="Plus" :disabled="loading" @click="edit()">新建账号</ElButton>
      <ElButton :icon="Refresh" :loading="loading" aria-label="刷新账号" title="刷新账号" @click="load()" />
    </div>
    <ElAlert v-if="loadError" type="error" :title="loadError" :closable="false" />
    <ElTable v-loading="loading" :data="rows" empty-text="暂无账号" stripe>
      <ElTableColumn prop="tenant" label="租户" min-width="115" show-overflow-tooltip />
      <ElTableColumn prop="user" label="账号" min-width="115" show-overflow-tooltip />
      <ElTableColumn label="角色" width="100" :formatter="(row: Account) => roles[row.role]" />
      <ElTableColumn label="状态" width="86">
        <template #default="{ row }">
          <ElTag v-if="row.pending" type="warning">待审核</ElTag>
          <ElTag v-else :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</ElTag>
        </template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="116" fixed="right">
        <template #default="{ row }">
          <ElButton link type="primary" :disabled="loading" @click="edit(row)">编辑</ElButton>
          <ElButton link type="primary" :disabled="loading" @click="member = row">部门</ElButton>
        </template>
      </ElTableColumn>
    </ElTable>
    <ElPagination
      class="mt-4" layout="total, prev, pager, next" :pager-count="5" :current-page="page"
      :total="total" :page-size="pageSize" :disabled="loading" @current-change="load"
    />
    <DepartmentMemberships v-if="member" :key="`${member.tenant}:${member.user}`" :tenant="member.tenant" :user="member.user"
      @closed="member = undefined" />
    <ElDialog v-if="draft" :model-value="true" :title="creating ? '新建账号' : '编辑账号'"
      width="min(540px, 94%)" top="5vh" append-to-body :close-on-click-modal="false" :show-close="!saving"
      :close-on-press-escape="!saving" @closed="closeEditor">
      <ElForm label-position="top" :disabled="saving || reviewing" @submit.prevent="save">
        <div class="grid grid-cols-2 gap-3">
        <ElFormItem label="租户"><ElInput v-model.trim="draft.tenant" :disabled="!creating" maxlength="64" /></ElFormItem>
        <ElFormItem label="账号"><ElInput v-model.trim="draft.user" :disabled="!creating" maxlength="64" autocomplete="off" /></ElFormItem>
        </div>
        <ElSkeleton v-if="reviewing" :rows="2" animated />
        <section v-if="history" class="mb-4 text-sm break-all" aria-label="迁移记录">
          <div class="flex items-center justify-between mb-2"><strong>迁移记录</strong><ElTag type="info">历史权限未继承</ElTag></div>
          <ElScrollbar max-height="220px">
            <div>原租户 {{ history.sourceTenant }} · 用户 {{ history.id }} · {{ history.status === 1 ? '原账号启用' : '原账号停用' }}</div>
            <div>部门：{{ history.departments.join('、') || '无' }}</div>
            <div>岗位：{{ history.posts.join('、') || '无' }}</div>
            <div v-if="!history.roles.length">原角色：无</div>
            <div v-for="(role, i) in history.roles" :key="i" class="mt-2">
              <strong>{{ role.name }} ({{ role.code }})</strong> · 状态码 {{ role.status }} · 数据范围码 {{ role.dataScope ?? '未设置' }}
              <div v-if="role.code === 'super_admin'">原超级管理员，拥有全部菜单权限</div>
              <div v-if="role.departments.length">范围部门：{{ role.departments.join('、') }}</div>
              <div>显式菜单授权：{{ role.permissions.join('、') || '无' }}</div>
            </div>
          </ElScrollbar>
        </section>
        <ElFormItem label="角色">
          <ElRadioGroup v-model="draft.role">
            <ElRadioButton v-for="(label, key) in roles" :key="key" :value="key">{{ label }}</ElRadioButton>
          </ElRadioGroup>
        </ElFormItem>
        <ElFormItem v-if="!creating" label="启用"><ElSwitch v-model="draft.enabled" :disabled="draft.pending && !history" @change="password = ''; confirmed = false" /></ElFormItem>
        <ElFormItem v-if="!draft.pending || draft.enabled" :label="creating ? '密码' : '新密码'">
          <ElInput v-model="password" type="password" show-password autocomplete="new-password"
            :placeholder="creating || draft.pending ? '8 至 128 位' : '留空保留原密码'" />
        </ElFormItem>
        <ElCheckbox v-if="draft.pending && draft.enabled" v-model="confirmed">已核对身份、角色及同名画面授权</ElCheckbox>
        <ElAlert v-if="error" type="error" :title="error" :closable="false" />
        <div class="flex justify-end mt-4">
          <ElButton @click="closeEditor">取消</ElButton>
          <ElButton type="primary" native-type="submit" :loading="saving">保存</ElButton>
        </div>
      </ElForm>
    </ElDialog>
        </template>
      </ElTabPane>
      <ElTabPane name="roles" label="插件角色">
        <PluginRoles v-if="tab === 'roles'" />
      </ElTabPane>
    </ElTabs>
  </ElDrawer>
</template>
