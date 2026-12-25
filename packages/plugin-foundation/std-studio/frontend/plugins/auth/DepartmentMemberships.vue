<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiForm, UiFormItem, UiInput, UiSkeleton, UiSelect, UiOption, UiAlert } from '@zjarlin/ui-overlay'
import { UiDialog } from '@zjarlin/ui-overlay/ui-dialog'
import { computed, onMounted, ref } from 'vue'
import { z } from 'zod'
import { service } from '../../kernel/registry'
import type { Session } from './index'
const props = defineProps<{ tenant: string; user: string }>()
const emit = defineEmits<{ closed: [] }>()
const { request } = service<Session>('std:auth')
const memberships = z.object({
  departments: z.array(z.object({ id: z.string(), name: z.string(), enabled: z.boolean() })),
  departmentIds: z.array(z.string()),
  revision: z.number().int().nonnegative(),
})
const data = ref<z.infer<typeof memberships>>()
const selected = ref<string[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const changed = computed(() => {
  const original = data.value?.departmentIds
  return original && (original.length !== selected.value.length || original.some(id => !selected.value.includes(id)))
})
async function load() {
  if (loading.value || saving.value) { return }
  loading.value = true
  error.value = ''
  try {
    const query = new URLSearchParams({ tenant: props.tenant, user: props.user })
    const result = memberships.safeParse(await request(`department-memberships?${query}`))
    if (!result.success) { throw Error('部门数据格式异常，请检查底座版本后重试') }
    data.value = result.data
    selected.value = [...result.data.departmentIds]
  } catch (e) {
    error.value = `读取直属部门失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    loading.value = false
  }
}
onMounted(load)
async function save() {
  if (!data.value || !changed.value || loading.value || saving.value) { return }
  saving.value = true
  error.value = ''
  try {
    const body = JSON.stringify({ tenant: props.tenant, user: props.user, departmentIds: selected.value, revision: data.value.revision })
    if (await request('department-memberships', body) !== true) { throw Error('未收到保存确认，请重新加载核对') }
    useMessage().success('直属部门已更新')
    emit('closed')
  } catch (e) {
    error.value = `保存直属部门失败：${e instanceof Error ? e.message : String(e)}`
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <UiDialog :model-value="true" title="直属部门" append-to-body width="min(500px, 94%)" :show-close="!saving"
    :close-on-press-escape="!saving" :close-on-click-modal="false" @closed="emit('closed')">
    <UiForm label-position="top" :disabled="saving" @submit.prevent="save">
      <div class="grid grid-cols-2 gap-3">
        <UiFormItem label="租户"><UiInput :model-value="tenant" disabled /></UiFormItem>
        <UiFormItem label="账号"><UiInput :model-value="user" disabled /></UiFormItem>
      </div>
      <UiSkeleton v-if="loading" :rows="2" animated />
      <UiFormItem v-else-if="data" label="直属部门">
        <UiSelect v-model="selected" multiple filterable collapse-tags collapse-tags-tooltip :max-collapse-tags="3"
          placeholder="未分配部门" no-data-text="当前租户暂无部门" no-match-text="没有匹配的部门">
          <UiOption v-for="item in data.departments" :key="item.id" :value="item.id"
            :label="item.enabled ? item.name : `${item.name}（已停用）`" :disabled="!item.enabled && !selected.includes(item.id)" />
        </UiSelect>
      </UiFormItem>
      <UiAlert v-if="error" type="error" :title="error" :closable="false" />
      <div class="flex justify-end mt-4">
        <UiButton v-if="error" @click="load">重新加载</UiButton>
        <UiButton @click="emit('closed')">取消</UiButton>
        <UiButton type="primary" native-type="submit" :loading="saving" :disabled="loading || !changed">保存</UiButton>
      </div>
    </UiForm>
  </UiDialog>
</template>
