<template>
  <el-dialog
    :model-value="modelValue"
    title="接口设置"
    width="520px"
    append-to-body
    :z-index="4100"
    :close-on-click-modal="false"
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <el-form label-width="96px" class="ai-agent-settings" @submit.prevent>
      <el-form-item label="Base URL">
        <el-input
          v-model="draft.baseUrl"
          placeholder="https://api.openai.com/v1"
          clearable
          autocomplete="off"
        />
      </el-form-item>
      <el-form-item label="API Key">
        <el-input
          v-model="draft.apiKey"
          type="password"
          show-password
          placeholder="sk-..."
          autocomplete="off"
        />
      </el-form-item>
      <el-form-item label="默认模型">
        <el-input v-model="draft.model" placeholder="例如 gpt-5" clearable autocomplete="off" />
      </el-form-item>
    </el-form>

    <el-alert type="warning" :closable="false" show-icon class="ai-agent-settings__note">
      <template #title>密钥只保存在当前浏览器</template>
      组件由浏览器直连模型接口，不经任何后台中转；请使用受限 Key，勿在共享设备上保存生产密钥。
    </el-alert>

    <p v-if="testResult" class="ai-agent-settings__result" :class="{ 'is-error': testFailed }">
      {{ testResult }}
    </p>

    <template #footer>
      <div class="ai-agent-settings__footer">
        <el-button :loading="testing" :disabled="!canTest" @click="testConnection">测试连接</el-button>
        <span class="ai-agent-settings__spacer"></span>
        <el-button @click="emit('update:modelValue', false)">取消</el-button>
        <el-button type="primary" :disabled="!canSave" @click="save">保存</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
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

const draft = reactive<AgentSettings>({ ...props.settings })
const testing = ref(false)
const testResult = ref('')
const testFailed = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    Object.assign(draft, props.settings)
    testResult.value = ''
    testFailed.value = false
  },
)

const canSave = computed(
  () => Boolean(draft.baseUrl.trim() && draft.apiKey.trim() && draft.model.trim()),
)
const canTest = computed(() => Boolean(draft.baseUrl.trim() && draft.apiKey.trim() && !testing.value))

const testConnection = async (): Promise<void> => {
  testing.value = true
  testResult.value = ''
  testFailed.value = false
  try {
    const count = await responsesApi.testConnection(draft.baseUrl, draft.apiKey.trim())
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
    baseUrl: normalizeResponsesBaseUrl(draft.baseUrl),
    apiKey: draft.apiKey.trim(),
    model: draft.model.trim(),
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
