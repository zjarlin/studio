<script setup lang="ts">
import { UiDialog, UiButton, UiTable, UiTableColumn } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import { openApiBaseUrl, openApiOperations, parseOpenApiDocument } from '../openapi.mjs'

// OpenAPI 导入：左边贴文档 / 选文件，右边显示将要新建哪些接口；
// 导入只是批量保存到接口库，之后仍可在列表里逐个编辑、测试、删除。
const props = defineProps<{
  modelValue: boolean
  busy?: boolean
  /** 已存在的接口标识：同名会在预览里标出，导入时自动改名而不是覆盖。 */
  existing?: string[]
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  commit: [payload: { text: string; baseUrl: string }]
}>()

const text = ref('')
const baseUrl = ref('')
const error = ref('')
const fileInput = ref<HTMLInputElement>()

const preview = computed(() => {
  error.value = ''
  if (!text.value.trim()) return []
  try {
    const document = parseOpenApiDocument(text.value)
    if (!baseUrl.value.trim()) baseUrl.value = openApiBaseUrl(document)
    return openApiOperations(document, { baseUrl: baseUrl.value })
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    return []
  }
})

const conflicts = computed(() => {
  const taken = new Set(props.existing ?? [])
  return preview.value.filter((item) => taken.has(item.code)).map((item) => item.code)
})

watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) return
    error.value = ''
  }
)

async function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  text.value = await file.text()
}

function commit() {
  if (props.busy || error.value || !preview.value.length) return
  emit('commit', { text: text.value, baseUrl: baseUrl.value.trim() })
}
</script>

<template>
  <UiDialog
    :model-value="modelValue"
    title="导入 OpenAPI"
    width="min(860px, 96vw)"
    :close-on-click-modal="!busy"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="openapi-import">
      <label class="openapi-import__field">
        OpenAPI JSON（3.x 或 Swagger 2）
        <input
          ref="fileInput"
          type="file"
          accept="application/json,.json"
          hidden
          @change="chooseFile"
        />
        <UiButton size="small" :disabled="busy" @click="fileInput?.click()">选择 JSON 文件</UiButton>
      </label>
      <label class="openapi-import__field">
        服务地址（可覆盖文档里的 servers）
        <input v-model="baseUrl" :disabled="busy" placeholder="https://api.example.com/v1" />
      </label>
      <label class="openapi-import__wide">
        文档内容
        <textarea v-model="text" rows="9" :disabled="busy" spellcheck="false" />
      </label>
      <p v-if="error" class="openapi-import__error" role="alert">{{ error }}</p>
      <div v-else-if="preview.length" class="openapi-import__summary">
        <span>将导入 {{ preview.length }} 个接口</span>
        <span v-if="conflicts.length">同名标识会改成新名字：{{ conflicts.join('、') }}</span>
      </div>
      <UiTable v-if="preview.length" :data="preview" size="small" max-height="260">
        <UiTableColumn prop="method" label="方法" width="80" />
        <UiTableColumn prop="code" label="标识" min-width="140" />
        <UiTableColumn prop="url" label="URL" min-width="260" show-overflow-tooltip />
      </UiTable>
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton type="primary" :disabled="busy || !preview.length || Boolean(error)" @click="commit">
        {{ busy ? '导入中…' : `导入 ${preview.length} 个接口` }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.openapi-import {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.openapi-import__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  min-width: 220px;
  flex: 1 1 240px;
}
.openapi-import__wide {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  flex: 1 1 100%;
}
.openapi-import input,
.openapi-import textarea {
  padding: 6px 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-fill-color-blank);
  color: inherit;
  font: inherit;
}
.openapi-import textarea {
  font-family: ui-monospace, monospace;
  font-size: 12px;
  resize: vertical;
}
.openapi-import__error {
  flex: 1 1 100%;
  margin: 0;
  color: var(--el-color-danger);
  font-size: 12px;
}
.openapi-import__summary {
  flex: 1 1 100%;
  display: flex;
  gap: 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
