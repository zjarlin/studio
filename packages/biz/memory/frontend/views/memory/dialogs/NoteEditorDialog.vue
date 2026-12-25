<script setup lang="ts">
import { UiAlert, UiInput, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 写/改一条随心记。
 *
 * 写作走 `capture()`（origin='note'，带 `requestId` 做幂等），修改走
 * `updateSource()`（带当前 `version` 做乐观并发）。两条路径的**提交按钮文案**
 * 与旧插件一致：「保存随心记」/「保存修改」。
 *
 * 图片只在新建时可选：旧协议没有「给已有来源追加附件」的端点，
 * 编辑记录只改正文；这一点在对话框里明确写出来，避免用户以为图片改了。
 */
import { computed, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService, type AttachmentDraft } from '@zjarlin/memory-ui/shared'
import { appendImages, MAX_IMAGES } from '../public'
import { publicText } from '../public'
import { MarkdownView } from '../components/public'
defineOptions({ name: 'MemoryNoteEditorDialog' })
const props = defineProps<{
  modelValue: boolean
  mode: 'create' | 'edit'
  spaceId: string
  sourceId: string
  canWrite: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: []
}>()
const service = useService(MemoryService)
const message = useMessage()
const text = ref('')
const images = ref<AttachmentDraft[]>([])
const version = ref(0)
const requestId = ref(crypto.randomUUID())
const busy = ref(false)
const loading = ref(false)
const error = ref('')
const preview = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const title = computed(() => props.mode === 'create' ? '写随心记' : '编辑记录')
const submitLabel = computed(() => props.mode === 'create' ? '保存随心记' : '保存修改')
const byteLength = computed(() => new TextEncoder().encode(text.value).length)
async function openCreate(): Promise<void> {
  text.value = ''
  images.value = []
  requestId.value = crypto.randomUUID()
  version.value = 0
  error.value = ''
  preview.value = false
}
async function openEdit(): Promise<void> {
  loading.value = true
  error.value = ''
  preview.value = false
  try {
    const [record, original] = await Promise.all([
      service.getSource(props.sourceId),
      service.readOriginal(props.sourceId),
    ])
    text.value = original.value
    version.value = record.version
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取记录'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (!open) return
  if (props.mode === 'create') void openCreate()
  else void openEdit()
}, { immediate: true })
function onInput(): void {
  // 内容一变就换幂等键：同一 requestId 提交不同内容会被后端拒绝（stale 409 口径）。
  requestId.value = crypto.randomUUID()
}
async function chooseImages(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (files.length === 0) return
  try {
    images.value = await appendImages(images.value, files)
    requestId.value = crypto.randomUUID()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取图片'
  }
}
function removeImage(index: number): void {
  images.value = images.value.filter((_item, position) => position !== index)
  requestId.value = crypto.randomUUID()
}
async function submit(): Promise<void> {
  error.value = ''
  if (byteLength.value > 100_000) {
    error.value = '正文不能超过 100 KB'
    return
  }
  busy.value = true
  try {
    if (props.mode === 'create') {
      if (!props.canWrite) throw new Error('当前空间只读')
      if (text.value.trim() === '' && images.value.length === 0) throw new Error('请填写内容或添加图片')
      await service.capture({
        requestId: requestId.value,
        text: text.value,
        spaceId: props.spaceId,
        origin: 'note',
        ...(images.value.length === 0 ? {} : { images: images.value }),
      })
    } else {
      await service.updateSource(props.sourceId, { text: text.value, version: version.value })
    }
    emit('saved')
    emit('update:modelValue', false)
    message.success('已保存')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '保存失败'
    message.error(error.value)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    :title="title"
    :fullscreen="false"
    width="720px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <div v-if="mode === 'edit'" class="text-12px text-[var(--el-text-color-secondary)]">
        编辑只修改正文；图片附件仅在新建时提交。
      </div>
      <div class="flex items-center justify-between text-12px text-[var(--el-text-color-secondary)]">
        <span>支持 Markdown：标题、列表、引用、代码块、链接</span>
        <span :class="byteLength > 100_000 ? 'text-[var(--el-color-danger)]' : ''">
          {{ byteLength }} / 100000 字节
        </span>
      </div>
      <UiInput
        v-show="!preview"
        v-model="text"
        type="textarea"
        :rows="12"
        placeholder="随手记点什么…（Ctrl/Cmd + Enter 保存）"
        @input="onInput"
        @keydown.enter.ctrl.prevent="submit"
        @keydown.enter.meta.prevent="submit"
      />
      <div v-show="preview" class="min-h-200px rounded border border-[var(--el-border-color)] p-3">
        <MarkdownView :source="publicText(text)" />
      </div>
      <div class="flex items-center gap-2">
        <UiButton size="small" @click="preview = !preview">{{ preview ? '编辑' : '预览' }}</UiButton>
        <span class="text-12px text-[var(--el-text-color-secondary)]">
          保存时疑似凭据会转成保密字段，正文只留占位符；预览显示的是你正在写的原文。
        </span>
      </div>
      <template v-if="mode === 'create'">
        <div class="flex items-center gap-2 text-13px">
          <UiButton size="small" @click="fileInput?.click()">添加图片</UiButton>
          <span class="text-[var(--el-text-color-secondary)]">
            至多 {{ MAX_IMAGES }} 张，单张与合计均不超过 700 KB（PNG/JPEG/GIF/WebP）
          </span>
          <input
            ref="fileInput"
            class="hidden"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            multiple
            @change="chooseImages"
          />
        </div>
        <div v-if="images.length" class="flex flex-wrap gap-3">
          <div v-for="(image, index) in images" :key="`${image.filename}-${index}`" class="flex flex-col items-center gap-1">
            <img :src="image.dataUrl" :alt="image.filename" class="h-20 w-20 rounded object-cover">
            <span class="max-w-20 truncate text-12px" :title="image.filename">{{ image.filename }}</span>
            <UiButton link type="danger" size="small" @click="removeImage(index)">移除图片</UiButton>
          </div>
        </div>
      </template>
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton type="primary" :loading="busy" :disabled="!canWrite" @click="submit">{{ submitLabel }}</UiButton>
    </template>
  </Dialog>
</template>
