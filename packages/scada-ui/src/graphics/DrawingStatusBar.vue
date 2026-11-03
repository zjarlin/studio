<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

const props = defineProps<{
  processCount: number
  objectCount: number
  connectionCount: number
  connected: boolean
  editing: boolean
  startupViewName: string
  managed: boolean
  dirty: boolean
  saving: boolean
}>()

const emit = defineEmits<{
  startup: []
  fit: []
  save: []
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function saveFromStatus() {
  if (!props.editing || props.saving || !props.dirty) {
    return
  }
  emit('save')
}
</script>

<template>
  <footer class="drawing-status" :aria-label="t('status')">
    <div class="status-group status-left">
      <span class="status-item">{{ t('processInstruments', { count: processCount }) }}</span>
      <span class="status-separator" aria-hidden="true">·</span>
      <span class="status-item">
        {{ objectCount }} {{ t('objects') }} / {{ connectionCount }} {{ t('connections') }}
      </span>
    </div>
    <div class="status-group status-center">
      <span class="status-item" :class="{ online: connected }">
        {{ connected ? t('connected') : t('disconnected') }}
      </span>
      <span class="status-separator" aria-hidden="true">·</span>
      <button type="button" class="status-link" :disabled="!editing" @click="emit('startup')">
        {{ t('startupView') }}：{{ startupViewName || t('noStartupView') }}
      </button>
    </div>
    <div class="status-group status-right">
      <button type="button" class="status-link" @click="emit('fit')">
        {{ t('fit') }}
      </button>
      <template v-if="managed">
        <span class="status-divider" aria-hidden="true" />
        <button
          type="button"
          class="status-save"
          :class="{ changed: dirty }"
          :disabled="!editing || saving || !dirty"
          :aria-label="t('saveProject')"
          @click="saveFromStatus"
        >
          {{ t('saveStatus') }}
        </button>
      </template>
    </div>
  </footer>
</template>

<style scoped>
.drawing-status,
.drawing-status * {
  box-sizing: border-box;
}
.drawing-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 30px;
  padding: 4px 10px;
  color: var(--scada-text-dim);
  background: var(--scada-bg-status);
  font-size: 10px;
  border-top: 1px solid var(--edge);
}
.status-group {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.status-left {
  flex: 1 1 auto;
}
.status-center {
  flex: 0 1 auto;
  justify-content: center;
}
.status-right {
  flex: 0 0 auto;
}
.status-item,
.status-link {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.status-separator {
  flex: 0 0 auto;
  color: var(--scada-text-faint);
}
.status-divider {
  flex: 0 0 auto;
  width: 1px;
  height: 12px;
  background: var(--scada-edge);
}
.status-item.online {
  color: var(--scada-ok);
}
.drawing-status button {
  border: 0;
  background: transparent;
  padding: 0 2px;
  font: inherit;
  font-size: 10px;
  color: inherit;
  cursor: pointer;
}
.drawing-status button:hover:not(:disabled) {
  background: transparent;
  color: var(--scada-text-accent);
}
.drawing-status button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.status-save.changed {
  color: var(--scada-warn-soft);
  font-weight: 600;
}
.status-save:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
