<template>
  <UiDialog
    :model-value="modelValue"
    title="接口设置"
    width="520px"
    append-to-body
    :z-index="4100"
    :close-on-click-modal="false"
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <UiForm label-width="96px" class="ai-agent-settings" @submit.prevent>
      <UiFormItem label="Base URL">
        <UiInput
          v-model="baseUrl"
          placeholder="https://api.openai.com/v1"
          clearable
          autocomplete="off"
        />
      </UiFormItem>
      <UiFormItem label="API Key">
        <UiInput
          v-model="apiKey"
          type="password"
          show-password
          placeholder="sk-..."
          autocomplete="off"
        />
      </UiFormItem>
      <UiFormItem label="默认模型">
        <UiInput v-model="model" placeholder="例如 gpt-5" clearable autocomplete="off" />
      </UiFormItem>
    </UiForm>

    <UiAlert type="warning" :closable="false" show-icon class="ai-agent-settings__note">
      <template #title>密钥只保存在当前浏览器</template>
      组件由浏览器直连模型接口，不经任何后台中转；请使用受限 Key，勿在共享设备上保存生产密钥。
    </UiAlert>

    <p v-if="testResult" class="ai-agent-settings__result" :class="{ 'is-error': testFailed }">
      {{ testResult }}
    </p>

    <template #footer>
      <div class="ai-agent-settings__footer">
        <UiButton :loading="testing" :disabled="!canTest" @click="testConnection">测试连接</UiButton>
        <span class="ai-agent-settings__spacer"></span>
        <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
        <UiButton type="primary" :disabled="!canSave" @click="save">保存</UiButton>
      </div>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import { UiDialog, UiForm, UiFormItem, UiInput, UiAlert, UiButton } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import { responsesApi } from './responsesApi'
import { normalizeResponsesBaseUrl } from './responses.mjs'
import type { AgentSettings } from './types'

const props = defineProps<{
  modelValue: boolean
  settings: AgentSettings
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [settings: AgentSettings]
}>()

// 三个 `ref` 而不是一个 `reactive` 对象：`reactive<AgentSettings>({...})` 在
// vue-tsc 3.3 + TS 6 下会让模板里 `draft.xxx` 被当成 Ref 解包，报
// TS2339 `Property 'value' does not exist`（单独一个 SFC 跑能复现，批量跑又消失，
// 是 Volar 的推导不稳定）。字段各自成 ref 既绕开这个推导，也让 v-model 的目标就是
// 一个 `Ref<string>`，不再依赖对象属性解包。
const baseUrl = ref(props.settings.baseUrl)
const apiKey = ref(props.settings.apiKey)
const model = ref(props.settings.model)

const testing = ref(false)
const testResult = ref('')
const testFailed = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    baseUrl.value = props.settings.baseUrl
    apiKey.value = props.settings.apiKey
    model.value = props.settings.model
    testResult.value = ''
    testFailed.value = false
  },
)

const canSave = computed(
  () => Boolean(baseUrl.value.trim() && apiKey.value.trim() && model.value.trim()),
)
const canTest = computed(() =>
  Boolean(baseUrl.value.trim() && apiKey.value.trim() && !testing.value),
)

const testConnection = async (): Promise<void> => {
  testing.value = true
  testResult.value = ''
  testFailed.value = false
  try {
    const count = await responsesApi.testConnection(baseUrl.value, apiKey.value.trim())
    testResult.value = `连接成功，可用模型 ${count} 个`
  } catch (error) {
    testFailed.value = true
    testResult.value = error instanceof Error ? error.message : '连接失败'
  } finally {
    testing.value = false
  }
}

const save = (): void => {
  if (!canSave.value) return
  emit('save', {
    baseUrl: normalizeResponsesBaseUrl(baseUrl.value),
    apiKey: apiKey.value.trim(),
    model: model.value.trim(),
  })
  emit('update:modelValue', false)
}
</script>

<style scoped>
.ai-agent-settings__note {
  margin-top: 4px;
}
.ai-agent-settings__result {
  margin: 12px 0 0;
  font-size: 12px;
  color: #22a06b;
}
.ai-agent-settings__result.is-error {
  color: #d93025;
}
.ai-agent-settings__footer {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ai-agent-settings__spacer {
  flex: 1;
}
</style>
