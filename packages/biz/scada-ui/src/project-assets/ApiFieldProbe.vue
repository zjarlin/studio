<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { canvasRequest } from '../api/http'
import { flattenPaths, parseValuePath } from '../graphics/api-value.mjs'

// 接口试读：把一次真实响应的字段摊平成可点选的路径清单。
// 试读与运行态走同一个 JVM 动作端点（HTTP_REQUEST + apiKey），
// 所以这里看到的字段就是运行时会拿到的结构；请求头、凭据与超时全在服务端。
// 只负责「试读 + 选字段」这一件事，绑定本身仍由 DrawingApiBinding 维护。
const props = defineProps<{
  code: string
  /** 当前业务项目；为空表示宿主没传，试读按钮禁用。 */
  projectId?: string
  /** 已选路径，用于高亮命中的那一行。 */
  currentPath?: string
}>()
const emit = defineEmits<{ pick: [path: string] }>()

const probing = ref(false)
const error = ref('')
// bindable：路径能否写进绑定。键里带空格/连字符时点号语法表达不了，只能禁用并提示改脚本。
const fields = ref<{ path: string; type: string; preview: string; bindable: boolean }[]>([])
const raw = ref('')
// 带 {{name}} 的接口需要示例变量才能试读；空对象等价于「不传变量」。
const variables = ref('{}')

const canProbe = computed(() => Boolean(props.code && props.projectId) && !probing.value)

function reset() {
  error.value = ''
  fields.value = []
  raw.value = ''
}

/** 空 JSON 视为不传变量；写坏了就明确报错，不静默降级成空对象。 */
function parseVariables(): Record<string, unknown> | undefined {
  const text = variables.value.trim()
  if (!text) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('试读变量不是有效 JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('试读变量必须是 JSON 对象')
  }
  return parsed as Record<string, unknown>
}

async function probe() {
  if (!canProbe.value) return
  reset()
  probing.value = true
  try {
    const value = parseVariables()
    const result = await canvasRequest().post<{ output?: { status: number; body: string } }>({
      url: '/iot/scada-asset/actions',
      params: { projectId: props.projectId },
      data: { type: 'HTTP_REQUEST', apiKey: props.code, value: value ?? {} },
      timeout: 30000
    })
    const text = result?.output?.body ?? ''
    raw.value = text
    let parsed: unknown
    try {
      parsed = text ? JSON.parse(text) : undefined
    } catch {
      error.value = '响应不是 JSON，无法按字段取值；可直接写取值脚本处理文本'
      return
    }
    // 根是裸标量时 flattenPaths 给 `$`，它本身是合法路径，`$` 表示整个响应体。
    fields.value = flattenPaths(parsed).map((field) => ({
      ...field,
      bindable: parseValuePath(field.path) !== null
    }))
    if (!fields.value.length) error.value = '响应里没有叶子字段，可能为空对象'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    probing.value = false
  }
}

// 换接口后旧的字段清单不再对应，先清空再说。
watch(
  () => props.code,
  () => reset()
)
</script>

<template>
  <div class="api-probe">
    <div class="api-probe__actions">
      <button type="button" :disabled="!canProbe" @click="probe">
        {{ probing ? '试读中…' : '试读并选字段' }}
      </button>
      <span v-if="fields.length">点字段直接填入路径</span>
    </div>
    <label class="api-probe__variables">
      <span v-pre>试读变量（JSON，供 {{name}} 占位符取值）</span>
      <input v-model="variables" :disabled="probing" spellcheck="false" placeholder='{"deviceId":"1"}' />
    </label>
    <div v-if="fields.length" class="api-probe__fields" role="listbox" aria-label="接口返回字段">
      <button
        v-for="field in fields"
        :key="field.path"
        type="button"
        role="option"
        :aria-selected="field.path === currentPath"
        :disabled="!field.bindable"
        :title="field.bindable ? field.preview : '该字段名不能写成路径，请改用取值脚本'"
        @click="emit('pick', field.path)"
      >
        <template v-if="field.path === '$'">
          <code>$</code>
          <em>整个响应体</em>
        </template>
        <code v-else>{{ field.path }}</code>
        <em v-if="field.path !== '$'">{{ field.type }}</em>
        <span>{{ field.preview }}</span>
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <details v-if="raw && !fields.length" class="api-probe__raw">
      <summary>原始响应</summary>
      <pre>{{ raw.slice(0, 4000) }}</pre>
    </details>
  </div>
</template>

<style scoped>
.api-probe {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.api-probe__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #9fb4c7;
}
.api-probe__actions button {
  padding: 4px 10px;
  border: 1px solid #ffffff22;
  border-radius: 4px;
  background: #142334;
  color: #dce8f3;
  font: inherit;
  cursor: pointer;
}
.api-probe__actions button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.api-probe__variables {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: #9fb4c7;
}
.api-probe__variables input {
  padding: 5px 6px;
  border: 1px solid #ffffff22;
  border-radius: 4px;
  background: #142334;
  color: #dce8f3;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}
.api-probe__fields {
  display: flex;
  flex-direction: column;
  max-height: 180px;
  overflow: auto;
  border: 1px solid #ffffff22;
  border-radius: 4px;
}
.api-probe__fields button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 8px;
  padding: 4px 6px;
  border: 0;
  border-bottom: 1px solid #ffffff14;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.api-probe__fields button:hover,
.api-probe__fields button[aria-selected='true'] {
  background: #1d3348;
}
.api-probe__fields button:disabled {
  cursor: default;
  opacity: 0.7;
}
.api-probe__fields code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
.api-probe__fields em {
  color: #7f97ad;
  font-size: 10px;
  font-style: normal;
}
.api-probe__fields span {
  grid-column: 1 / -1;
  overflow: hidden;
  color: #7f97ad;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.api-probe p {
  margin: 0;
  color: #fbbf24;
  font-size: 11px;
}
.api-probe__raw pre {
  max-height: 140px;
  overflow: auto;
  margin: 4px 0 0;
  padding: 6px;
  background: #142334;
  font-size: 10px;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
