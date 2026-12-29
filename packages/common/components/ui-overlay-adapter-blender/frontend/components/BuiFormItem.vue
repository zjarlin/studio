<script setup lang="ts">
withDefaults(defineProps<{ label?: string; error?: string; required?: boolean; prop?: string; labelWidth?: string | number }>(), { label: '', error: '', required: false })
</script>

<template>
  <label :class="['bui-form-item', { 'is-error': error, 'is-required': required }]">
    <span v-if="label || required" class="bui-form-item__label">
      <i v-if="required" class="bui-form-item__required" aria-hidden="true">*</i>
      <span class="bui-form-item__label-text">{{ label }}</span>
    </span>
    <span class="bui-form-item__content"><slot /></span>
    <span v-if="error" class="bui-form-item__error" role="alert">{{ error }}</span>
  </label>
</template>
