<script setup lang="ts">
import { UiAlert, UiInput, UiSelect, UiOption, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 新建/编辑知识条目。
 *
 * `tags` / `aliases` 在界面里是逗号分隔的字符串（与旧插件一致，中英文逗号都认），
 * 提交时切成数组；编辑必须携带当前 `version`，否则后端 409。
 * 类型只允许人工可写的五种（`SOURCE` 由收件管线独占）。
 */
import { computed, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { EDITABLE_NODE_KINDS, MemoryService, NODE_KIND_LABELS, type MemoryNode, type NodeKind } from '@zjarlin/memory-ui/shared'
defineOptions({ name: 'MemoryNodeEditorDialog' })
const props = defineProps<{
  modelValue: boolean
  mode: 'create' | 'edit'
  spaceId: string
  nodeId: string
  canWrite: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [nodeId: string]
}>()
const service = useService(MemoryService)
const message = useMessage()
const record = ref<MemoryNode | null>(null)
const title = ref('')
const kind = ref<NodeKind>('NOTE')
const content = ref('')
const url = ref('')
const tags = ref('')
const aliases = ref('')
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const dialogTitle = computed(() => props.mode === 'create' ? '新建条目' : '编辑条目')
const kindOptions = EDITABLE_NODE_KINDS.map((value) => ({ value, label: NODE_KIND_LABELS[value] }))
function splitList(value: string): string[] {
  return value.split(/[,，]/).map((item) => item.trim()).filter((item) => item !== '')
}
async function load(): Promise<void> {
  error.value = ''
  if (props.mode === 'create') {
    record.value = null
    title.value = ''
    kind.value = 'NOTE'
    content.value = ''
    url.value = ''
    tags.value = ''
    aliases.value = ''
    return
  }
  loading.value = true
  try {
    const node = await service.getNode(props.nodeId)
    record.value = node
    title.value = node.title
    kind.value = node.kind === 'SOURCE' ? 'NOTE' : node.kind
    content.value = node.content
    url.value = node.url
    tags.value = node.tags.join(', ')
    aliases.value = node.aliases.join(', ')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取条目'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
}, { immediate: true })
async function submit(): Promise<void> {
  error.value = ''
  busy.value = true
  try {
    if (!props.canWrite) throw new Error('当前空间只读')
    const draft = {
      title: title.value,
      kind: kind.value,
      content: content.value,
      url: url.value,
      tags: splitList(tags.value),
      aliases: splitList(aliases.value),
    }
    let saved: MemoryNode
    if (props.mode === 'create') {
      saved = await service.createNode(draft, props.spaceId)
    } else {
      saved = await service.updateNode(props.nodeId, { ...draft, version: record.value?.version ?? 0 })
    }
    emit('saved', saved.id)
    emit('update:modelValue', false)
    message.success('条目已保存')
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
    :title="dialogTitle"
    :fullscreen="false"
    width="720px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex flex-col gap-3">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <UiInput v-model="title" placeholder="标题（1 至 160 个字符）" maxlength="160" />
      <div class="flex gap-3">
        <UiSelect v-model="kind" class="!w-160px">
          <UiOption v-for="option in kindOptions" :key="option.value" :label="option.label" :value="option.value" />
        </UiSelect>
        <UiInput v-model="url" placeholder="来源地址（可选，http/https）" class="flex-1" />
      </div>
      <UiInput v-model="content" type="textarea" :rows="10" placeholder="正文（支持 Markdown）" />
      <div class="flex gap-3">
        <UiInput v-model="tags" placeholder="标签（逗号分隔）" />
        <UiInput v-model="aliases" placeholder="别名（逗号分隔）" />
      </div>
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton type="primary" :loading="busy" :disabled="!canWrite" @click="submit">保存</UiButton>
    </template>
  </Dialog>
</template>
