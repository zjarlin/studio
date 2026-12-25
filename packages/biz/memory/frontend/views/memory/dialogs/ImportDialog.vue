<script setup lang="ts">
import { UiAlert, UiInput, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 导入资料：标题 + 地址 + 正文，与「写随心记」共用同一条隔离/加密管线，
 * 区别是 `origin='import'`（会参与整理与图谱）。
 */
import { ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService } from '@zjarlin/memory-ui/shared'
defineOptions({ name: 'MemoryImportDialog' })
const props = defineProps<{ modelValue: boolean; spaceId: string; canWrite: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: [] }>()
const service = useService(MemoryService)
const message = useMessage()
const title = ref('')
const url = ref('')
const text = ref('')
const requestId = ref(crypto.randomUUID())
const busy = ref(false)
const error = ref('')
watch(() => props.modelValue, (open) => {
  if (!open) return
  title.value = ''
  url.value = ''
  text.value = ''
  requestId.value = crypto.randomUUID()
  error.value = ''
}, { immediate: true })
async function submit(): Promise<void> {
  error.value = ''
  busy.value = true
  try {
    if (!props.canWrite) throw new Error('当前空间只读')
    if (title.value.trim() === '' && text.value.trim() === '' && url.value.trim() === '') {
      throw new Error('请填写资料标题或正文')
    }
    await service.importSource({
      requestId: requestId.value,
      title: title.value,
      text: text.value,
      ...(url.value.trim() === '' ? {} : { url: url.value }),
    })
    requestId.value = crypto.randomUUID()
    emit('saved')
    emit('update:modelValue', false)
    message.success('资料已导入')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '导入失败'
    message.error(error.value)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    title="导入资料"
    :fullscreen="false"
    width="680px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <UiInput v-model="title" placeholder="资料标题" maxlength="200" />
      <UiInput v-model="url" placeholder="资料地址（可选）" maxlength="2048" />
      <UiInput v-model="text" type="textarea" :rows="10" placeholder="资料正文" />
      <div class="text-12px text-[var(--el-text-color-secondary)]">
        导入内容与随手记走同一条加密与保密字段隔离管线；疑似凭据会转成秘密字段并整段暂存。
      </div>
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton type="primary" :loading="busy" :disabled="!canWrite" @click="submit">导入</UiButton>
    </template>
  </Dialog>
</template>
