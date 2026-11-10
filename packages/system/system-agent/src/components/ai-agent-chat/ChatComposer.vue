<template>
  <footer class="ai-agent-composer">
    <ChatComposerQueue
      :prompt-queue="promptQueue"
      :attachments="attachments"
      @remove-queued="emit('removeQueued', $event)"
      @remove-attachment="emit('removeAttachment', $event)"
      @retry-attachment="emit('retryAttachment', $event)"
    />

    <div class="ai-agent-composer__card">
      <el-input
        :model-value="prompt"
        type="textarea"
        :autosize="{ minRows: 2, maxRows: 6 }"
        resize="none"
        placeholder="输入问题，Enter 发送，Shift + Enter 换行"
        class="ai-agent-composer__input"
        @update:model-value="(value: string) => emit('update:prompt', value)"
        @keydown.enter.exact.prevent="emit('send')"
      />

      <div class="ai-agent-composer__toolbar">
        <div class="ai-agent-composer__toolbar-left">
          <input
            ref="fileInputRef"
            type="file"
            multiple
            :accept="attachmentAccept"
            class="ai-agent-composer__file-input"
            @change="handleFiles"
          />
          <el-tooltip content="添加附件" placement="top">
            <el-button link size="small" @click="fileInputRef?.click()">附件</el-button>
          </el-tooltip>
          <el-input
            v-if="modelEditable"
            :model-value="selectedModel"
            size="small"
            placeholder="模型，例如 gpt-5"
            class="ai-agent-composer__model"
            @update:model-value="(value: string) => emit('selectModel', value)"
          />
          <el-select
            v-else
            :model-value="selectedModel"
            :loading="modelLoading"
            clearable
            size="small"
            placeholder="默认模型"
            class="ai-agent-composer__model"
            @update:model-value="(value: string) => emit('selectModel', value)"
          >
            <el-option
              v-for="model in modelOptions"
              :key="model.name"
              :label="model.name"
              :value="model.name"
            />
          </el-select>
          <el-select
            :model-value="selectedThinkingIntensity"
            size="small"
            class="ai-agent-composer__thinking"
            title="思考强度"
            @update:model-value="(value: string) => emit('update:thinkingIntensity', value)"
          >
            <el-option
              v-for="option in thinkingIntensityOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
          <el-button
            v-if="showKnowledge"
            size="small"
            :type="knowledgeMode ? 'primary' : 'default'"
            :plain="knowledgeMode"
            :aria-pressed="knowledgeMode"
            @click="emit('toggleKnowledge')"
          >
            知识库
          </el-button>
        </div>
        <div class="ai-agent-composer__toolbar-right">
          <span v-if="configHint" class="ai-agent-composer__hint">{{ configHint }}</span>
          <span v-if="queueStatusText" class="ai-agent-composer__queue-state">{{ queueStatusText }}</span>
          <span v-if="contextWindowLabel" class="ai-agent-composer__context" :title="contextWindowTitle">
            {{ contextWindowLabel }}
          </span>
          <el-button
            v-if="streaming"
            size="small"
            type="danger"
            plain
            aria-label="停止生成"
            @click="emit('stop')"
          >
            停止
          </el-button>
          <el-button
            v-else
            size="small"
            type="primary"
            :disabled="!canSend"
            aria-label="发送"
            @click="emit('send')"
          >
            发送
          </el-button>
        </div>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import ChatComposerQueue from './ChatComposerQueue.vue'
import type { ChatAttachment, ModelOption, QueuedPrompt, ThinkingOption } from './types'

defineProps<{
  prompt: string
  attachments: ChatAttachment[]
  promptQueue: QueuedPrompt[]
  streaming: boolean
  canSend: boolean
  selectedModel: string
  modelOptions: ModelOption[]
  modelLoading: boolean
  thinkingIntensityOptions: ThinkingOption[]
  selectedThinkingIntensity: string
  knowledgeMode: boolean
  attachmentAccept: string
  queueStatusText: string
  contextWindowLabel: string
  contextWindowTitle: string
  showKnowledge: boolean
  modelEditable: boolean
  configHint: string
}>()
const emit = defineEmits<{
  'update:prompt': [value: string]
  'update:thinkingIntensity': [value: string]
  send: []
  stop: []
  addFiles: [files: FileList | File[]]
  removeAttachment: [localId?: string]
  retryAttachment: [localId?: string]
  removeQueued: [runId: string]
  selectModel: [value: string]
  toggleKnowledge: []
}>()

const fileInputRef = ref<HTMLInputElement>()

const handleFiles = (event: Event): void => {
  const target = event.target as HTMLInputElement
  if (target.files?.length) emit('addFiles', target.files)
  target.value = ''
}
</script>

<style scoped>
.ai-agent-composer {
  flex: none;
  border-top: 1px solid var(--ai-agent-border);
  background: var(--ai-agent-panel);
  padding: 10px 16px 14px;
}
.ai-agent-composer__input :deep(.el-textarea__inner) {
  border: 0;
  box-shadow: none;
  padding: 2px 2px 6px;
  font-size: 13px;
  line-height: 1.6;
  background: transparent;
}
.ai-agent-composer__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 4px;
}
.ai-agent-composer__toolbar-left,
.ai-agent-composer__toolbar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.ai-agent-composer__file-input {
  display: none;
}
.ai-agent-composer__model {
  width: 150px;
}
.ai-agent-composer__thinking {
  width: 92px;
}
.ai-agent-composer__queue-state,
.ai-agent-composer__context {
  font-size: 11px;
  color: var(--ai-agent-muted);
}
.ai-agent-composer__hint {
  font-size: 11px;
  color: #b26a00;
}
@media (max-width: 720px) {
  .ai-agent-composer__model {
    width: 120px;
  }
  .ai-agent-composer__context {
    display: none;
  }
}
</style>
