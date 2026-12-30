<script setup lang="ts">
import { computed, ref, useAttrs, watch, type AriaAttributes } from 'vue'

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  modelValue?: string | number | null
  type?: string
  rows?: number
  size?: 'small' | 'default' | 'large'
  placeholder?: string
  disabled?: boolean
  readonly?: boolean
  maxlength?: number
  min?: number | string
  max?: number | string
  step?: number | string
  clearable?: boolean
  ariaLabel?: string
  ariaInvalid?: boolean | string
  appendText?: string
  prependText?: string
}>(), {
  modelValue: '', type: 'text', rows: 3, size: 'default', placeholder: '',
  disabled: false, readonly: false, clearable: false
})
const emit = defineEmits<{
  'update:modelValue': [value: string]
  input: [value: string]
  change: [value: string]
  focus: [event: FocusEvent]
  blur: [event: FocusEvent]
  clear: []
}>()
const attrs = useAttrs()
const input = ref<HTMLInputElement | HTMLTextAreaElement>()
const rootClass = computed(() => attrs.class)
const rootStyle = computed(() => attrs.style)
const inputAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
const isTextarea = computed(() => props.type === 'textarea')
const ariaInvalid = computed<AriaAttributes['aria-invalid']>(() => {
  if (props.ariaInvalid === true || props.ariaInvalid === 'true') {
    return true
  }
  if (props.ariaInvalid === false || props.ariaInvalid === 'false') {
    return false
  }
  if (props.ariaInvalid === 'grammar' || props.ariaInvalid === 'spelling') {
    return props.ariaInvalid
  }
  return undefined
})

watch(() => props.modelValue, (value) => {
  if (input.value && input.value.value !== String(value ?? '')) input.value.value = String(value ?? '')
})

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  emit('update:modelValue', value)
  emit('input', value)
}
function onChange(event: Event) {
  emit('change', (event.target as HTMLInputElement).value)
}
function onClear() {
  emit('update:modelValue', '')
  emit('input', '')
  emit('change', '')
  emit('clear')
}
function focus() { input.value?.focus() }
function select() { input.value?.select() }
function blur() { input.value?.blur() }
defineExpose({ focus, select, blur, input })
</script>

<template>
  <div :class="['bui-input', `is-${size}`, isTextarea ? 'is-textarea' : '', rootClass]"
    :style="rootStyle">
    <div class="bui-input__wrapper" :class="{ 'bui-textarea__wrapper': isTextarea }">
      <span v-if="!isTextarea && (prependText || $slots.prepend)" class="bui-input__addon bui-input__addon--prepend">
        <slot name="prepend">{{ prependText }}</slot>
      </span>
      <textarea v-if="isTextarea" ref="input" v-bind="inputAttrs" class="bui-input__inner"
        :value="String(modelValue ?? '')" :rows="rows"
        :placeholder="placeholder" :disabled="disabled" :readonly="readonly" :maxlength="maxlength"
        :aria-label="ariaLabel" :aria-invalid="ariaInvalid" @input="onInput"
        @change="onChange" />
      <input v-else ref="input" v-bind="inputAttrs" class="bui-input__inner"
        :value="String(modelValue ?? '')" :type="type" :placeholder="placeholder" :disabled="disabled"
        :readonly="readonly" :maxlength="maxlength" :min="min" :max="max" :step="step"
        :aria-label="ariaLabel" :aria-invalid="ariaInvalid" @input="onInput"
        @change="onChange" />
      <button v-if="clearable && modelValue !== '' && modelValue != null && !disabled" type="button"
        class="bui-button is-text is-small" aria-label="清除" title="清除" @click="onClear">×</button>
      <span v-if="!isTextarea && (appendText || $slots.append)" class="bui-input__addon bui-input__addon--append">
        <slot name="append">{{ appendText }}</slot>
      </span>
    </div>
  </div>
</template>
