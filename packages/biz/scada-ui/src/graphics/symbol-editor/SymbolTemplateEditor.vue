<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import SymbolParts from '../SymbolParts.vue'
import type { SymbolPart } from '../catalog.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import SymbolTemplateParameters from './SymbolTemplateParameters.vue'
import { sourceUsage } from './source-limit.mjs'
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
// 模板源码也按同一上限校验：页眉常驻「已用 / 上限」，超长时保存前就看得见。
const usage = computed(() => sourceUsage(source.value))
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
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <!-- 左代码右预览：两侧等高，预览复用 SymbolParts 这一份唯一渲染实现。 -->
    <div class="symbol-template__split">
      <section class="symbol-template__code">
        <header class="symbol-template__head">
          <span>模板</span>
          <span class="symbol-template__meta">
            <span :class="{ 'symbol-template__over': usage.over, 'symbol-template__near': usage.near }" :title="usage.title">
              {{ usage.label }}
            </span>
            · {{ parts.length }} 部件 · {{ parameters.length }} 参数
          </span>
        </header>
        <MonacoTemplateEditor
          v-model="source"
          height="100%"
          :readonly="disabled"
          class="symbol-template__monaco"
        />
      </section>

      <aside class="symbol-template__side">
        <header class="symbol-template__head">
          <span>预览</span>
          <ElSelect v-model="previewState" size="small" :disabled="disabled">
            <ElOption label="静止" value="idle" />
            <ElOption label="运行" value="running" />
            <ElOption label="报警" value="alarm" />
            <ElOption label="离线" value="offline" />
          </ElSelect>
        </header>
        <div class="symbol-template__preview">
          <SymbolParts :parts="parts" :state="previewState" />
        </div>

        <section class="symbol-template__params">
          <header class="symbol-template__head">
            <span>参数</span>
            <span class="symbol-template__meta">模板变量自动生成</span>
          </header>
          <SymbolTemplateParameters
            :parameters="parameters"
            :disabled="disabled"
            @change="parameters = $event"
          />
        </section>
      </aside>
    </div>

    <footer class="symbol-template__footer">
      <p class="symbol-template__hint">
        变量来自模板本身；颜色用调色板 none / body / outline / muted / accent / accentDim / warm。
        模板只描述几何：点击、定时等事件在画布上选中图元后于「事件绑定」配置。
      </p>
      <ElButton type="primary" size="small" :disabled="disabled" @click="submit">
        应用到图元
      </ElButton>
    </footer>
  </div>
</template>

<style scoped>
.symbol-template {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.symbol-template__split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(360px, 44%);
  gap: 12px;
  /* 分屏高度只跟视口走；两侧各自滚动，避免对话框被内容顶出屏幕。 */
  height: clamp(300px, 46vh, 520px);
}
.symbol-template__code,
.symbol-template__side {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.symbol-template__monaco {
  flex: 1;
  min-height: 0;
}
.symbol-template__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.symbol-template__head > span {
  flex: 0 0 auto;
}
.symbol-template__head :deep(.el-select) {
  width: 108px;
  flex: 0 0 auto;
}
.symbol-template__meta {
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-weight: 400;
}
/* 接近上限提醒，超限才变红；两者都不阻塞编辑。 */
.symbol-template__near {
  color: var(--el-color-warning);
}
.symbol-template__over {
  color: var(--el-color-danger);
  font-weight: 600;
}
.symbol-template__preview {
  display: grid;
  place-items: center;
  flex: 1 1 auto;
  min-height: 0;
  padding: 8px;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: #0b1218;
}
.symbol-template__preview :deep(svg) {
  width: 100%;
  height: 100%;
}
.symbol-template__params {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 0 0 auto;
  max-height: 46%;
  min-height: 0;
  overflow: auto;
}
.symbol-template__footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}
.symbol-template__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.6;
}
@media (max-width: 900px) {
  .symbol-template__split {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }
  .symbol-template__code {
    height: 260px;
    flex: none;
  }
  .symbol-template__side {
    height: 300px;
  }
}
</style>
