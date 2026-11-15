<script setup lang="ts">
import { computed, ref, useId, watch, type Component } from 'vue'
import type { ApiForm, ApiHeader } from '../composables/use-api-library'
import { apiTestUnavailableReason } from '../composables/use-api-library'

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
</script>

<template>
  <ElDialog v-model="visible" :title="existing ? '编辑接口资产' : '新建接口资产'" width="min(860px, 96vw)">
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
      <div class="api-form__field">
        <label>
          标识
          <input
            v-model="form.code"
            :disabled="saving || existing"
            :aria-describedby="existing ? codeHintId : undefined"
            placeholder="api_alarm_hook"
          />
        </label>
        <span v-if="existing" :id="codeHintId" class="api-form__hint">标识创建后不可修改，引用它的配置按标识定位。</span>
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
          <button type="button" :disabled="saving" @click="addHeader">添加</button>
        </div>
        <div v-for="(header, index) in form.headers" :key="headerKey(header)" class="api-form__header">
          <input v-model="header.name" :disabled="saving" placeholder="Header" />
          <input v-model="header.value" :disabled="saving" placeholder="Value" />
          <button type="button" :disabled="saving" @click="removeHeader(index)">删除</button>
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
    </div>

    <div v-else class="api-logic">
      <p class="api-logic__hint">
        接口先按请求页发一次，响应交给这段 TypeScript；返回值（对象）成为变量表，
        图元的取值路径从变量表读（如 <code>total</code>、<code>rows[0].value</code>）。
        返回标量或数组时等价于 <code>{ value: 返回值 }</code>。
      </p>
      <p class="api-logic__hint">
        作用域：<code>input.data</code> 解析后的响应体、<code>input.body</code> 原始文本、
        <code>input.vars</code> 本次占位符变量；<code>await api(code, vars)</code> 调别的接口（最多 8 次）、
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
        <ElButton :disabled="saving || logicRunning" @click="emit('testLogic')">
          {{ logicRunning ? '试运行中…' : '试运行逻辑' }}
        </ElButton>
        <span class="api-form__hint">先保存接口再试运行？不用：试运行会按当前标识调用已保存的请求配置。</span>
      </div>
      <div v-if="logicResult || logicError" class="api-form__result">
        <strong>{{ logicError ? '试运行失败' : '逻辑产出变量' }}</strong>
        <pre>{{ logicError || logicResult }}</pre>
      </div>
    </div>

    <template #footer>
      <ElButton @click="visible = false">取消</ElButton>
      <ElButton :disabled="saving || testing || Boolean(testUnavailableReason)" @click="emit('test')">
        {{ testing ? '测试中…' : '保存并测试' }}
      </ElButton>
      <ElButton type="primary" :disabled="saving || testing" @click="emit('save')">
        {{ saving ? '保存中…' : '保存' }}
      </ElButton>
    </template>
  </ElDialog>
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
</style>
