<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import SymbolParts from '../SymbolParts.vue'
import type { SymbolPart, SymbolState } from '../catalog.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import { SVG_SYMBOL_PROMPT, symbolContentFromSvg, svgPreview } from './svg-symbol-model.mjs'
import { sourceUsage } from './source-limit.mjs'

// 「SVG」模式：粘贴 AI 画的标准 SVG，左边代码右边预览。
// 这是给模型的通用格式——不需要学本项目的模板方言，任何 SVG 生成结果都能直接导入。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const source = ref('')
const previewState = ref<SymbolState>('idle')
const parts = ref<SymbolPart[]>([])
const warnings = ref<string[]>([])
const error = ref('')
// AI 描摹出来的 SVG 常带几十万字符的路径：页眉先给出体积，别等保存才报错。
const usage = computed(() => sourceUsage(source.value))
let debounce: ReturnType<typeof setTimeout> | undefined

const HINT =
  '粘贴标准 SVG：viewBox、g 与 transform 都会按原样烘焙；fill/stroke 的十六进制颜色自动归到调色板。' +
  '不支持 use、symbol、clipPath、mask、filter、pattern、style 块与外链图片，遇到会提示改法。'

// 编译失败保留上一次成功的预览，只把错误显示在下方，避免边写边闪空白。
function render() {
  try {
    const result = svgPreview(source.value, props.draft.width, props.draft.height)
    parts.value = result.parts
    warnings.value = result.warnings
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

watch(
  () => props.draft,
  (draft) => {
    // 新图元保持空白：AI 生成的内容由用户粘贴，不预填示例冒充用户输入。
    source.value = draft.svg ?? ''
    if (source.value.trim()) {
      render()
      return
    }
    // 没有 SVG 源码的已有图元（手绘/模板/HTML）先展示当前几何，避免误以为图元是空的。
    parts.value = (draft.parts ?? []) as SymbolPart[]
    warnings.value = []
    error.value = ''
  },
  { immediate: true }
)

watch(source, () => {
  clearTimeout(debounce)
  debounce = setTimeout(render, 200)
})

const count = computed(() => parts.value.length)

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(SVG_SYMBOL_PROMPT)
    ElMessage.success('AI 提示词已复制：到任意模型里生成后粘贴回来即可')
  } catch {
    ElMessage.warning('浏览器拒绝了剪贴板读写，请手动复制提示词')
  }
}

function submit() {
  if (props.disabled) return
  try {
    emit(
      'commit',
      symbolContentFromSvg({
        category: props.draft.category,
        width: props.draft.width,
        height: props.draft.height,
        source: source.value,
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
  <div class="symbol-svg">
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <ElAlert
      v-for="warning in warnings"
      :key="warning"
      :title="warning"
      type="warning"
      :closable="false"
      show-icon
    />

    <div class="symbol-svg__split">
      <section class="symbol-svg__code">
        <header class="symbol-svg__head">
          <span>标准 SVG</span>
          <span class="symbol-svg__meta">
            <span :class="{ 'symbol-svg__over': usage.over, 'symbol-svg__near': usage.near }" :title="usage.title">
              {{ usage.label }}
            </span>
            · {{ count }} 部件
            <ElButton link type="primary" size="small" :disabled="disabled" @click="copyPrompt">
              复制 AI 提示词
            </ElButton>
          </span>
        </header>
        <MonacoTemplateEditor
          v-model="source"
          height="100%"
          :readonly="disabled"
          class="symbol-svg__monaco"
        />
      </section>

      <aside class="symbol-svg__side">
        <header class="symbol-svg__head">
          <span>预览</span>
          <ElSelect v-model="previewState" size="small" :disabled="disabled">
            <ElOption label="静止" value="idle" />
            <ElOption label="运行" value="running" />
            <ElOption label="报警" value="alarm" />
            <ElOption label="离线" value="offline" />
          </ElSelect>
        </header>
        <div class="symbol-svg__preview">
          <SymbolParts
            :parts="parts"
            :state="previewState"
            :width="draft.width"
            :height="draft.height"
          />
        </div>
      </aside>
    </div>

    <footer class="symbol-svg__footer">
      <p class="symbol-svg__hint">{{ HINT }}</p>
      <ElButton type="primary" size="small" :disabled="disabled" @click="submit">
        应用到图元
      </ElButton>
    </footer>
  </div>
</template>

<style scoped>
.symbol-svg {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.symbol-svg__split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(280px, 38%);
  gap: 12px;
  /* 分屏高度只跟视口走；两侧各自滚动，避免对话框被内容顶出屏幕。 */
  height: clamp(300px, 46vh, 520px);
}
.symbol-svg__code,
.symbol-svg__side {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.symbol-svg__monaco {
  flex: 1;
  min-height: 0;
}
.symbol-svg__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.symbol-svg__head :deep(.el-select) {
  width: 108px;
  flex: 0 0 auto;
}
.symbol-svg__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-weight: 400;
}
/* 接近上限提醒，超限才变红；都不阻塞编辑，只提前告知保存结果。 */
.symbol-svg__near {
  color: var(--el-color-warning);
}
.symbol-svg__over {
  color: var(--el-color-danger);
  font-weight: 600;
}
.symbol-svg__preview {
  display: grid;
  place-items: center;
  flex: 1 1 auto;
  min-height: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-fill-color-lighter);
}
.symbol-svg__preview :deep(svg) {
  max-width: 100%;
  max-height: 100%;
  height: auto;
}
.symbol-svg__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.symbol-svg__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
</style>
