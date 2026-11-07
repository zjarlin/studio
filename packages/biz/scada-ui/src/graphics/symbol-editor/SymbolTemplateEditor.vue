<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import SymbolParts from '../SymbolParts.vue'
import type { SymbolPart } from '../catalog.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import SymbolTemplateParameters from './SymbolTemplateParameters.vue'
import {
  STARTER_TEMPLATE,
  symbolContentFromTemplate,
  templateParameters,
  templateParts
} from './symbol-template-model.mjs'

const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const source = ref('')
const parameters = ref<Draft['parameters']>([])
const previewState = ref<'idle' | 'running' | 'alarm' | 'offline'>('idle')
const error = ref('')
const parts = ref<SymbolPart[]>([])
let debounce: ReturnType<typeof setTimeout> | undefined

// 编译失败保留上一次成功的预览，只把错误显示在下方，避免边写边闪空白。
function render() {
  try {
    parts.value = templateParts(source.value, parameters.value)
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function readParameters(text: string, previous: Draft['parameters']) {
  try {
    return templateParameters(text, previous)
  } catch {
    return previous
  }
}

watch(
  () => props.draft,
  (draft) => {
    source.value = draft.template || STARTER_TEMPLATE
    parameters.value = draft.parameters?.length
      ? draft.parameters.map((item) => ({ ...item }))
      : readParameters(source.value, [])
    render()
  },
  { immediate: true }
)

watch(source, () => {
  clearTimeout(debounce)
  debounce = setTimeout(() => {
    parameters.value = readParameters(source.value, parameters.value)
    render()
  }, 200)
})

watch(parameters, render, { deep: true })

function submit() {
  if (props.disabled) return
  try {
    emit(
      'commit',
      symbolContentFromTemplate({
        category: props.draft.category,
        width: props.draft.width,
        height: props.draft.height,
        source: source.value,
        parameters: parameters.value,
        ports: props.draft.ports,
        signals: props.draft.signals
      })
    )
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  }
}
</script>

<template>
  <div class="symbol-template">
    <div class="symbol-template__body">
      <MonacoTemplateEditor v-model="source" :height="320" :readonly="disabled" />
      <aside class="symbol-template__side">
        <div class="symbol-template__preview">
          <SymbolParts :parts="parts" :state="previewState" />
        </div>
        <ElSelect v-model="previewState" size="small" :disabled="disabled">
          <ElOption label="静止" value="idle" />
          <ElOption label="运行" value="running" />
          <ElOption label="报警" value="alarm" />
          <ElOption label="离线" value="offline" />
        </ElSelect>
        <p class="symbol-template__meta">{{ parts.length }} 部件 · {{ parameters.length }} 参数</p>
      </aside>
    </div>

    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <section class="symbol-template__params">
      <header>参数</header>
      <SymbolTemplateParameters
        :parameters="parameters"
        :disabled="disabled"
        @change="parameters = $event"
      />
    </section>

    <p class="symbol-template__hint">
      变量来自模板本身；颜色用调色板 none / body / outline / muted / accent / accentDim / warm。
      应用后按当前参数生成部件，同时保留模板供下次编辑。
    </p>
    <ElButton type="primary" size="small" :disabled="disabled" @click="submit">应用到图元</ElButton>
  </div>
</template>

<style scoped>
.symbol-template {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.symbol-template__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 168px;
  gap: 10px;
}
.symbol-template__side {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.symbol-template__preview {
  display: grid;
  place-items: center;
  height: 150px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: #0b1218;
}
.symbol-template__preview :deep(svg) {
  width: 128px;
  height: 128px;
}
.symbol-template__meta {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.symbol-template__params {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.symbol-template__params > header {
  font-size: 12px;
  font-weight: 600;
}
.symbol-template__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
</style>
