<script setup lang="ts">
import { UiAlert, UiTag, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 记录详情：正文（已净化）、附件、原文、编辑/分享入口。
 *
 * 「查看原文」只有原始提交者能读（后端 `readOriginal` 会 403），所以按钮先按
 * `canEdit` 显隐 —— 读不到的人不该看到一条必然失败的按钮。
 */
import { computed, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService, type AttachmentData, type AttachmentSummary, type SourceView } from '@zjarlin/memory-ui/shared'
import { MarkdownView } from '../components/public'
import { formatBytes, formatTime } from '../public'
import { publicText } from '../public'
import { statusLabel, statusTagType } from '../public'
defineOptions({ name: 'MemoryNoteDetailDialog' })
const props = defineProps<{ modelValue: boolean; sourceId: string }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  edit: [sourceId: string]
  share: [sourceId: string]
}>()
const service = useService(MemoryService)
const message = useMessage()
const record = ref<SourceView | null>(null)
const loading = ref(false)
const error = ref('')
const original = ref('')
const originalOpen = ref(false)
const attachment = ref<AttachmentData | null>(null)
const attachmentLoading = ref(false)
const contentTypeOf = (item: AttachmentSummary): string => item.contentType
async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  original.value = ''
  originalOpen.value = false
  attachment.value = null
  try {
    record.value = await service.getSource(props.sourceId)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取记录'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
}, { immediate: true })
async function toggleOriginal(): Promise<void> {
  if (originalOpen.value) {
    originalOpen.value = false
    return
  }
  try {
    original.value = (await service.readOriginal(props.sourceId)).value
    originalOpen.value = true
  } catch (failure) {
    message.error(failure instanceof Error ? failure.message : '无法读取原文')
  }
}
async function openAttachment(item: AttachmentSummary): Promise<void> {
  attachmentLoading.value = true
  try {
    const data = await service.readAttachment(props.sourceId, item.id)
    if (!/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(data.dataUrl)) {
      throw new Error('图片格式无效')
    }
    attachment.value = data
  } catch (failure) {
    message.error(failure instanceof Error ? failure.message : '无法读取图片')
  } finally {
    attachmentLoading.value = false
  }
}
const preview = computed(() => record.value === null ? '' : publicText(record.value.text))
</script>
<template>
  <Dialog
    :model-value="modelValue"
    title="记录详情"
    :fullscreen="false"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <template v-if="record">
        <div class="flex flex-wrap items-center gap-2 text-13px">
          <span class="text-15px font-semibold">{{ record.title }}</span>
          <UiTag size="small" :type="statusTagType(record.status)">{{ statusLabel(record.status) }}</UiTag>
          <span class="text-[var(--el-text-color-secondary)]">更新于 {{ formatTime(record.updatedAt) }}</span>
          <span class="text-[var(--el-text-color-secondary)]">v{{ record.version }}</span>
        </div>
        <UiAlert v-if="record.error" :title="record.error" type="warning" :closable="false" />
        <div class="max-h-50vh overflow-auto rounded border border-[var(--el-border-color)] p-3">
          <MarkdownView :source="preview" />
        </div>
        <div v-if="record.attachments.length" class="flex flex-wrap items-center gap-2">
          <span class="text-13px text-[var(--el-text-color-secondary)]">附件：</span>
          <UiButton
            v-for="item in record.attachments"
            :key="item.id"
            size="small"
            :loading="attachmentLoading"
            @click="openAttachment(item)"
          >
            {{ item.filename }}（{{ formatBytes(item.sizeBytes) }}·{{ contentTypeOf(item) }}）
          </UiButton>
        </div>
        <div v-if="attachment" class="flex flex-col items-start gap-1">
          <img :src="attachment.dataUrl" :alt="attachment.filename" class="max-h-70vh max-w-full rounded border border-[var(--el-border-color)]">
          <span class="text-12px text-[var(--el-text-color-secondary)]">{{ attachment.filename }}</span>
        </div>
        <div v-if="originalOpen" class="max-h-40vh overflow-auto rounded bg-[var(--el-fill-color-light)] p-3">
          <pre class="whitespace-pre-wrap break-words text-13px">{{ original }}</pre>
        </div>
      </template>
    </div>
    <template #footer>
      <template v-if="record">
        <UiButton v-if="record.canEdit" @click="toggleOriginal">
          {{ originalOpen ? '收起原文' : '查看原文' }}
        </UiButton>
        <UiButton v-if="record.canEdit" @click="emit('edit', record.id)">编辑记录</UiButton>
        <UiButton v-if="record.canEdit" @click="emit('share', record.id)">分享</UiButton>
      </template>
      <UiButton @click="emit('update:modelValue', false)">关闭</UiButton>
    </template>
  </Dialog>
</template>
