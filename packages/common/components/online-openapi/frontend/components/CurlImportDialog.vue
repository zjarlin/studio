<script setup lang="ts">
import { UiDialog, UiButton, UiAlert, UiTag } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import { CurlError, curlDraft, parseCurl } from '../curl.mjs'

// 粘贴 curl → 接口草稿。先用本地纯函数解析（离线、确定、零成本），
// 解析不出可读名称时再让用户点「AI 整理」——那一步由宿主注入的 refine 端口完成，
// 包不绑定任何具体 AI 端点。解析结果只回填编辑器，不在本对话框直接落库。
const props = defineProps<{
  modelValue: boolean
  /** 宿主的 AI 整理能力；未注入时「AI 整理」按钮不出现。 */
  refine?: (curl: string) => Promise<unknown>
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  fill: [
    draft: {
      method: string
      url: string
      headers: { name: string; value: string }[]
      body: string
      name: string
      description: string
    }
  ]
}>()

const text = ref('')
const busy = ref(false)
const aiError = ref('')
const localError = ref('')
const draft = ref<ReturnType<typeof curlDraft> | null>(null)

const headerRows = computed(() =>
  draft.value ? Object.entries(draft.value.headers).map(([name, value]) => ({ name, value: String(value) })) : []
)

function parse() {
  localError.value = ''
  aiError.value = ''
  draft.value = null
  if (!text.value.trim()) return
  try {
    draft.value = curlDraft(parseCurl(text.value))
  } catch (cause) {
    // CurlError 的消息本身就是给用户看的中文；其它异常（内部 bug）加前缀，
    // 免得把 `Cannot read properties of undefined` 直接摆到用户面前。
    // `curl.mjs` 没有类型声明，`instanceof CurlError` 收窄不出 message，这里显式取一次。
    const error = cause as { message?: unknown }
    localError.value =
      cause instanceof CurlError
        ? String(error.message ?? '')
        : `解析 curl 失败：${cause instanceof Error ? cause.message : String(cause)}`
  }
}

watch(text, parse, { flush: 'post' })

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) return
    localError.value = ''
    aiError.value = ''
  }
)

/** 结构化输出返回的是严格 JSON；这里只取用得到的字段，其它一律忽略。 */
async function refineWithAi() {
  if (busy.value || !text.value.trim() || !props.refine) return
  busy.value = true
  aiError.value = ''
  try {
    const response = (await props.refine(text.value.trim())) as Record<string, unknown> | undefined
    // 宿主可能统一包一层 { code, data }，与文字生成 3D 的传输约定保持一致。
    const result =
      (response && typeof response === 'object' && 'code' in response && 'data' in response
        ? (response.data as Record<string, unknown> | undefined)
        : response) ?? {}
    const method = String(result.method ?? '').toUpperCase()
    const url = String(result.url ?? '').trim()
    if (!method || !url) throw new Error('AI 没有返回可用的方法或地址')
    const headers = Array.isArray(result.headers)
      ? (result.headers as { name?: unknown; value?: unknown }[]).map((item) => ({
          name: String(item?.name ?? ''),
          value: String(item?.value ?? '')
        })).filter((item) => item.name)
      : headerRows.value
    draft.value = {
      code: String(result.code ?? draft.value?.code ?? 'api_import'),
      name: String(result.name ?? '').trim() || dueFallbackName(method, url),
      method,
      url,
      description: String(result.description ?? '').slice(0, 200),
      headers: Object.fromEntries(headers.map((item) => [item.name, item.value])),
      body: String(result.body ?? '')
    }
    localError.value = ''
  } catch (cause) {
    aiError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

function dueFallbackName(method: string, url: string) {
  try {
    return `${method} ${new URL(url.replace(/\{\{[^}]*\}\}/g, 'x')).pathname}`.slice(0, 80)
  } catch {
    return method
  }
}

function commit() {
  if (!draft.value) return
  emit('fill', {
    method: draft.value.method,
    url: draft.value.url,
    headers: headerRows.value,
    body: draft.value.body,
    name: draft.value.name,
    description: draft.value.description
  })
  emit('update:modelValue', false)
}
</script>

<template>
  <UiDialog
    :model-value="modelValue"
    title="粘贴 curl 新建接口"
    width="min(820px, 96vw)"
    :close-on-click-modal="!busy"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="curl-import">
      <label class="curl-import__wide">
        curl 命令
        <textarea
          v-model="text"
          rows="9"
          :disabled="busy"
          spellcheck="false"
          placeholder="curl -X POST 'https://api.example.com/devices/{{deviceId}}/points' \
  -H 'Content-Type: application/json' \
  -d '{&quot;value&quot;: 1}'"
        />
      </label>
      <p class="curl-import__hint">
        本地先按 curl 参数还原方法与地址；需要可读名称、说明或纠正复制残留时再点「AI 整理」。
        保存仍然走「新建接口」，解析结果只回填表单。
      </p>
      <UiAlert v-if="localError" type="error" :closable="false" :title="localError" />
      <UiAlert v-else-if="aiError" type="warning" :closable="false" :title="'AI 整理失败：' + aiError" />
      <div v-if="draft" class="curl-import__preview">
        <div class="curl-import__row">
          <UiTag size="small" effect="plain">{{ draft.method }}</UiTag>
          <code>{{ draft.url }}</code>
        </div>
        <p v-if="draft.description">{{ draft.description }}</p>
        <div v-if="headerRows.length" class="curl-import__headers">
          <div v-for="header in headerRows" :key="header.name">
            <code>{{ header.name }}: {{ header.value }}</code>
          </div>
        </div>
        <pre v-if="draft.body" class="curl-import__body">{{ draft.body }}</pre>
      </div>
    </div>
    <template #footer>
      <UiButton @click="emit('update:modelValue', false)">取消</UiButton>
      <UiButton v-if="refine" :disabled="busy || !text.trim()" @click="refineWithAi">
        {{ busy ? 'AI 整理中…' : 'AI 整理' }}
      </UiButton>
      <UiButton type="primary" :disabled="busy || !draft" @click="commit">填入表单</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.curl-import {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.curl-import__wide {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.curl-import textarea {
  padding: 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
  resize: vertical;
}
.curl-import__hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.6;
}
.curl-import__preview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-lighter);
  font-size: 12px;
}
.curl-import__preview p {
  margin: 0;
  color: var(--el-text-color-regular);
}
.curl-import__row {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}
.curl-import__row code {
  overflow-wrap: anywhere;
}
.curl-import__headers code {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.curl-import__body {
  max-height: 160px;
  margin: 0;
  overflow: auto;
  padding: 8px;
  background: var(--el-fill-color);
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
