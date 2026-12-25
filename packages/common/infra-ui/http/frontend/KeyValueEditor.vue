<script setup lang="ts">
import { UiButton, UiInput } from '@zjarlin/ui-overlay'
import type { KeyValueRow } from "./model.mjs";

const props = withDefaults(
  defineProps<{
    modelValue: KeyValueRow[];
    t: (key: string) => string;
    title: string;
    addText: string;
    emptyText: string;
    keyPlaceholder?: string;
    valuePlaceholder?: string;
    disabled?: boolean;
  }>(),
  { keyPlaceholder: "", valuePlaceholder: "", disabled: false },
);

const emit = defineEmits<{ "update:modelValue": [value: KeyValueRow[]] }>();

function addRow() {
  emit("update:modelValue", [...props.modelValue, { key: "", value: "" }]);
}

function removeRow(index: number) {
  emit(
    "update:modelValue",
    props.modelValue.filter((_, position) => position !== index),
  );
}

function patchRow(index: number, field: keyof KeyValueRow, value: unknown) {
  emit(
    "update:modelValue",
    props.modelValue.map((row, position) =>
      position === index ? { ...row, [field]: String(value) } : row,
    ),
  );
}
</script>

<template>
  <div class="key-value-editor">
    <div class="key-value-editor__head">
      <span class="key-value-editor__title">{{ title }}</span>
      <UiButton size="small" :disabled="disabled" @click="addRow">{{
        addText
      }}</UiButton>
    </div>
    <div
      v-for="(row, index) in modelValue"
      :key="index"
      class="key-value-editor__row"
    >
      <UiInput
        :model-value="row.key"
        :placeholder="keyPlaceholder"
        :disabled="disabled"
        @update:model-value="(value) => patchRow(index, 'key', value)"
      />
      <UiInput
        :model-value="row.value"
        :placeholder="valuePlaceholder"
        :disabled="disabled"
        @update:model-value="(value) => patchRow(index, 'value', value)"
      />
      <UiButton size="small" :disabled="disabled" @click="removeRow(index)">
        {{ t("axiosConfig.form.remove") }}
      </UiButton>
    </div>
    <p v-if="!modelValue.length" class="key-value-editor__empty">
      {{ emptyText }}
    </p>
  </div>
</template>

<style scoped>
.key-value-editor {
  display: grid;
  gap: 10px;
}

.key-value-editor__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.key-value-editor__title {
  font-size: 14px;
  font-weight: 600;
}

.key-value-editor__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) auto;
  gap: 8px;
}

.key-value-editor__empty {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

@media (max-width: 700px) {
  .key-value-editor__row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .key-value-editor__row > :nth-child(2) {
    grid-column: 1;
  }
}
</style>
