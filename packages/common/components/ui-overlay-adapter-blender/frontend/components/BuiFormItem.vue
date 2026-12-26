<script setup lang="ts">
withDefaults(defineProps<{ label?: string; error?: string; required?: boolean; prop?: string; labelWidth?: string | number }>(), { label: '', error: '', required: false })
</script>

<template>
  <label :class="['bui-form-item', 'el-form-item', { 'is-error': error, 'is-required': required }]">
    <span v-if="label" class="bui-form-item__label el-form-item__label">{{ label }}</span>
    <span class="bui-form-item__content el-form-item__content"><slot /></span>
    <span v-if="error" class="bui-form-item__error" role="alert">{{ error }}</span>
  </label>
</template>
