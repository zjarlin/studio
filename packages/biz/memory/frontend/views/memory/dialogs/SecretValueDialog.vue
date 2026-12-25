<script setup lang="ts">
import { UiAlert, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 展示一次性的明文值（凭据明文 / SSH 公钥）。
 *
 * 值只在打开时取一次，关闭即丢弃；不写入任何缓存。凭据揭示是独立授权
 * （`revealSecret` 后端再判一次），页面上一旦用户拒绝就只显示占位符。
 */
import { ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService } from '@zjarlin/memory-ui/shared'
defineOptions({ name: 'MemorySecretValueDialog' })
const props = defineProps<{
  modelValue: boolean
  title: string
  /** `secret`：按 ID 揭示；`plain`：直接展示 `value`（如 SSH 公钥）。 */
  kind: 'secret' | 'plain'
  secretId: string
  value: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const service = useService(MemoryService)
const message = useMessage()
const revealed = ref('')
const loading = ref(false)
const error = ref('')
async function load(): Promise<void> {
  error.value = ''
  revealed.value = ''
  if (props.kind === 'plain') {
    revealed.value = props.value
    return
  }
  loading.value = true
  try {
    revealed.value = (await service.revealSecret(props.secretId)).value
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法揭示凭据'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
  else revealed.value = ''
}, { immediate: true })
async function copy(): Promise<void> {
  if (revealed.value === '') return
  try {
    await navigator.clipboard.writeText(revealed.value)
    message.success('已复制')
  } catch {
    message.error('无法写入剪贴板，请手动复制')
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    :title="title"
    :fullscreen="false"
    width="640px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <pre class="max-h-50vh overflow-auto whitespace-pre-wrap break-all rounded bg-[var(--el-fill-color-light)] p-3 text-13px">{{ revealed }}</pre>
      <div class="text-12px text-[var(--el-text-color-secondary)]">明文只在本次弹窗内可见，关闭即丢弃，不写入浏览器缓存。</div>
    </div>
    <template #footer>
      <UiButton :disabled="revealed === ''" @click="copy">复制</UiButton>
      <UiButton @click="emit('update:modelValue', false)">关闭</UiButton>
    </template>
  </Dialog>
</template>
