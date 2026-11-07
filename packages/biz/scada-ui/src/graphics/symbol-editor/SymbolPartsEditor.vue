<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import SymbolParts from '../SymbolParts.vue'
import {
  addPathPart,
  addPort,
  addTextPart,
  removePart,
  removePort,
  symbolContentFromDraft,
  updatePart
} from './symbol-draft.mjs'

import type { SymbolDraft as Draft, SymbolDraftPart as DraftPart } from './symbol-draft-types'

const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

// 在线编辑只改草稿副本：父组件的资产内容在显式保存前保持不变。
const working = ref<Draft>(clone(props.draft))
const selected = ref('')
const selectedPart = computed(() =>
  working.value.parts.find((part) => part.id === selected.value)
)

function clone(value: Draft): Draft {
  return JSON.parse(JSON.stringify(value))
}

// 打开另一个图元时重置编辑态，避免把上一个部件 ID 带到新草稿。
watch(
  () => props.draft,
  (value) => {
    working.value = clone(value)
    selected.value = value.parts[0]?.id ?? ''
  },
  { immediate: true }
)

function apply(next: Draft) {
  working.value = next
  if (!next.parts.some((part) => part.id === selected.value)) {
    selected.value = next.parts[0]?.id ?? ''
  }
}

function addPath() {
  if (props.disabled) return
  apply(addPathPart(working.value))
}

function addText() {
  if (props.disabled) return
  apply(addTextPart(working.value))
}

function remove(id: string) {
  if (props.disabled) return
  try {
    apply(removePart(working.value, id))
  } catch (error) {
    ElMessage.warning(error instanceof Error ? error.message : String(error))
  }
}

function patch(key: string, value: unknown) {
  if (props.disabled || !selectedPart.value) return
  try {
    apply(updatePart(working.value, selectedPart.value.id, { [key]: value }))
  } catch (error) {
    ElMessage.warning(error instanceof Error ? error.message : String(error))
  }
}

function addAnchor() {
  if (props.disabled) return
  try {
    apply(addPort(working.value, Math.round(working.value.width / 2), 0))
  } catch (error) {
    ElMessage.warning(error instanceof Error ? error.message : String(error))
  }
}

function removeAnchor(id: string) {
  if (props.disabled) return
  try {
    apply(removePort(working.value, id))
  } catch (error) {
    ElMessage.warning(error instanceof Error ? error.message : String(error))
  }
}

function submit() {
  if (props.disabled) return
  try {
    // 手工改动部件后模板不再对应当前图形，提交时不保留旧模板。
    emit('commit', symbolContentFromDraft({ ...working.value, template: '', parameters: [] }))
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error))
  }
}
</script>

<template>
  <div class="symbol-draft">
    <div class="symbol-draft__preview">
      <!-- 与图库、场景导出共用同一个部件渲染器，不再单独维护一份 SVG 模板。 -->
      <div class="symbol-draft__canvas">
        <SymbolParts :parts="working.parts" :width="working.width" :height="working.height" />
      </div>
      <p class="symbol-draft__meta">
        {{ working.width }} × {{ working.height }} · {{ working.parts.length }} 部件 ·
        {{ working.ports.length }} 端口
      </p>
    </div>
    <div class="symbol-draft__tools">
      <ElButton size="small" :disabled="disabled" @click="addPath">加路径</ElButton>
      <ElButton size="small" :disabled="disabled" @click="addText">加文本</ElButton>
      <ElButton size="small" :disabled="disabled" @click="addAnchor">加端口</ElButton>
    </div>
    <ElTable
      :data="working.parts"
      size="small"
      max-height="150"
      highlight-current-row
      @current-change="(row: DraftPart | undefined) => (selected = row?.id ?? '')"
    >
      <ElTableColumn prop="id" label="部件" min-width="80" />
      <ElTableColumn label="类型" min-width="60">
        <template #default="{ row }">{{
          row.image !== undefined ? '图片' : row.text !== undefined ? '文本' : '路径'
        }}</template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="60">
        <template #default="{ row }">
          <ElButton link type="danger" :disabled="disabled" @click="remove(row.id)">删</ElButton>
        </template>
      </ElTableColumn>
    </ElTable>
    <ElForm label-position="top" size="small" :disabled="disabled || !selectedPart">
      <ElFormItem v-if="selectedPart && selectedPart.d !== undefined" label="路径 d">
        <ElInput
          :model-value="selectedPart.d"
          type="textarea"
          :rows="2"
          @update:model-value="patch('d', $event)"
        />
      </ElFormItem>
      <ElFormItem v-if="selectedPart && selectedPart.text !== undefined" label="文本">
        <ElInput
          :model-value="selectedPart.text"
          @update:model-value="patch('text', $event)"
        />
      </ElFormItem>
      <ElFormItem v-if="selectedPart && selectedPart.text === undefined" label="填充">
        <ElSelect
          :model-value="selectedPart.fill"
          @update:model-value="patch('fill', $event)"
        >
          <ElOption label="主体" value="body" />
          <ElOption label="轮廓" value="outline" />
          <ElOption label="弱化" value="muted" />
          <ElOption label="强调" value="accent" />
          <ElOption label="暗强调" value="accentDim" />
          <ElOption label="警示" value="warm" />
          <ElOption label="无色" value="none" />
        </ElSelect>
      </ElFormItem>
    </ElForm>
    <div v-if="working.ports.length" class="symbol-draft__ports">
      <ElTag
        v-for="port in working.ports"
        :key="port.id"
        size="small"
        closable
        :disable-transitions="true"
        @close="removeAnchor(port.id)"
        >{{ port.id }} ({{ port.x }}, {{ port.y }})</ElTag
      >
    </div>
    <ElButton type="primary" size="small" :disabled="disabled" @click="submit">应用到图元</ElButton>
  </div>
</template>

<style scoped>
.symbol-draft {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.symbol-draft__preview {
  display: flex;
  align-items: center;
  gap: 12px;
}
.symbol-draft__canvas {
  width: 128px;
  height: 128px;
  flex: 0 0 128px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: #0b1218;
}
.symbol-draft__canvas :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}
.symbol-draft__meta {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.symbol-draft__tools {
  display: flex;
  gap: 6px;
}
.symbol-draft__ports {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
