<script setup lang="ts">
import { UiDialog, UiButton, UiCheckbox } from '@zjarlin/ui-overlay'
import { computed, nextTick, ref, useId, watch, type Component } from 'vue'
import { UiSelect, UiOption } from '@zjarlin/ui-overlay'
import { buildCurl, parseCurl } from '../curl.mjs'
import type { ApiForm, ApiHeader } from '../composables/use-api-library'
import { apiTestUnavailableReason } from '../composables/use-api-library'
// `ApiFolder` 由 composable 内部从 `../types` 引入、并未再导出；类型只能从真源取。
import type { ApiFolder } from '../types'

// 接口资产编辑器：方法、URL、请求头、请求体与测试变量。
// 保存/测试由 use-api-library 统一处理，对话框只收集字段。
// form 是与 composable 共享的可变引用（不是快照）：这里就地增删请求头，
// 关闭对话框时由 useApiLibrary 复位；本组件不做深拷贝，也不要改成局部副本。
const props = defineProps<{
  form: ApiForm
  methods: string[]
  saving: boolean
  testing: boolean
  testResult: string
  testError: string
  existing: boolean
  /**
   * 调用逻辑的编辑器组件（宿主注入，组态宿主传 Monaco）。
   * 本包不依赖 monaco-editor：不注入时退回纯文本域，能力降级但功能完整。
   * 组件契约：`modelValue` / `update:modelValue` / `language` / `readonly` / `height`。
   */
  logicEditor?: Component
  /** 试运行逻辑的状态与结果；宿主没提供 runLogic 时按钮给出明确提示。 */
  logicRunning?: boolean
  logicResult?: string
  logicError?: string
  /** 可用文件夹列表，用于「分类文件夹」下拉。 */
  folders?: ApiFolder[]
}>()
const emit = defineEmits<{
  save: []
  test: []
  testLogic: []
}>()
// Vue 3.4+ 的 defineModel 自带 modelValue prop 与 update:modelValue 事件。
const visible = defineModel<boolean>({ required: true })
const testUnavailableReason = computed(() => apiTestUnavailableReason(props.form))
// 标识不可改的说明用 aria-describedby 关联，不把它们塞进 <label> 文本里。
const codeHintId = useId()
// 无请求体方法：提示与请求体禁用共用一份判断，改方法列表时不会漏改。
const noBodyMethod = computed(() => ['GET', 'HEAD'].includes(props.form.method))

// 两个页签：请求（方法/URL/头/体）与调用逻辑（TypeScript）。
// 请求是必填项，逻辑是可选的加工层，所以默认停在请求页。
const tab = ref<'request' | 'logic'>('request')
// 每次打开表单都回到请求页：从逻辑页签之外的入口进来时，新表单没有逻辑源码。
// 不能盯 form.id：保存新资产会把 id 从空写成新值，用户正停在逻辑页时编辑器会被切走。
watch(visible, (open) => {
  if (open) {
    tab.value = 'request'
  }
})

// 请求头没有业务主键：按对象引用发一个稳定 key（WeakMap 不碰 ApiHeader，
// 避免 id 被 content() 序列化进资产），删除中间行时后续输入框不会被复用，
// 光标与输入法状态不会跳。id 用平台原生的 crypto.randomUUID，
// 与 iot 的 SchemaInput / useIngestionConfiguration 做法一致，不自造随机串。
const headerKeys = new WeakMap<ApiHeader, string>()
function headerKey(header: ApiHeader): string {
  let key = headerKeys.get(header)
  if (key === undefined) {
    key = crypto.randomUUID()
    headerKeys.set(header, key)
  }
  return key
}

function addHeader() {
  props.form.headers.push({ name: '', value: '' })
}

function removeHeader(index: number) {
  props.form.headers.splice(index, 1)
}

/* ------------------------------ 原始 curl 面板 ------------------------------
 * 与表单是同一份请求的两种写法：表单改 → curl 重算，curl 改 → 点「应用到表单」才回写。
 * 之所以不做「边打字边回写」，是因为半截 curl（比如刚删掉引号）解析必然失败，
 * 边写边覆盖会让表单在作者打字时反复被清空；这里只把是否偏离标出来，回写由人确认。
 * 脱敏开关只影响展示与复制：`***` 不能回填，所以勾选时禁用编辑与回写。
 */
const curlOpen = ref(false)
const curlMask = ref(false)
const curlText = ref('')
const curlError = ref('')
/** 手动改过 curl、还没回写表单：此时表单再变不能把手写内容覆盖掉。 */
const curlEdited = ref(false)

function headerObject(): Record<string, string> {
  return Object.fromEntries(
    props.form.headers
      .filter((header) => header.name.trim())
      .map((header) => [header.name.trim(), header.value])
  )
}

/** 生成当前请求的 curl 文本；地址或方法还不合法时返回 ''，由调用方决定怎么提示。 */
function renderCurl(mask = curlMask.value): string {
  return buildCurl(
    { method: props.form.method, url: props.form.url, headers: headerObject(), body: props.form.body },
    { maskSecrets: mask }
  )
}

function regenerateCurl() {
  curlError.value = ''
  try {
    curlText.value = renderCurl()
    curlEdited.value = false
  } catch (cause) {
    // 新建表单还没填地址时就属于这一档：面板打开着，只是还没有可展示的 curl。
    curlText.value = ''
    curlError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function toggleCurl() {
  curlOpen.value = !curlOpen.value
  if (curlOpen.value) regenerateCurl()
}

function onCurlInput() {
  curlEdited.value = true
  curlError.value = ''
}

/** curl → 表单：只覆盖方法/地址/请求头/请求体，名称、标识、说明与逻辑都不动。 */
async function applyCurl() {
  if (curlMask.value) return
  curlError.value = ''
  try {
    const parsed = parseCurl(curlText.value)
    props.form.method = parsed.method
    props.form.url = parsed.url
    props.form.headers = Object.entries(parsed.headers).map(([name, value]) => ({
      name,
      value: String(value)
    }))
    props.form.body = parsed.body
    curlEdited.value = false
    await nextTick()
    regenerateCurl()
  } catch (cause) {
    curlError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

async function copyCurl() {
  const text = curlText.value || renderCurl()
  try {
    await navigator.clipboard.writeText(text)
    curlError.value = ''
  } catch {
    curlError.value = '浏览器拒绝了剪贴板访问，请手动选中文本复制'
  }
}

// 表单变了就重算展示文本——除非作者正在改 curl 自己（curlEdited）。
// 依赖写成显式字段串而不是深监听：请求头数组就地增删，深监听容易漏或抖。
watch(
  () => [props.form.method, props.form.url, props.form.body, JSON.stringify(headerObject())],
  () => {
    if (!curlOpen.value || curlEdited.value) return
    regenerateCurl()
  }
)
// 脱敏开关要无条件重算：带着未回写的手改内容切到打码，屏幕上就会是一份旧的明文，
// 与「隐藏凭据」的承诺正好相反。切一次就等于把文本重新对齐到当前表单。
watch(curlMask, () => {
  if (!curlOpen.value) return
  curlEdited.value = false
  regenerateCurl()
})
// 关掉或换一条资产时收起面板：下一次打开重新按表单生成。
watch(visible, (open) => {
  if (!open) {
    curlOpen.value = false
    curlEdited.value = false
    curlError.value = ''
  }
})
</script>

<template>
  <UiDialog v-model="visible" :title="existing ? '编辑接口资产' : '新建接口资产'" width="min(860px, 96vw)">
    <div class="api-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'request'"
        :class="{ 'api-tabs--active': tab === 'request' }"
        @click="tab = 'request'"
      >
        请求
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'logic'"
        :class="{ 'api-tabs--active': tab === 'logic' }"
        @click="tab = 'logic'"
      >
        调用逻辑（TypeScript）
        <span v-if="form.logic.trim()" class="api-tabs__dot" aria-label="已配置">●</span>
      </button>
    </div>

    <div v-if="tab === 'request'" class="api-form">
      <label>
        名称
        <input v-model="form.name" :disabled="saving" placeholder="例如：告警回调" />
      </label>
      <label class="api-form__wide">
        分类文件夹
        <UiSelect
          v-model="form.folderId"
          placeholder="未分类"
          :disabled="saving"
        >
          <UiOption label="未分类" value="" />
          <UiOption
            v-for="folder in folders ?? []"
            :key="folder.id"
            :label="folder.name"
            :value="folder.id"
          />
        </UiSelect>
      </label>
      <div class="api-form__field">
        <label>
          标识
          <input
            :value="form.code"
            readonly
            :aria-describedby="codeHintId"
            :aria-label="'标识'"
            :placeholder="existing ? '' : '填写名称后自动转拼音生成'"
          />
        </label>
        <!-- 标识由名称派生、落库只读：手输的值会被服务端拒绝改（动作与变量按它定位）。 -->
        <span :id="codeHintId" class="api-form__hint">
          {{ existing ? '标识创建后不可修改，引用它的配置按标识定位。' : '填写名称后自动转拼音生成，保存后不可修改。' }}
        </span>
      </div>
      <label>
        请求通道
        <select v-model="form.transport" aria-label="请求通道" :disabled="saving">
          <option value="external">外部 HTTP（服务端网关）</option>
          <option value="host">当前宿主（保留登录与租户）</option>
        </select>
      </label>
      <label>
        方法
        <select v-model="form.method" aria-label="方法" :disabled="saving">
          <option v-for="method in methods" :key="method" :value="method">{{ method }}</option>
        </select>
      </label>
      <label class="api-form__wide">
        URL
        <input
          v-model="form.url"
          :disabled="saving"
          placeholder="https://example.com/hook/{{deviceId}}"
        />
      </label>
      <label v-if="form.transport === 'host'">
        请求内容
        <select v-model="form.requestType" aria-label="请求内容" :disabled="saving">
          <option value="json">JSON</option>
          <option value="multipart" :disabled="form.method !== 'POST'">文件表单（POST）</option>
        </select>
      </label>
      <label v-if="form.transport === 'host'">
        响应
        <select v-model="form.responseType" aria-label="响应" :disabled="saving">
          <option value="json">JSON</option>
          <option value="blob" :disabled="form.method !== 'GET'">下载文件（GET）</option>
        </select>
      </label>
      <label class="api-form__wide">
        说明
        <input v-model="form.description" :disabled="saving" placeholder="可选，最多 200 字" />
      </label>

      <div v-if="form.transport !== 'host'" class="api-form__wide api-form__headers">
        <div class="api-form__heading">
          <strong>请求头</strong>
          <button type="button" :disabled="saving" aria-label="添加请求头" @click="addHeader">
            添加
          </button>
        </div>
        <div v-for="(header, index) in form.headers" :key="headerKey(header)" class="api-form__header">
          <input
            v-model="header.name"
            :disabled="saving"
            placeholder="Header"
            aria-label="请求头名称"
          />
          <input
            v-model="header.value"
            :disabled="saving"
            placeholder="Value"
            aria-label="请求头值"
          />
          <button
            type="button"
            :disabled="saving"
            :aria-label="`删除请求头第 ${index + 1} 行`"
            @click="removeHeader(index)"
          >
            删除
          </button>
        </div>
        <p v-if="!form.headers.length" class="api-form__hint">没有自定义请求头；JSON 请求体会自动带 Content-Type。</p>
      </div>

      <template v-if="form.transport === 'host'">
        <label class="api-form__wide">查询参数模板（JSON）
          <textarea v-model="form.params" :disabled="saving" rows="3" placeholder='"{{params}}"' />
        </label>
        <label class="api-form__wide">请求数据模板（JSON）
          <textarea v-model="form.data" aria-label="请求数据模板（JSON）" :disabled="saving" rows="3" placeholder='"{{data}}"' />
          <span v-if="form.requestType === 'multipart' || noBodyMethod" class="api-form__hint">当前请求不允许数据模板；请清空后保存。</span>
        </label>
        <p class="api-form__wide api-form__hint">URL 使用 / 开头的业务路径。完整占位符保留 JSON 类型；认证和租户由当前会话提供，不能自定义请求头。</p>
      </template>
      <label v-else class="api-form__wide">
        请求体
        <textarea
          v-model="form.body"
          aria-label="请求体"
          :disabled="saving || noBodyMethod"
          rows="5"
          placeholder='{"deviceId":"{{deviceId}}","active":true}'
        />
        <span v-pre class="api-form__hint">URL、请求头和请求体里的 {{name}} 会从动作 value 对象取值。</span>
      </label>

      <label class="api-form__wide">
        测试变量（JSON）
        <textarea
          v-model="form.testVariables"
          aria-label="测试变量（JSON）"
          :disabled="testing || logicRunning"
          rows="3"
        />
        <span v-pre class="api-form__hint">「保存并测试」与「试运行逻辑」都用这份变量填充 {{name}} 占位符。</span>
      </label>
      <p v-if="testUnavailableReason" class="api-form__wide api-form__hint">{{ testUnavailableReason }}</p>
      <div v-if="testResult || testError" class="api-form__wide api-form__result">
        <strong>{{ testError ? '测试失败' : '测试响应' }}</strong>
        <pre>{{ testError || testResult }}</pre>
      </div>

      <div v-if="form.transport !== 'host'" class="api-form__wide api-curl">
        <div class="api-form__heading">
          <button
            type="button"
            class="api-curl__toggle"
            :aria-expanded="curlOpen"
            aria-controls="api-curl-text"
            :disabled="saving"
            @click="toggleCurl"
          >
            {{ curlOpen ? '收起原始 curl' : '原始 curl' }}
          </button>
          <template v-if="curlOpen">
            <UiCheckbox v-model="curlMask" :disabled="saving">隐藏凭据</UiCheckbox>
            <button
              type="button"
              class="api-curl__apply"
              :disabled="saving || curlMask"
              @click="applyCurl"
            >
              应用到表单
            </button>
            <button
              type="button"
              class="api-curl__apply"
              :disabled="!curlText && !form.url"
              @click="copyCurl"
            >
              复制
            </button>
          </template>
        </div>
        <template v-if="curlOpen">
          <textarea
            id="api-curl-text"
            v-model="curlText"
            aria-label="原始 curl"
            :readonly="curlMask"
            :disabled="saving"
            rows="8"
            spellcheck="false"
            @input="onCurlInput"
          />
          <p v-if="curlError" class="api-form__hint api-curl__error" role="alert">{{ curlError }}</p>
          <p v-else-if="curlMask" class="api-form__hint">
            已隐藏凭据；带 <code>***</code> 的文本不能回写表单，需要回写请先取消勾选。
          </p>
          <p v-else-if="curlEdited" class="api-form__hint">
            已手工修改，还没应用：点「应用到表单」才会覆盖方法、地址、请求头和请求体。
          </p>
          <p v-else class="api-form__hint">
            与上方表单是同一份请求：表单改动会重算这里，改这里再点「应用到表单」回写。
          </p>
        </template>
      </div>
    </div>

    <div v-else class="api-logic">
      <p class="api-logic__hint">
        接口先按请求页发一次，响应交给这段 TypeScript；返回值（对象）成为变量表，
        图元的取值路径从变量表读（如 <code>total</code>、<code>rows[0].value</code>）。
        返回标量或数组时等价于 <code>{ value: 返回值 }</code>。
      </p>
      <p class="api-logic__hint">
        作用域：<code>input.data</code> 解析后的响应体、<code>input.body</code> 原始文本、
        <code>input.vars</code> 本次占位符变量；画布点击调用时，<code>input.vars.ctx</code> 含当前画面的 state、forms 和 readings 快照，返回 <code>{ state: { 键: 值 } }</code> 更新画面状态；<code>await api(code, vars)</code> 调别的接口（最多 8 次）、
        <code>log(...)</code> 打日志。不能 import / export，也没有 fetch 与 DOM。
      </p>
      <div class="api-logic__editor">
        <component
          :is="logicEditor"
          v-if="logicEditor"
          v-model="form.logic"
          :language="'typescript'"
          :readonly="saving"
          :height="320"
        />
        <textarea
          v-else
          v-model="form.logic"
          aria-label="调用逻辑（TypeScript）"
          :disabled="saving"
          rows="14"
          spellcheck="false"
          placeholder="const rows = input.data?.rows ?? []&#10;return { total: rows.reduce((sum, row) => sum + row.value, 0) }"
        />
      </div>
      <div class="api-logic__actions">
        <UiButton :disabled="saving || logicRunning" @click="emit('testLogic')">
          {{ logicRunning ? '试运行中…' : '试运行逻辑' }}
        </UiButton>
        <span class="api-form__hint">先保存接口再试运行？不用：试运行会按当前标识调用已保存的请求配置。</span>
      </div>
      <div v-if="logicResult || logicError" class="api-form__result">
        <strong>{{ logicError ? '试运行失败' : '逻辑产出变量' }}</strong>
        <pre>{{ logicError || logicResult }}</pre>
      </div>
    </div>

    <template #footer>
      <UiButton @click="visible = false">取消</UiButton>
      <UiButton :disabled="saving || testing || Boolean(testUnavailableReason)" @click="emit('test')">
        {{ testing ? '测试中…' : '保存并测试' }}
      </UiButton>
      <UiButton type="primary" :disabled="saving || testing" @click="emit('save')">
        {{ saving ? '保存中…' : '保存' }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.api-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.api-tabs button {
  padding: 7px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--el-text-color-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.api-tabs button.api-tabs--active {
  border-bottom-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.api-tabs__dot {
  margin-left: 4px;
  font-size: 10px;
}
.api-logic {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.api-logic__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.6;
}
.api-logic__hint code {
  padding: 0 3px;
  border-radius: 3px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}
.api-logic__editor {
  min-height: 200px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  overflow: hidden;
}
.api-logic__editor textarea {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 8px;
  border: 0;
  background: transparent;
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  resize: vertical;
}
.api-logic__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.api-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
}
.api-form label,
.api-form__field,
.api-form__headers {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.api-form label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.api-form input,
.api-form select,
.api-form textarea {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  color: var(--el-text-color-primary);
}
.api-form textarea {
  resize: vertical;
}
.api-form__wide {
  grid-column: 1 / -1;
}
.api-form__heading,
.api-form__header {
  display: flex;
  gap: 6px;
  align-items: center;
}
.api-form__header input:first-child {
  flex: 0 0 30%;
}
.api-form__hint {
  margin: 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.api-form__result pre {
  max-height: 180px;
  overflow: auto;
  margin: 4px 0 0;
  padding: 8px;
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-word;
  background: var(--el-fill-color-light);
}
.api-curl {
  display: grid;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.api-curl .api-form__heading {
  flex-wrap: wrap;
}
.api-curl textarea {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
  overflow: auto;
  resize: vertical;
}
.api-curl__toggle,
.api-curl__apply {
  padding: 3px 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.api-curl__toggle:hover:not(:disabled),
.api-curl__apply:hover:not(:disabled) {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.api-curl__toggle:disabled,
.api-curl__apply:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.api-curl .el-checkbox {
  height: auto;
  font-size: 12px;
}
.api-curl__error {
  color: var(--el-color-danger);
}
</style>
