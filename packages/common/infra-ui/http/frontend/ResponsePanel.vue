<script setup lang="ts">
import { UiTag } from '@zjarlin/ui-overlay'
import type { RequestResult } from "./model.mjs";

defineProps<{ result: RequestResult; t: (key: string) => string }>();
</script>

<template>
  <section class="page-card response-panel" aria-live="polite">
    <header class="response-panel__head">
      <h2>{{ t("axiosConfig.result.title") }}</h2>
      <span v-if="result.durationMs !== null" class="response-panel__duration">
        {{ result.durationMs }} ms
      </span>
      <UiTag
        v-if="result.status"
        :type="result.error ? 'danger' : 'success'"
        size="small"
      >
        {{ result.status }}
      </UiTag>
    </header>
    <pre
      v-if="result.error"
      class="response-panel__body response-panel__body--error"
      >{{ result.error }}</pre
    >
    <pre v-else-if="result.body" class="response-panel__body">{{
      result.body
    }}</pre>
    <p v-else class="response-panel__empty">
      {{ t("axiosConfig.result.empty") }}
    </p>
  </section>
</template>

<style scoped>
.response-panel {
  margin-top: 16px;
}

.response-panel__head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.response-panel__head h2 {
  font-size: 15px;
  font-weight: 600;
}

.response-panel__duration {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.response-panel__body {
  max-height: 360px;
  overflow: auto;
  margin: 0;
  padding: 12px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}

.response-panel__body--error {
  color: var(--el-color-danger);
}

.response-panel__empty {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
