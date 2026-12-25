<script setup lang="ts">
import { useMessage, useMessageBox } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiDialog, UiAlert, UiInput, UiSelect, UiOption, UiCheckbox, UiEmpty, UiTag, UiForm, UiFormItem, UiSwitch } from '@zjarlin/ui-overlay'
import { computed, onMounted, onScopeDispose, reactive, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { configBoolean, ConfigCenterManagementService, type ConfigCenterEntry } from '../../shared/index.ts'
import { configCenterGroupIdOf, groupConfigCenterEntries, isBootstrapOnlyKey, isSensitiveKey } from './config-groups.ts'
import { configCenterText as text, configLabels } from './frontend-config.ts'
const service = useService(ConfigCenterManagementService)
const controller = new AbortController()
const rows = ref<ConfigCenterEntry[]>([])
const loading = ref(false)
const error = ref('')
const query = ref('')
const editableOnly = ref(false)
const activeGroup = ref('all')
const dialog = ref(false)
const editing = ref<ConfigCenterEntry>()
const draft = reactive({ key: '', value: '', description: '', deletable: true })
const groups = computed(() => groupConfigCenterEntries(
  editableOnly.value ? rows.value.filter((row) => !row.readOnly) : rows.value,
  { query: query.value },
))
const visibleGroups = computed(() => activeGroup.value === 'all'
  ? groups.value
  : groups.value.filter((group) => group.id === activeGroup.value))
const matched = computed(() => visibleGroups.value.reduce((sum, group) => sum + group.entries.length, 0))
const editingSecret = computed(() => Boolean(
  (editing.value?.masked || isSensitiveKey(draft.key.trim()))
  && editing.value?.kind !== 'boolean'
  && editing.value?.options === undefined,
))
const valueError = computed(() => {
  const key = draft.key.trim()
  if (!editing.value && rows.value.some((item) => item.key === key)) {
    return text.duplicate
  }
  if (isBootstrapOnlyKey(key) || key.startsWith('VITE_')) {
    return text.restricted
  }
  if (editingSecret.value) {
    if (draft.value.trim() === '') {
      return editing.value?.id ? '' : text.secretRequired
    }
  } else if (editing.value?.kind === 'integer' && (!Number.isSafeInteger(Number(draft.value)) || Number(draft.value) < 1)) {
    return text.positive
  }
  return editing.value?.required && !draft.value.trim() ? text.required : ''
})
watch(groups, (list) => {
  if (!list.some((group) => group.id === activeGroup.value)) {
    activeGroup.value = 'all'
  }
})
async function load() {
  loading.value = true
  error.value = ''
  try {
    rows.value = [...await service.list(controller.signal)]
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = cause instanceof Error ? cause.message : text.loadFailed
    }
  } finally {
    loading.value = false
  }
}
function edit(row?: ConfigCenterEntry) {
  editing.value = row
  const secret = Boolean(
    row && row.kind !== 'boolean' && !row.options && (row.masked || isSensitiveKey(row.key)),
  )
  draft.key = row?.key ?? ''
  draft.value = secret
    ? ''
    : row?.kind === 'boolean'
      ? String(configBoolean(row.value) === true)
      : row?.value ?? ''
  draft.description = row?.description ?? ''
  draft.deletable = row?.id ? row.deletable : true
  error.value = ''
  dialog.value = true
}
async function save() {
  const key = draft.key.trim()
  if (!key || valueError.value || loading.value || editing.value?.readOnly) {
    return
  }
  loading.value = true
  error.value = ''
  try {
    const id = editing.value?.id
    // 敏感键不回显旧值：已有行留空表示保留旧值，不把空串写回库。
    const keepSecret = Boolean(id && editingSecret.value && draft.value.trim() === '')
    await service.save({
      ...(id ? { id } : {}),
      key,
      description: draft.description,
      deletable: draft.deletable,
      ...(keepSecret ? {} : { value: draft.value }),
    }, controller.signal)
    dialog.value = false
    useMessage().success(isBootstrapOnlyKey(key) ? text.saved : text.savedDynamic)
    query.value = ''
    await load()
    const group = configCenterGroupIdOf(key)
    activeGroup.value = groups.value.some((item) => item.id === group) ? group : 'all'
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = cause instanceof Error ? cause.message : text.saveFailed
    }
  } finally {
    loading.value = false
  }
}
async function remove(row: ConfigCenterEntry) {
  if (!row.id || !row.deletable || loading.value) {
    return
  }
  const confirmed = await useMessageBox().confirm(
    row.builtin ? text.resetPrompt(row.key) : text.removePrompt(row.key),
    row.builtin ? text.reset : text.remove,
    { type: 'warning' },
  ).then(() => true, () => false)
  if (!confirmed) {
    return
  }
  loading.value = true
  try {
    await service.remove(row.id, controller.signal)
    const bootstrap = isBootstrapOnlyKey(row.key)
    useMessage().success(row.builtin
      ? (bootstrap ? text.restored : text.restoredDynamic)
      : (bootstrap ? text.removed : text.removedDynamic))
    await load()
  } catch (cause) {
    if (!controller.signal.aborted) {
      error.value = cause instanceof Error ? cause.message : text.removeFailed
    }
  } finally {
    loading.value = false
  }
}
function displayValue(row: ConfigCenterEntry): string {
  if (row.masked || isSensitiveKey(row.key)) {
    return row.configured ? text.configured : text.unset
  }
  return row.value || (row.id ? text.blank : text.unset)
}
onMounted(load)
onScopeDispose(() => controller.abort())
</script>
<template>
  <section v-loading="loading" class="config-center-management" :aria-busy="loading">
    <UiAlert v-if="error && !dialog" :title="error" type="error" :closable="false" />
    <div class="mb-2 flex flex-wrap items-center gap-2">
      <UiInput v-model="query" :placeholder="text.searchPlaceholder" clearable class="min-w-30 flex-1" />
      <UiButton @click="load">{{ text.reload }}</UiButton>
      <UiButton type="primary" :disabled="Boolean(error)" @click="edit()">{{ text.create }}</UiButton>
    </div>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <UiSelect v-model="activeGroup" size="small" style="width: 145px" :aria-label="text.groupFilter">
        <UiOption :label="text.allGroups" value="all" />
        <UiOption v-for="group in groups" :key="group.id" :label="`${group.label} · ${group.entries.length}`" :value="group.id" />
      </UiSelect>
      <UiCheckbox v-model="editableOnly">{{ text.editableOnly }}</UiCheckbox>
      <span class="text-xs opacity-70" role="status">{{ text.summary(rows.length, matched) }}</span>
    </div>
    <UiEmpty v-if="!loading && !error && !matched" :description="text.empty" />
    <section v-for="group in visibleGroups" :key="group.id" class="mt-4" :aria-label="group.label">
      <h3 class="m-0 flex items-center gap-2 text-sm font-medium">
        {{ group.label }}
        <UiTag size="small" type="info">{{ text.groupCount(group.entries.length) }}</UiTag>
      </h3>
      <div v-for="row in group.entries" :key="row.key" class="flex flex-wrap items-center gap-2 border-b border-b-solid border-[var(--el-border-color-lighter)] py-3">
        <div class="min-w-0 flex-1 break-all">
          <div class="text-sm font-medium">{{ row.key }}</div>
          <div v-if="row.description || configLabels[row.key]" class="mt-1 text-xs opacity-70">{{ row.description || configLabels[row.key] }}</div>
          <div class="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <UiTag size="small" :type="row.id ? 'primary' : 'info'">{{ row.builtin ? (row.id ? text.override : text.builtin) : text.custom }}</UiTag>
            <span>{{ displayValue(row) }}</span>
          </div>
        </div>
        <span v-if="row.readOnly" class="text-xs opacity-60">{{ text.readOnly }}</span>
        <UiButton v-else link type="primary" @click="edit(row)">{{ text.edit }}</UiButton>
        <UiButton v-if="row.id && row.deletable" link :type="row.builtin ? 'primary' : 'danger'" @click="remove(row)">
          {{ row.builtin ? text.reset : text.remove }}
        </UiButton>
      </div>
    </section>
    <UiDialog v-model="dialog" append-to-body :title="editing ? text.editing : text.create" width="min(440px, 94%)" :close-on-click-modal="false">
      <UiForm label-position="top" @submit.prevent="save">
        <UiAlert v-if="error" :title="error" type="error" :closable="false" />
        <UiFormItem :label="text.key">
          <UiInput v-model="draft.key" :readonly="Boolean(editing)" />
        </UiFormItem>
        <UiFormItem :label="configLabels[draft.key.trim()] || text.value" :error="valueError">
          <UiSwitch v-if="editing?.kind === 'boolean'" v-model="draft.value" active-value="true" inactive-value="false" />
          <UiSelect v-else-if="editing?.options" v-model="draft.value">
            <UiOption v-for="option in editing.options" :key="option" :value="option" :label="option" />
          </UiSelect>
          <UiInput
            v-else
            v-model="draft.value"
            :type="editingSecret ? 'password' : editing?.kind === 'integer' ? 'number' : 'text'"
            :show-password="editingSecret"
            autocomplete="off"
            :placeholder="editingSecret && editing?.id ? text.secretKeepHint : undefined"
          />
        </UiFormItem>
        <UiFormItem :label="text.description"><UiInput v-model="draft.description" /></UiFormItem>
        <UiCheckbox v-if="!editing?.builtin" v-model="draft.deletable">{{ text.deletable }}</UiCheckbox>
        <div class="mt-3 flex flex-wrap items-center justify-end gap-2">
          <span class="mr-auto text-xs opacity-70">{{ isBootstrapOnlyKey(draft.key.trim()) ? text.restart : text.dynamicHint }}</span>
          <UiButton :disabled="loading" @click="dialog = false">{{ text.cancel }}</UiButton>
          <UiButton type="primary" native-type="submit" :loading="loading" :disabled="!draft.key.trim() || Boolean(valueError)">{{ text.save }}</UiButton>
        </div>
      </UiForm>
    </UiDialog>
  </section>
</template>
