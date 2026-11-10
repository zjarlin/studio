<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import HtmlSymbolStage from '../HtmlSymbolStage.vue'
import type { SymbolState } from '../catalog.mjs'
import type { SymbolDraft as Draft } from './symbol-draft-types'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import SymbolTemplateParameters from './SymbolTemplateParameters.vue'
import {
  HTML_STARTER_TEMPLATE,
  htmlParameters,
  htmlPreview,
  symbolContentFromHtml
} from './symbol-html-model.mjs'

// 「HTML」模式：左代码右实时预览。粘贴 HTML 即可，运行变量直接取值，
// 自定义取值逻辑写在 {{ }} 里；只有自定义变量才进入参数表。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const source = ref('')
const script = ref('')
const codeTab = ref<'html' | 'script'>('html')
const parameters = ref<Draft['parameters']>([])
const previewState = ref<SymbolState>('idle')
// 样例值只影响编辑期预览，用来验证 value 相关的自定义取值逻辑。
const sampleValue = ref(42)
const rendered = ref('')
const error = ref('')
let debounce: ReturnType<typeof setTimeout> | undefined

const HINT =
  '直接粘贴 HTML：{{ value }}、{{ state }}、{{ label }}、{{ quality }}、{{ fillFraction }} 直接读运行值；' +
  '可写三元、比较与 Round / Fixed / FormatTime 等函数，其它变量自动成为参数。' +
  '派生值写进「取值脚本」页签（一行一个 name = 表达式），结果可直接在 HTML 里引用。' +
  '取色用 var(--sym-body/outline/muted/accent/accent-dim/warm)；HTML 里的 script、表单控件与外链资源会被拒绝。'

// 编译失败保留上一次成功的预览，只把错误显示在下方，避免边写边闪空白。
function render() {
  try {
    rendered.value = htmlPreview(
      source.value,
      parameters.value,
      { value: sampleValue.value, state: previewState.value },
      script.value
    )
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function readParameters(text: string, previous: Draft['parameters']) {
  try {
    return htmlParameters(text, previous, script.value)
  } catch {
    return previous
  }
}

watch(
  () => props.draft,
  (draft) => {
    // 新图元保持空白：用户要求「粘贴个 HTML」即可，不先塞一份示例内容。
    source.value = draft.html ?? ''
    script.value = draft.script ?? ''
    parameters.value = draft.html && draft.parameters?.length
      ? draft.parameters.map((item) => ({ ...item }))
      : readParameters(source.value, draft.html ? draft.parameters ?? [] : [])
    render()
  },
  { immediate: true }
)

watch([source, script], () => {
  clearTimeout(debounce)
  debounce = setTimeout(() => {
    parameters.value = readParameters(source.value, parameters.value)
    render()
  }, 200)
})

watch(parameters, render, { deep: true })
watch([sampleValue, previewState], render)

const placeholder = computed(() => !rendered.value && !error.value)

function submit() {
  if (props.disabled) return
  try {
    emit(
      'commit',
      symbolContentFromHtml({
        category: props.draft.category,
        width: props.draft.width,
        height: props.draft.height,
        source: source.value,
        parameters: parameters.value,
        script: script.value,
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
  <div class="symbol-html">
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <div class="symbol-html__split">
      <section class="symbol-html__code">
        <header class="symbol-html__head">
          <span>源码</span>
          <span class="symbol-html__meta">{{ parameters.length }} 参数</span>
        </header>
        <ElTabs v-model="codeTab" class="symbol-html__tabs">
          <ElTabPane label="HTML" name="html">
            <div class="symbol-html__pane">
              <MonacoTemplateEditor
                v-model="source"
                height="100%"
                :readonly="disabled"
                class="symbol-html__monaco"
              />
            </div>
          </ElTabPane>
          <ElTabPane label="取值脚本" name="script">
            <div class="symbol-html__pane">
              <p class="symbol-html__script-hint">
                每行一个 <code>name = 表达式</code>；可用运行变量、参数与 Round / Fixed 等函数，结果直接写进 HTML。
              </p>
              <MonacoTemplateEditor
                v-model="script"
                height="100%"
                language="javascript"
                :readonly="disabled"
                class="symbol-html__monaco"
              />
            </div>
          </ElTabPane>
        </ElTabs>
      </section>

      <aside class="symbol-html__side">
        <header class="symbol-html__head">
          <span>预览</span>
          <div class="symbol-html__sample">
            <span>样例值</span>
            <ElInputNumber
              v-model="sampleValue"
              size="small"
              :controls="false"
              :disabled="disabled"
            />
            <ElSelect v-model="previewState" size="small" :disabled="disabled">
              <ElOption label="静止" value="idle" />
              <ElOption label="运行" value="running" />
              <ElOption label="报警" value="alarm" />
              <ElOption label="离线" value="offline" />
            </ElSelect>
          </div>
        </header>
        <div class="symbol-html__preview">
          <HtmlSymbolStage
            v-if="rendered"
            :html="rendered"
            :width="draft.width"
            :height="draft.height"
            :state="previewState"
          />
          <p v-if="placeholder" class="symbol-html__empty">
            直接粘贴 HTML，右侧立即显示外观
            <ElButton link type="primary" :disabled="disabled" @click="source = HTML_STARTER_TEMPLATE">
              填入示例
            </ElButton>
          </p>
        </div>

        <section class="symbol-html__params">
          <header class="symbol-html__head">
            <span>参数</span>
            <span class="symbol-html__meta">写法 <code v-pre>{{ label }}</code> 自动生成</span>
          </header>
          <SymbolTemplateParameters
            :parameters="parameters"
            :disabled="disabled"
            @change="parameters = $event"
          />
        </section>
      </aside>
    </div>

    <footer class="symbol-html__footer">
      <p class="symbol-html__hint">{{ HINT }}</p>
      <ElButton type="primary" size="small" :disabled="disabled" @click="submit">
        应用到图元
      </ElButton>
    </footer>
  </div>
</template>

<style scoped>
.symbol-html {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.symbol-html__split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(320px, 40%);
  gap: 12px;
  /* 与模板模式同一套分屏高度，切换页签不跳布局。 */
  height: clamp(300px, 46vh, 520px);
}
.symbol-html__code,
.symbol-html__side {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.symbol-html__monaco {
  flex: 1;
  min-height: 0;
}
.symbol-html__tabs {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}
.symbol-html__tabs :deep(.el-tabs__header) {
  margin: 0 0 6px;
}
.symbol-html__tabs :deep(.el-tabs__content) {
  flex: 1;
  min-height: 0;
}
.symbol-html__tabs :deep(.el-tab-pane) {
  height: 100%;
}
.symbol-html__pane {
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: 100%;
  min-height: 0;
}
.symbol-html__script-hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.5;
}
.symbol-html__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.symbol-html__head :deep(.el-select) {
  width: 108px;
  flex: 0 0 auto;
}
.symbol-html__sample {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.symbol-html__sample span {
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-weight: 400;
  white-space: nowrap;
}
.symbol-html__sample :deep(.el-input-number) {
  width: 76px;
  flex: 0 0 auto;
}
.symbol-html__meta {
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-weight: 400;
}
.symbol-html__preview {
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
.symbol-html__empty {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.symbol-html__params {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 0 0 auto;
  max-height: 42%;
  min-height: 0;
  overflow: auto;
}
.symbol-html__footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}
.symbol-html__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.6;
}
@media (max-width: 900px) {
  .symbol-html__split {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }
  .symbol-html__code {
    height: 260px;
    flex: none;
  }
  .symbol-html__side {
    height: 300px;
  }
}
</style>
