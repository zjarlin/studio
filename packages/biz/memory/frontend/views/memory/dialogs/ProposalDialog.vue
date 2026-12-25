<script setup lang="ts">
import { UiAlert, UiEmpty, UiTag, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 整理提案（待核实来源）：模型想写进知识库的条目与关系，接受/拒绝一次提交。
 *
 * `versions` 取每个 `existingId` 的 `baseVersion` —— 这是后端的乐观并发口径：
 * 提案生成之后条目若被人改过，接受就会 409 而不是悄悄覆盖。
 */
import { ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MemoryService } from '@zjarlin/memory-ui/shared'
import type { CompilationResultProposal } from '@zjarlin/memory-ui/shared'
defineOptions({ name: 'MemoryProposalDialog' })
const props = defineProps<{ modelValue: boolean; sourceId: string; canWrite: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; resolved: [] }>()
const service = useService(MemoryService)
const message = useMessage()
const proposal = ref<CompilationResultProposal | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    proposal.value = await service.proposeSource(props.sourceId)
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取提案'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
}, { immediate: true })
async function resolve(accept: boolean): Promise<void> {
  if (proposal.value === null) return
  try {
    await message.confirm(
      accept ? '确认把提案合入知识库？' : '确认拒绝此提案？',
      '处理提案',
      { type: 'warning' },
    )
  } catch {
    return
  }
  const versions: Record<string, number> = {}
  for (const entry of proposal.value.entries) {
    if (entry.existingId && entry.baseVersion !== null && entry.baseVersion !== undefined) {
      versions[entry.existingId] = entry.baseVersion
    }
  }
  busy.value = true
  try {
    await service.resolveSource(props.sourceId, { accept, versions })
    emit('resolved')
    emit('update:modelValue', false)
    message.success(accept ? '提案已合入' : '提案已拒绝')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '处理提案失败'
    message.error(error.value)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    title="整理提案"
    :fullscreen="false"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex max-h-70vh flex-col gap-3 overflow-auto pr-1">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <UiEmpty v-if="!loading && proposal === null" description="暂无提案" />
      <template v-if="proposal">
        <article
          v-for="(entry, index) in proposal.entries"
          :key="index"
          class="flex flex-col gap-1 rounded border border-[var(--el-border-color)] p-3"
        >
          <div class="flex items-center gap-2">
            <span class="font-semibold">{{ entry.draft.title || '（未命名条目）' }}</span>
            <UiTag size="small">{{ entry.draft.kind ?? 'NOTE' }}</UiTag>
            <UiTag v-if="entry.existingId" size="small" type="warning">更新已有条目</UiTag>
          </div>
          <pre class="whitespace-pre-wrap break-words text-13px">{{ entry.draft.content ?? '' }}</pre>
          <div v-if="entry.secretIds?.length" class="text-12px text-[var(--el-text-color-secondary)]">
            含 {{ entry.secretIds.length }} 个秘密字段引用
          </div>
        </article>
        <div v-if="proposal.relations?.length" class="flex flex-col gap-1">
          <div class="text-13px font-semibold">关系</div>
          <div v-for="(relation, index) in proposal.relations" :key="index" class="text-13px">
            #{{ relation.sourceIndex }} —（{{ relation.relation }}）→ #{{ relation.targetIndex }}
            <span v-if="relation.evidence" class="text-[var(--el-text-color-secondary)]">依据：{{ relation.evidence }}</span>
          </div>
        </div>
      </template>
    </div>
    <template #footer>
      <UiButton v-if="proposal && canWrite" type="danger" plain :disabled="busy" @click="resolve(false)">拒绝提案</UiButton>
      <UiButton v-if="proposal && canWrite" type="primary" :loading="busy" @click="resolve(true)">接受提案</UiButton>
      <UiButton @click="emit('update:modelValue', false)">关闭</UiButton>
    </template>
  </Dialog>
</template>
