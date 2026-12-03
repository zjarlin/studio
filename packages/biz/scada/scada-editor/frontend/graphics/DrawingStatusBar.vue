<script setup lang="ts">
import { ElButton } from 'element-plus';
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
      <ElButton
        link
        class="status-link"
        :disabled="!editing"
        @click="emit('startup')"
      >
        {{ t("startupView") }}：{{ startupViewName || t("noStartupView") }}
      </ElButton>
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
/* 状态栏里的入口是 el-button（link 形态）：这里只压字号与左右留白，
 * 边框、背景、悬停色与焦点环交给组件库（否则又会被「类 + 类型」选择器盖回原生按钮）。 */
.drawing-status .status-link {
  height: auto;
  min-height: 0;
  padding: 0 2px;
  font-size: 10px;
}
</style>
