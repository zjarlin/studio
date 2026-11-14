<script setup lang="ts">
import { computed, useId } from 'vue'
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
}>()
const emit = defineEmits<{
  save: []
  test: []
}>()
// Vue 3.4+ 的 defineModel 自带 modelValue prop 与 update:modelValue 事件。
const visible = defineModel<boolean>({ required: true })
const testUnavailableReason = computed(() => apiTestUnavailableReason(props.form))
// 标识不可改的说明用 aria-describedby 关联，不把它们塞进 <label> 文本里。
const codeHintId = useId()
// 无请求体方法：提示与请求体禁用共用一份判断，改方法列表时不会漏改。
const noBodyMethod = computed(() => ['GET', 'HEAD'].includes(props.form.method))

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
  <ElDialog v-model="visible" :title="existing ? '编辑接口资产' : '新建接口资产'" width="min(760px, 96vw)">
    <div class="api-form">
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
        <textarea v-model="form.testVariables" :disabled="testing" rows="3" />
      </label>
      <p v-if="testUnavailableReason" class="api-form__wide api-form__hint">{{ testUnavailableReason }}</p>
      <div v-if="testResult || testError" class="api-form__wide api-form__result">
        <strong>{{ testError ? '测试失败' : '测试响应' }}</strong>
        <pre>{{ testError || testResult }}</pre>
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
