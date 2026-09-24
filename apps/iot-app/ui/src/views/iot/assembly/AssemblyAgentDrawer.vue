<template>
  <el-drawer v-model="visible" title="采集配置助手" size="520px" :destroy-on-close="true">
    <div class="agent-drawer">
      <el-alert
        class="agent-drawer__hint"
        :type="apiKeyConfigured ? 'info' : 'warning'"
        :closable="false"
        show-icon
        :title="apiKeyConfigured
          ? '助手可以读取当前装配并查询遥测；修改配置或下发设备操作需要你确认。'
          : '尚未配置模型，助手无法工作。请先填写模型服务地址与 API Key。'"
      />
      <el-button v-if="!apiKeyConfigured" class="agent-drawer__settings" type="primary" plain @click="openSettings">
        配置模型
      </el-button>
      <div ref="messagesRef" class="agent-drawer__messages">
        <el-empty v-if="!messages.length" description="描述要采集的设备和点位，例如：为这个设备添加一个 Modbus TCP 连接并绑定前三个属性" />
        <div v-for="(message, index) in messages" :key="index" :class="['agent-message', `agent-message--${message.role}`]">
          <div class="agent-message__role">{{ message.role === 'user' ? '我' : '助手' }}</div>
          <div class="agent-message__content">{{ message.content || '…' }}</div>
          <div v-if="message.status" class="agent-message__status">{{ message.status }}</div>
          <div v-if="message.confirmation" class="agent-message__confirmation">
            <span>该操作会修改采集配置或下发真实设备指令，是否允许？</span>
            <el-button size="small" type="primary" @click="resolveConfirmation(message, true)">允许</el-button>
            <el-button size="small" @click="resolveConfirmation(message, false)">拒绝</el-button>
          </div>
        </div>
      </div>
      <el-input
        v-model="input"
        :disabled="running"
        :rows="3"
        placeholder="用自然语言描述采集配置需求"
        resize="none"
        type="textarea"
        @keydown.enter.exact.prevent="send"
      />
      <div class="agent-drawer__actions">
        <el-button :disabled="running" @click="openSettings">模型设置</el-button>
        <el-button :disabled="running" @click="reset">清空对话</el-button>
        <el-button :disabled="!running" @click="cancel">停止</el-button>
        <el-button :disabled="running || !input.trim()" type="primary" @click="send">发送</el-button>
      </div>
    </div>
  </el-drawer>
  <el-dialog v-model="settingsVisible" title="模型设置" width="520px" append-to-body>
    <el-form label-width="100px">
      <el-form-item label="服务地址">
        <el-input v-model="settingsForm.baseUrl" placeholder="https://api.openai.com/v1" />
      </el-form-item>
      <el-form-item label="API Key">
        <el-input v-model="settingsForm.apiKey" :placeholder="apiKeyConfigured ? '已配置，留空则不修改' : '请输入 API Key'" show-password type="password" />
      </el-form-item>
      <el-form-item v-if="apiKeyConfigured && settings?.apiKeyMasked" label="当前 Key">
        <span class="agent-drawer__masked">{{ settings.apiKeyMasked }}</span>
      </el-form-item>
      <el-form-item v-if="modelOptions.length" label="对话模型">
        <el-select v-model="settingsForm.modelCode" filterable class="agent-drawer__model">
          <el-option v-for="m in modelOptions" :key="m.id" :label="m.id" :value="m.id" />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="settingsVisible = false">取消</el-button>
      <el-button :loading="settingsSaving" type="primary" @click="saveSettings">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import {
  streamAgentResponse,
  type AgentFunctionTool,
  type PendingFunctionCall,
  AgentSettingsApi,
  type AgentProviderSettings,
  type AgentModelOption,
  type AgentDefinitionSettings
} from '@/api/system/agent'
import type { WorkspaceOwner } from '@/components/DetailWorkspacePanel/registry'

const props = defineProps<{
  owner: WorkspaceOwner
  section: string
  modelId?: string
  revision?: string
}>()
const emit = defineEmits<{ changed: [] }>()

const visible = ref(false)
const input = ref('')
const running = ref(false)
const messagesRef = ref<HTMLElement>()
interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  status?: string
  confirmation?: PendingFunctionCall
}
const messages = ref<ChatMessage[]>([])
let controller: AbortController | undefined
let lastResponseId: string | undefined

const settingsVisible = ref(false)
const settingsSaving = ref(false)
const settings = ref<AgentProviderSettings>()
const modelOptions = ref<AgentModelOption[]>([])
const definition = ref<AgentDefinitionSettings>()
const settingsForm = reactive({ baseUrl: '', apiKey: '', modelCode: '' })
const apiKeyConfigured = computed(() => settings.value?.apiKeyConfigured === true)
// 对话模型跟随智能体定义，避免端点切换后仍用旧模型名。
const activeModel = computed(() => definition.value?.modelCode || settingsForm.modelCode || DEFAULT_MODEL)

async function loadSettings() {
  try {
    settings.value = await AgentSettingsApi.get()
    settingsForm.baseUrl = settings.value.baseUrl || ''
  } catch {
    // 未配置时后端返回业务错误，保持空表单即可。
  }
}

async function openSettings() {
  settingsVisible.value = true
  settingsForm.apiKey = ''
  await loadSettings()
  if (apiKeyConfigured.value) {
    try {
      modelOptions.value = await AgentSettingsApi.models()
    } catch {
      modelOptions.value = []
    }
    try {
      definition.value = await AgentSettingsApi.definition(FORM_FILL_AGENT_CODE)
      settingsForm.modelCode = definition.value.modelCode
    } catch {
      definition.value = undefined
    }
  }
}

async function saveSettings() {
  if (!settingsForm.baseUrl.trim()) {
    ElMessage.warning('请填写模型服务地址')
    return
  }
  if (!apiKeyConfigured.value && !settingsForm.apiKey.trim()) {
    ElMessage.warning('首次配置必须填写 API Key')
    return
  }
  settingsSaving.value = true
  try {
    settings.value = await AgentSettingsApi.update({
      baseUrl: settingsForm.baseUrl.trim(),
      apiKey: settingsForm.apiKey.trim() || undefined
    })
    // 端点换了以后原模型名可能不被新供应商支持，这里同步回填智能体定义。
    if (definition.value && settingsForm.modelCode && settingsForm.modelCode !== definition.value.modelCode) {
      await AgentSettingsApi.updateDefinition(FORM_FILL_AGENT_CODE, {
        modelCode: settingsForm.modelCode,
        instructions: definition.value.instructions,
        structuredOutput: definition.value.structuredOutput
      })
    }
    settingsForm.apiKey = ''
    ElMessage.success('模型配置已保存')
    settingsVisible.value = false
  } finally {
    settingsSaving.value = false
  }
}

function open() {
  visible.value = true
  void loadSettings()
}

function reset() {
  cancel()
  messages.value = []
}

function cancel() {
  controller?.abort()
  controller = undefined
  running.value = false
}

async function scrollToBottom() {
  await nextTick()
  const element = messagesRef.value
  if (element) element.scrollTop = element.scrollHeight
}

async function send() {
  const text = input.value.trim()
  if (!text || running.value) return
  messages.value.push({ role: 'user', content: text })
  await runTurn(text, text)
}

async function runTurn(payloadInput: string | Record<string, any>[], displayText: string) {
  const reply: ChatMessage = { role: 'assistant', content: '', status: '正在处理…' }
  messages.value.push(reply)
  running.value = true
  await scrollToBottom()

  controller = new AbortController()
  const target = messages.value[messages.value.length - 1]
  try {
    await streamAgentResponse(
      {
        model: props.modelId || activeModel.value,
        input: payloadInput,
        instructions: buildInstructions(props.owner, props.section, props.revision),
        tools: ASSEMBLY_TOOLS,
        maxToolCalls: 8,
        previousResponseId: lastResponseId
      },
      {
        onDelta: (delta) => {
          target.content += delta
          target.status = ''
          void scrollToBottom()
        },
        onRun: (label, state) => {
          if (label) target.status = label
          if (state === 'completed') target.status = ''
        },
        onToolCall: (name) => {
          target.status = `正在执行 ${name}`
          emit('changed')
        },
        onFunctionCall: (call, responseId) => {
          lastResponseId = responseId
          target.status = ''
          target.confirmation = call
          running.value = false
          controller = undefined
        },
        onDone: (responseId) => {
          target.status = ''
          lastResponseId = responseId
          running.value = false
          controller = undefined
        },
        onError: (message) => {
          target.status = message
          running.value = false
          controller = undefined
        }
      },
      controller.signal
    )
  } catch (error) {
    if (!controller?.signal.aborted) {
      ElMessage.error(error instanceof Error ? error.message : '智能体调用失败')
    }
    target.status = ''
    running.value = false
    controller = undefined
  }
}

async function resolveConfirmation(message: ChatMessage, approved: boolean) {
  const call = message.confirmation
  if (!call) return
  message.confirmation = undefined
  message.status = approved ? '已允许，正在执行…' : '已拒绝'
  const output = approved ? '{"approved":true}' : '{"approved":false}'
  const continuation = [
    {
      type: 'function_call',
      call_id: call.callId,
      name: call.name,
      arguments: call.arguments
    },
    {
      type: 'function_call_output',
      call_id: call.callId,
      output
    }
  ]
  await runTurn(continuation, approved ? '允许' : '拒绝')
}

defineExpose({ open })

const DEFAULT_MODEL = 'gpt-5.4-mini'
const FORM_FILL_AGENT_CODE = 'pageFormFill'

function buildInstructions(owner: WorkspaceOwner, section: string, revision?: string): string {
  const kind = owner.modelCode === 'iotProduct' ? 'PRODUCT' : 'DEVICE'
  return [
    '你是物联网采集配置助手，帮助用户完成设备或产品采集装配的配置。',
    `当前正在编辑的是 ${kind}，原始 ID 为 ${owner.id}，当前页签是 ${section}。`,
    revision ? `已知配置 revision 为 ${revision}，修改配置时必须使用它。` : '',
    '读取现状：iot_get_assembly 读完整装配，iot_list_drivers 看已安装协议与连接/地址示例，iot_list_models 看可用物模型。',
    '核对运行状态：iot_get_connection_status 看连接质量，iot_query_latest_values 看最新值，iot_query_history 看历史，iot_read_device 从现场读一次。',
    '配置连接与点位：先 iot_list_drivers 确认协议与驱动，再用 iot_save_assembly 写回完整配置；只改点位地址时用 iot_bind_points 更安全。',
    '发布物模型：用 iot_publish_model 提交完整 WoT TM JSON。',
    '下发设备操作：用 iot_execute_device_operation，operation 取 WRITE 或 INVOKE；需先确认设备已启用。',
    '写操作（保存配置、绑点、发操作、发模型）会请求用户确认，请先说明将要改动什么再调用。',
    '不要臆造协议地址或点位；缺少信息时向用户确认。',
    '回答使用简体中文，简洁说明你做了什么以及还缺什么。'
  ]
    .filter(Boolean)
    .join('\n')
}

const ASSEMBLY_TOOLS: AgentFunctionTool[] = [
  {
    type: 'function',
    name: 'iot_get_assembly',
    description: '读取产品（PRODUCT）或设备（DEVICE）的完整采集装配配置。',
    strict: true,
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] }, id: { type: 'string' } },
      required: ['kind', 'id'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_get_connection_status',
    description: '查询设备或产品各采集连接的最新状态。',
    strict: true,
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] }, id: { type: 'string' } },
      required: ['kind', 'id'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_query_latest_values',
    description: '读取设备或产品各属性当前最新采集值。',
    strict: true,
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] }, id: { type: 'string' } },
      required: ['kind', 'id'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_query_history',
    description: '按时间范围查询采集历史。',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] },
        id: { type: 'string' },
        from: { type: ['string', 'null'], description: 'ISO-8601 开始时间' },
        to: { type: ['string', 'null'], description: 'ISO-8601 结束时间' },
        propertyId: { type: ['string', 'null'] },
        limit: { type: ['integer', 'null'] }
      },
      required: ['kind', 'id', 'from', 'to', 'propertyId', 'limit'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_read_device',
    description: '从现场设备读取一次当前点位值，不修改设备。',
    strict: true,
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] }, id: { type: 'string' } },
      required: ['kind', 'id'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_save_assembly',
    description: '按乐观锁 revision 保存采集装配配置，返回保存后的完整装配。',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] },
        id: { type: 'string' },
        expectedRevision: { type: 'string' },
        configuration: { type: 'string', description: '完整装配配置的 JSON 字符串' }
      },
      required: ['kind', 'id', 'expectedRevision', 'configuration'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_execute_device_operation',
    description: '对已启用设备下发一次真实操作：WRITE 或 INVOKE。',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] },
        id: { type: 'string' },
        requestKey: { type: 'string' },
        expectedRevision: { type: 'string' },
        operation: { type: 'string', enum: ['WRITE', 'INVOKE'] },
        key: { type: 'string' },
        value: { type: ['string', 'null'] }
      },
      required: ['kind', 'id', 'requestKey', 'expectedRevision', 'operation', 'key', 'value'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_list_models',
    description: '列出当前可用的物模型及其版本。',
    strict: true,
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false }
  },
  {
    type: 'function',
    name: 'iot_publish_model',
    description: '发布一个物模型（WoT TM）新版本。',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: '模型标识' },
        document: { type: 'string', description: '完整的 W3C WoT 物模型 JSON 字符串' }
      },
      required: ['key', 'document'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_bind_points',
    description: '按 revision 批量绑定点位地址，只修改列出的属性。',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['PRODUCT', 'DEVICE'] },
        id: { type: 'string' },
        expectedRevision: { type: 'string' },
        points: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string' },
              connectionId: { type: 'string' },
              readAddress: { type: ['string', 'null'] },
              writeAddress: { type: ['string', 'null'] },
              scale: { type: ['number', 'null'] },
              offset: { type: ['number', 'null'] },
              quadratic: { type: ['number', 'null'] }
            },
            required: ['key', 'connectionId', 'readAddress', 'writeAddress', 'scale', 'offset', 'quadratic'],
            additionalProperties: false
          }
        }
      },
      required: ['kind', 'id', 'expectedRevision', 'points'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'iot_list_drivers',
    description: '列出当前安装的采集协议与驱动目录。',
    strict: true,
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false }
  }
]
</script>

<style scoped lang="scss">
.agent-drawer {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  gap: 12px;
  height: 100%;

  &__settings {
    justify-self: start;
  }

  &__masked {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    word-break: break-all;
  }

  &__model {
    width: 100%;
  }

  &__messages {
    overflow-y: auto;
    padding-right: 4px;
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
}

.agent-message {
  margin-bottom: 12px;

  &__role {
    margin-bottom: 4px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }

  &__content {
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--el-fill-color-light);
    white-space: pre-wrap;
    word-break: break-word;
  }

  &__status {
    margin-top: 4px;
    color: var(--el-color-primary);
    font-size: 12px;
  }

  &__confirmation {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    padding: 8px 10px;
    border: 1px solid var(--el-color-warning-light-5);
    border-radius: 6px;
    background: var(--el-color-warning-light-9);
    font-size: 12px;
  }

  &--user &__content {
    background: var(--el-color-primary-light-9);
  }
}
</style>
