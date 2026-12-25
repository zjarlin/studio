<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { z } from 'zod'
import { UiMessage, UiMessageBox, UiInput, UiButton, UiAlert, UiTable, UiTableColumn, UiText, UiTag, UiDialog, UiForm, UiFormItem, UiSelect, UiOption, UiSwitch } from '@zjarlin/ui-overlay'
import { service } from '../../kernel/registry'
import type { Session } from './index'

const { request } = service<Session>('std:auth')
const role = z.object({
  code: z.string(), name: z.string(), enabled: z.boolean(), revision: z.number().int().positive(),
  plugins: z.string().array(), users: z.string().array(),
})
const directory = z.object({
  roles: role.array(), users: z.string().array(), plugins: z.array(z.object({ id: z.string(), name: z.string() })),
})
type Role = z.infer<typeof role>
const identifier = /^[a-zA-Z0-9_-]{1,64}$/
const tenant = ref('default')
const data = ref<z.infer<typeof directory>>()
const names = computed(() => new Map(data.value?.plugins.map(item => [item.id, item.name])))
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const formError = ref('')
const draft = ref<Role>()
function conflicts(id:string) {
  const selected = draft.value?.plugins ?? []
  const [plugin,action] = id.split(':')
  return action ? selected.includes(plugin) : selected.some(key => key.startsWith(`${plugin}:`))
}
let generation = 0

async function load() {
  const current = ++generation
  error.value = ''
  loading.value = true
  try {
    const result = await request(`plugin-roles?${new URLSearchParams({ tenant: tenant.value })}`)
    if (current !== generation) { return }
    const parsed = directory.safeParse(result)
    if (!parsed.success) { throw Error('插件角色数据异常，请核对底座版本后刷新') }
    data.value = parsed.data
  } catch (e) {
    if (current !== generation) { return }
    data.value = undefined
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (current === generation) { loading.value = false }
  }
}

// 租户变化时先作废旧请求，包括快速切回同名租户的情况。
watch(tenant, (value, previous, onCleanup) => {
  data.value = undefined
  draft.value = undefined
  loading.value = identifier.test(value)
  error.value = loading.value ? '' : '租户限 1 至 64 位字母、数字、下划线或短横线'
  const timer = loading.value ? setTimeout(load, previous === undefined ? 0 : 300) : undefined
  onCleanup(() => {
    ++generation
    clearTimeout(timer)
  })
}, { immediate: true, flush: 'sync' })

function edit(row?: Role) {
  formError.value = ''
  draft.value = row ? role.parse(row) : { code: '', name: '', enabled: true, plugins: [], users: [], revision: 0 }
}

async function write(row: Role, remove: boolean) {
  if (saving.value || !data.value) { return }
  const current = generation
  const { code, revision } = row
  saving.value = true
  error.value = ''
  formError.value = ''
  try {
    const change = remove ? { code, revision, remove } : row
    const result = await request('plugin-roles', JSON.stringify({ tenant: tenant.value, ...change }))
    if (current !== generation) { return }
    if (result !== true) { throw Error('操作结果异常，请刷新后核对角色') }
    draft.value = undefined
    UiMessage.success(remove ? '插件角色已删除' : '插件角色已保存')
    await load()
  } catch (e) {
    if (current !== generation) { return }
    const target = remove ? error : formError
    target.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}

function save() {
  const row = draft.value
  if (!row) { return }
  if (!identifier.test(row.code) || /^(admin|operator|viewer)$/i.test(row.code)) {
    formError.value = '编码限 1 至 64 位字母、数字、下划线或短横线，不可使用内置角色编码'
    return
  }
  if (!row.name || !row.plugins.length) {
    formError.value = '请输入角色名称并选择至少一个插件'
    return
  }
  void write(row, false)
}

async function remove(row: Role) {
  const current = generation
  try {
    await UiMessageBox.confirm(`确认删除租户「${tenant.value}」的角色「${row.name}」？将撤销该角色授予的操作权限。`, '删除插件角色', {
      type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger',
    })
  } catch (e) {
    if (e !== 'cancel' && e !== 'close') { error.value = String(e) }
    return
  }
  if (current === generation) { await write(row, true) }
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-3 mb-4">
    <UiInput v-model.trim="tenant" aria-label="租户" maxlength="64" class="flex-1 min-w-40" :disabled="saving || !!draft">
      <template #prepend>租户</template>
    </UiInput>
    <div>
      <UiButton type="primary" :icon="'ep:plus'" :disabled="loading || saving || !data" @click="edit()">新建角色</UiButton>
      <UiButton :icon="'ep:refresh'" :loading="loading" aria-label="刷新插件角色" title="刷新插件角色"
        :disabled="saving || !identifier.test(tenant)" @click="load" />
    </div>
  </div>
  <UiAlert v-if="error" type="error" :title="error" :closable="false" />
  <UiTable v-else v-loading="loading" :data="data?.roles ?? []" empty-text="暂无插件角色" row-key="code" stripe>
    <UiTableColumn label="角色" min-width="130" show-overflow-tooltip>
      <template #default="{ row }">
        <div class="truncate">{{ row.name }}</div>
        <UiText size="small" type="info">{{ row.code }}</UiText>
      </template>
    </UiTableColumn>
    <UiTableColumn label="操作权限" min-width="140" show-overflow-tooltip
      :formatter="(row: Role) => row.plugins.map(id => names.get(id) ?? id).join('、')" />
    <UiTableColumn label="成员" min-width="90" show-overflow-tooltip :formatter="(row: Role) => row.users.join('、') || '无'" />
    <UiTableColumn label="状态" width="75">
      <template #default="{ row }"><UiTag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</UiTag></template>
    </UiTableColumn>
    <UiTableColumn label="操作" width="116" fixed="right">
      <template #default="{ row }">
        <UiButton link type="primary" :disabled="saving || loading" @click="edit(row)">编辑</UiButton>
        <UiButton link type="danger" :disabled="saving || loading" @click="remove(row)">删除</UiButton>
      </template>
    </UiTableColumn>
  </UiTable>
  <UiDialog v-if="draft && data" :model-value="true" :title="draft.revision ? '编辑插件角色' : '新建插件角色'"
    append-to-body width="min(500px, 94%)" top="6vh" :show-close="!saving" :close-on-press-escape="!saving"
    :close-on-click-modal="false" @closed="draft = undefined">
    <UiForm label-position="top" :disabled="saving" @submit.prevent="save">
      <div class="grid grid-cols-2 gap-3">
        <UiFormItem label="租户"><UiInput :model-value="tenant" disabled /></UiFormItem>
        <UiFormItem label="角色编码" required><UiInput v-model.trim="draft.code" :disabled="!!draft.revision" maxlength="64" /></UiFormItem>
      </div>
      <UiFormItem label="角色名称" required><UiInput v-model.trim="draft.name" maxlength="64" /></UiFormItem>
      <UiFormItem label="操作权限" required>
        <UiSelect v-model="draft.plugins" multiple filterable placeholder="选择插件或具体操作" no-data-text="没有可授权的插件">
          <UiOption v-for="plugin in data.plugins" :key="plugin.id" :label="plugin.name" :value="plugin.id" :disabled="conflicts(plugin.id)" />
        </UiSelect>
      </UiFormItem>
      <UiFormItem label="角色成员">
        <UiSelect v-model="draft.users" multiple filterable collapse-tags collapse-tags-tooltip :max-collapse-tags="3"
          placeholder="选择只读账号" no-data-text="本租户没有只读账号">
          <UiOption v-for="user in data.users" :key="user" :label="user" :value="user" />
        </UiSelect>
      </UiFormItem>
      <UiFormItem label="启用"><UiSwitch v-model="draft.enabled" /></UiFormItem>
      <UiAlert v-if="formError" type="error" :title="formError" :closable="false" />
      <div class="flex justify-end mt-4">
        <UiButton @click="draft = undefined">取消</UiButton>
        <UiButton type="primary" native-type="submit" :loading="saving">保存</UiButton>
      </div>
    </UiForm>
  </UiDialog>
</template>
