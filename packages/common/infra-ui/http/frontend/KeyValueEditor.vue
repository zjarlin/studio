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
  <div class="key-value-editor grid gap-10px">
    <div class="key-value-editor__head flex items-center justify-between gap-12px">
      <span class="key-value-editor__title text-14px font-semibold">{{ title }}</span>
      <UiButton size="small" :disabled="disabled" @click="addRow">{{
        addText
      }}</UiButton>
    </div>
    <div
      v-for="(row, index) in modelValue"
      :key="index"
      class="key-value-editor__row grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-8px max-[700px]:grid-cols-[minmax(0,1fr)_auto] max-[700px]:[&>:nth-child(2)]:col-start-1"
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
    <p v-if="!modelValue.length" class="key-value-editor__empty text-[var(--el-text-color-secondary)] text-12px">
      {{ emptyText }}
    </p>
  </div>
</template>
