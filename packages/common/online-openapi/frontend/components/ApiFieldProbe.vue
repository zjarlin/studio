<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { API_ROOT_PATH, flattenPaths, parseValuePath } from '../api-value.mjs'
import type { ApiInvocation } from '../types'

// 接口试读：把一次真实响应的字段摊平成可点选的路径清单。
// 试读与运行态走宿主注入的同一个调用端口，所以这里看到的字段就是运行时会拿到的结构；
// 请求头、凭据、白名单与超时全在宿主的服务端。
// 只负责「试读 + 选字段」这一件事，绑定本身仍由调用方维护。
const props = defineProps<{
  code: string
  /** 已选路径，用于高亮命中的那一行。 */
  currentPath?: string
  invoke: (input: { code: string; variables: Record<string, unknown> }) => Promise<ApiInvocation | undefined>
}>()
const emit = defineEmits<{ pick: [path: string] }>()

/** 一条可点选路径；`scope` 标记它取的是整包还是某一行的字段。 */
interface ProbeField {
  path: string
  type: string
  preview: string
  bindable: boolean
  scope: 'root' | 'row'
}

const probing = ref(false)
const error = ref('')
// bindable：路径能否写进绑定。键里带空格/连字符时点号语法表达不了，只能禁用并提示改脚本。
const fields = ref<ProbeField[]>([])
const raw = ref('')
// 带 {{name}} 的接口需要示例变量才能试读；空对象等价于「不传变量」。
const variables = ref('{}')

const canProbe = computed(() => Boolean(props.code) && !probing.value)
const rowFields = computed(() => fields.value.filter((field) => field.scope === 'row'))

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

/** 绑定只能写点号/下标语法，所以每个候选项都要过 parseValuePath 才算可点。 */
function bindable(path: string): boolean {
  return path.length <= 200 && parseValuePath(path) !== null
}

/**
 * 响应 → 可点选路径。
 *
 * 根是对象的接口与 flattenPaths 完全一致：`data.trend[0].value` 一条条列出来。
 * 根是数组的接口（列表类接口 `/users`）不能照搬：flattenPaths 只摊平第一行，
 * 列出的 `[0].id` 外表像「第一条」，实际是「每一行都有的字段」，
 * 而运行态把整包数组交给图表图元时读的又是整个数组——语义对不上。
 * 所以数组根分两层：整包（`$`、`[0]`）在上，行模板（`[0]` + `name`）在下，
 * 点行模板拼成 `[0].name`；要遍历就写取值脚本，本组件不假装能表达聚合。
 */
function probeFields(parsed: unknown): { list: ProbeField[]; hint: string } {
  if (Array.isArray(parsed)) {
    const list: ProbeField[] = [
      { path: API_ROOT_PATH, type: 'array', preview: `整个响应体（${parsed.length} 项）`, bindable: true, scope: 'root' },
      { path: '[0]', type: 'object', preview: '第一行整包', bindable: bindable('[0]'), scope: 'root' }
    ]
    if (parsed.length === 0) {
      return { list, hint: '接口返回空数组，没有可点选的行字段；可绑 `$` 交给图表图元' }
    }
    // 行模板只取第一行：接口正常返回同构数组，逐行摊平会把条目上限全花在重复字段上。
    const seen = new Set<string>()
    for (const field of flattenPaths(parsed[0])) {
      // 行的根路径是 `$`（整行本身），拼成整包路径就是 `[0]`，上面已经列过。
      if (field.path === API_ROOT_PATH) continue
      const path = `[0]${field.path.startsWith('[') ? field.path : `.${field.path}`}`
      if (seen.has(path)) continue
      seen.add(path)
      list.push({ ...field, path, bindable: bindable(path), scope: 'row' })
    }
    return { list, hint: '' }
  }
  const list = flattenPaths(parsed).map((field) => ({ ...field, bindable: bindable(field.path), scope: 'root' as const }))
  return { list, hint: '' }
}

async function probe() {
  if (!canProbe.value) return
  reset()
  probing.value = true
  try {
    const value = parseVariables()
    const result = await props.invoke({ code: props.code, variables: value ?? {} })
    const text = result?.body ?? ''
    raw.value = text
    let parsed: unknown
    try {
      parsed = text ? JSON.parse(text) : undefined
    } catch {
      error.value = '响应不是 JSON，无法按字段取值；可直接写取值脚本处理文本'
      return
    }
    // 根是裸标量时 flattenPaths 给 `$`，它本身是合法路径，`$` 表示整个响应体。
    const probed = probeFields(parsed)
    fields.value = probed.list
    if (probed.hint) error.value = probed.hint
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
    <p v-if="rowFields.length" class="api-probe__rowhint">
      根是数组：下列行字段取自第一行，绑定路径是 <code>[0]</code> + 字段；遍历/求和请改用取值脚本
    </p>
    <div v-if="fields.length" class="api-probe__fields" role="listbox" aria-label="接口返回字段">
      <button
        v-for="field in fields"
        :key="field.path"
        type="button"
        role="option"
        :aria-selected="field.path === currentPath"
        :disabled="!field.bindable"
        :title="field.bindable ? field.preview : '该字段名不能写成路径，请改用取值脚本'"
        :data-scope="field.scope"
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
.api-probe__rowhint {
  color: #9fb4c7 !important;
  line-height: 1.5;
}
.api-probe__rowhint code {
  font-size: 10px;
  color: #dce8f3;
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
