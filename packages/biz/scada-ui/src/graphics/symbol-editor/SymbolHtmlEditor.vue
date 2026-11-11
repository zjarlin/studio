<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import HtmlSymbolStage from '../HtmlSymbolStage.vue'
import type { SymbolDraft as Draft } from './symbol-draft-types'
import MonacoTemplateEditor from './MonacoTemplateEditor.vue'
import SymbolTemplateParameters from './SymbolTemplateParameters.vue'
import {
  HTML_STARTER_TEMPLATE,
  htmlParameters,
  htmlPreview,
  htmlWarnings,
  symbolContentFromHtml
} from './symbol-html-model.mjs'
import { sourceUsage } from './source-limit.mjs'

// 「HTML」模式：左代码右实时预览。粘贴 HTML 即可，运行变量直接取值，
// 自定义取值逻辑写在 {{ }} 里；只有自定义变量才进入参数表。
const props = defineProps<{ draft: Draft; disabled?: boolean }>()
const emit = defineEmits<{ commit: [content: Record<string, unknown>] }>()

const source = ref('')
const script = ref('')
const codeTab = ref<'html' | 'script'>('html')
const parameters = ref<Draft['parameters']>([])
const rendered = ref('')
const error = ref('')
// 清洗能过但画出来必为空/无交互的写法：给建议，不阻塞保存。
const warnings = ref<string[]>([])
let debounce: ReturnType<typeof setTimeout> | undefined

const HINT =
  '直接粘贴 HTML（整段网页也可以）：只保留 head 里的样式与 body 内容，html / body 选择器与 vh 会落到图元盒子。' +
  '需要循环或条件时写 v-for / v-if / v-show / :attr（编辑期编译成静态 HTML）。' +
  '{{ value }}、{{ state }}、{{ label }}、{{ quality }}、{{ fillFraction }} 直接读运行值；' +
  '可写三元、比较与 Round / Fixed / FormatTime 等函数，其它变量自动成为参数。' +
  '派生值写进「取值脚本」页签（一行一个 name = 表达式），结果可直接在 HTML 里引用。' +
  '取色用 var(--sym-body/outline/muted/accent/accent-dim/warm)；' +
  '写 <script> 会在沙箱里真正执行（可以画 <canvas> 动画）：用 scada.onMessage(fn) 收读数、' +
  'scada.emit(type, detail) 上报事件；脚本与世界隔离 —— 不能联网、不能读宿主 DOM/Cookie，' +
  '可用事件为画布支持的那十种（CLICK / DOUBLE_CLICK / POINTER_DOWN / POINTER_UP / ' +
  'POINTER_HOLD / CHANGE / ENTER / LEAVE / LOAD / TIMER）。' +
  'button / input / select / progress / meter / details 可以画（按 value、checked、selected、open 属性定格），' +
  '但它们只是一张图：点击与输入不会发生，交互请用图元实例的「事件绑定」或组件图元。' +
  'iframe、音视频、外链脚本与外链资源仍会被拒绝。'

// 编译失败保留上一次成功的预览，只把错误显示在下方，避免边写边闪空白。
function render() {
  warnings.value = htmlWarnings(source.value)
  try {
    rendered.value = htmlPreview(source.value, parameters.value, {}, script.value, {
      width: props.draft.width,
      height: props.draft.height
    })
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

const placeholder = computed(() => !rendered.value && !error.value)
// 页眉常驻「已用 / 上限」：粘贴大段 HTML 时先看到体积，不用等保存被拒。
const usage = computed(() => sourceUsage(source.value))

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
    <ElAlert
      v-for="warning in warnings"
      :key="warning"
      :title="warning"
      type="warning"
      :closable="false"
      show-icon
    />

    <div class="symbol-html__split">
      <section class="symbol-html__code">
        <header class="symbol-html__head">
          <span>源码</span>
          <span class="symbol-html__meta">
            <span :class="{ 'symbol-html__over': usage.over, 'symbol-html__near': usage.near }" :title="usage.title">
              {{ usage.label }}
            </span>
            · {{ parameters.length }} 参数
          </span>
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
                与脚本资产同一套语法：可写 <code>if</code> / <code>for</code> / <code>select</code> 与数组下标
                <code>data.rows[i]</code>，用 <code>Count</code> / <code>Sum</code> / <code>Join</code> 遍历。
                可读运行变量与参数，结果直接写进 HTML。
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
        </header>
        <div class="symbol-html__preview">
          <HtmlSymbolStage
            v-if="rendered"
            :html="rendered"
            :width="draft.width"
            :height="draft.height"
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
/* 与 .el-tabs--top 同向，页签头固定在编辑区上方。 */
.symbol-html__tabs {
  display: flex;
  flex: 1;
  flex-direction: column-reverse;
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
.symbol-html__meta {
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-weight: 400;
}
/* 接近上限提醒，超限才变红；两者都不阻塞编辑，只提前告知保存结果。 */
.symbol-html__near {
  color: var(--el-color-warning);
}
.symbol-html__over {
  color: var(--el-color-danger);
  font-weight: 600;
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
  background: var(--el-fill-color-lighter, #f4ecdf);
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
