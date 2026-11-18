<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { graphicsMessages } from "./messages";

defineProps<{
  objectCount: number;
  connectionCount: number;
  connected: boolean;
  editing: boolean;
  startupViewName: string;
}>();

const emit = defineEmits<{
  startup: [];
}>();

const { t } = useI18n({ useScope: "local", messages: graphicsMessages });
</script>

<template>
  <footer class="drawing-status" :aria-label="t('status')">
    <div class="status-group status-left">
      <span class="status-item">
        {{ objectCount }} {{ t("objects") }} / {{ connectionCount }}
        {{ t("connections") }}
      </span>
    </div>
    <div class="status-group status-center">
      <span class="status-item" :class="{ online: connected }">
        {{ connected ? t("connected") : t("disconnected") }}
      </span>
      <span class="status-separator" aria-hidden="true">·</span>
      <button
        type="button"
        class="status-link"
        :disabled="!editing"
        @click="emit('startup')"
      >
        {{ t("startupView") }}：{{ startupViewName || t("noStartupView") }}
      </button>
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
</style>
