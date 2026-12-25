<script setup lang="ts">
import { UiAlert, UiTag, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
/**
 * 知识条目详情：正文、元数据、关系、版本历史与回退。
 *
 * 关系两端的标题优先取当前图谱（已加载的那份），取不到就显示 ID —— 节点可能
 * 不在「截断的图谱」里，这不等于它不存在。
 */
import { computed, ref, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  MemoryService,
  NODE_KIND_LABELS,
  type MemoryEdge,
  type MemoryNode,
  type WikiRevision,
} from '@zjarlin/memory-ui/shared'
import { MarkdownView } from '../components/public'
import { formatTime } from '../public'
import { publicText } from '../public'
defineOptions({ name: 'MemoryNodeDetailDialog' })
const props = defineProps<{
  modelValue: boolean
  nodeId: string
  canWrite: boolean
  titles: Readonly<Record<string, string>>
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  edit: [nodeId: string]
  deleted: []
}>()
const service = useService(MemoryService)
const message = useMessage()
const record = ref<MemoryNode | null>(null)
const edges = ref<MemoryEdge[]>([])
const revisions = ref<WikiRevision[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const content = computed(() => record.value === null ? '' : publicText(record.value.content))
const titleOf = (id: string): string => props.titles[id] ?? id
async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [node, nodeEdges, history] = await Promise.all([
      service.getNode(props.nodeId),
      service.nodeEdges(props.nodeId),
      service.revisions(props.nodeId),
    ])
    record.value = node
    edges.value = nodeEdges
    revisions.value = history
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '无法读取条目'
  } finally {
    loading.value = false
  }
}
watch(() => props.modelValue, (open) => {
  if (open) void load()
}, { immediate: true })
async function rollback(version: number): Promise<void> {
  if (record.value === null) return
  try {
    await message.confirm(`确认回退到 v${version}？当前版本记录仍会保留。`, '回退版本', { type: 'warning' })
  } catch {
    return
  }
  busy.value = true
  try {
    await service.rollback(props.nodeId, { version, currentVersion: record.value.version })
    await load()
    message.success('已回退')
  } catch (failure) {
    message.error(failure instanceof Error ? failure.message : '回退失败')
  } finally {
    busy.value = false
  }
}
async function remove(): Promise<void> {
  try {
    await message.confirm('确认删除此知识条目及其关系？', '删除条目', { type: 'warning' })
  } catch {
    return
  }
  busy.value = true
  try {
    await service.deleteNode(props.nodeId)
    emit('deleted')
    emit('update:modelValue', false)
    message.success('已删除')
  } catch (failure) {
    message.error(failure instanceof Error ? failure.message : '删除失败')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Dialog
    :model-value="modelValue"
    title="知识条目"
    :fullscreen="false"
    width="800px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="flex max-h-70vh flex-col gap-3 overflow-auto pr-1">
      <UiAlert v-if="error" :title="error" type="error" :closable="false" />
      <template v-if="record">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-16px font-semibold">{{ record.title }}</span>
          <UiTag size="small">{{ NODE_KIND_LABELS[record.kind] }}</UiTag>
          <span class="text-12px text-[var(--el-text-color-secondary)]">
            v{{ record.version }} · {{ formatTime(record.updatedAt) }}
          </span>
        </div>
        <div class="flex flex-wrap gap-x-6 gap-y-1 text-13px">
          <span>标签：{{ record.tags.length ? record.tags.join('、') : '-' }}</span>
          <span>别名：{{ record.aliases.length ? record.aliases.join('、') : '-' }}</span>
          <span v-if="record.url">
            来源：<a :href="record.url" target="_blank" rel="noopener noreferrer" class="text-[var(--el-color-primary)]">{{ record.url }}</a>
          </span>
        </div>
        <div class="rounded border border-[var(--el-border-color)] p-3">
          <MarkdownView :source="content" />
        </div>
        <div v-if="edges.length" class="flex flex-col gap-1">
          <div class="text-13px font-semibold">关系（{{ edges.length }}）</div>
          <div v-for="edge in edges" :key="edge.id" class="text-13px">
            {{ titleOf(edge.source) }} —（{{ edge.relation }}）→ {{ titleOf(edge.target) }}
            <span v-if="edge.evidence" class="text-[var(--el-text-color-secondary)]">依据：{{ edge.evidence }}</span>
          </div>
        </div>
        <div v-if="revisions.length" class="flex flex-col gap-1">
          <div class="text-13px font-semibold">版本历史（最近 {{ revisions.length }} 条）</div>
          <div v-for="revision in revisions" :key="revision.version" class="flex items-center justify-between gap-2 text-13px">
            <span>
              v{{ revision.version }} · {{ formatTime(revision.updatedAt) }} · {{ revision.authorType }}
            </span>
            <UiButton
              v-if="canWrite && revision.version !== record.version"
              link
              type="primary"
              :disabled="busy"
              @click="rollback(revision.version)"
            >
              回退到此版本
            </UiButton>
          </div>
        </div>
      </template>
    </div>
    <template #footer>
      <UiButton v-if="record && canWrite" type="danger" plain :disabled="busy" @click="remove">删除条目</UiButton>
      <UiButton v-if="record && canWrite" @click="emit('edit', record.id)">编辑条目</UiButton>
      <UiButton @click="emit('update:modelValue', false)">关闭</UiButton>
    </template>
  </Dialog>
</template>
