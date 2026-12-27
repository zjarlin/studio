<script setup lang="ts">
import { UiTag } from '@zjarlin/ui-overlay'
import type { RequestResult } from "./model.mjs";

defineProps<{ result: RequestResult; t: (key: string) => string }>();
</script>

<template>
  <section class="page-card response-panel mt-16px" aria-live="polite">
    <header class="response-panel__head flex items-center gap-12px mb-12px [&_h2]:text-15px [&_h2]:font-semibold">
      <h2>{{ t("axiosConfig.result.title") }}</h2>
      <span v-if="result.durationMs !== null" class="response-panel__duration text-[var(--el-text-color-secondary)] text-12px">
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
      class="response-panel__body max-h-360px overflow-auto m-0 p-12px rounded-6px bg-[var(--el-fill-color-light)] text-12px leading-[1.6] whitespace-pre-wrap break-all text-[var(--el-color-danger)]"
      >{{ result.error }}</pre
    >
    <pre v-else-if="result.body" class="response-panel__body max-h-360px overflow-auto m-0 p-12px rounded-6px bg-[var(--el-fill-color-light)] text-12px leading-[1.6] whitespace-pre-wrap break-all">{{
      result.body
    }}</pre>
    <p v-else class="response-panel__empty text-[var(--el-text-color-secondary)] text-13px">
      {{ t("axiosConfig.result.empty") }}
    </p>
  </section>
</template>
